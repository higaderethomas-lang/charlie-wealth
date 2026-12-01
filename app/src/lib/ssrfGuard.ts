import { lookup } from "node:dns/promises";
import { Agent, fetch as undiciFetch } from "undici";

// ─── Garde-fou SSRF : on filtre des ADRESSES, plus des chaînes ────────────────
//
// /api/brand/extract va chercher le site d'un cabinet pour en tirer logo et
// couleur : l'URL vient donc de l'utilisateur, par construction. Un garde-fou qui
// testerait le HOSTNAME par expressions régulières (`/^10\./`, `localhost`,
// `[::1]`…) puis laisserait `redirect: "follow"` aurait trois trous, tous
// exploitables :
//
//   1. un nom de domaine quelconque dont l'enregistrement A pointe sur 10.0.0.5
//      passe : la chaîne « evil.example.com » ne ressemble à rien d'interdit ;
//   2. [::ffff:127.0.0.1] (IPv4 encapsulée en IPv6) échappe à une liste de chaînes ;
//   3. un simple 302 depuis un hôte public vers 169.254.169.254 serait suivi sans
//      que la cible finale soit revérifiée.
//
// Et la réponse n'est pas jetée : le <title> de la page atteinte ressort dans
// `siteName`, ses couleurs dans `accentCandidates`, et tout corps servi en
// `image/*` repart en base64 dans `logo`. Primitive de lecture étroite, mais
// réelle, doublée d'un oracle de port (502 contre 200).
//
// Ici on RÉSOUT le nom, on juge les adresses obtenues, on ÉPINGLE la connexion sur
// l'adresse validée, et on déroule les redirections à la main en rejugeant chaque
// saut.
//
// L'épinglage ferme la réattribution DNS (« DNS rebinding ») : sans lui, rien
// n'oblige la pile réseau à se connecter à l'adresse qu'on vient de valider. Un
// domaine dont l'enregistrement expire en une seconde peut répondre une IP publique
// à la vérification, puis une IP privée à la connexion — la vérification devient
// alors purement décorative. On passe donc à undici un `lookup` qui ne résout rien :
// il rend l'adresse déjà validée, et rien d'autre.
//
// SNI et en-tête Host sont préservés : seule la DESTINATION de la socket est
// imposée, l'URL demandée reste la même. Un hébergement mutualisé continue donc de
// servir le bon site.

const MAX_REDIRECTS = 4;

/** Décompose une IPv4 pointée en 4 octets, ou null si ce n'en est pas une. */
function v4Octets(addr: string): number[] | null {
  const parts = addr.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

/**
 * Vrai si l'IPv4 n'est pas routable sur l'internet public : boucle locale, réseaux
 * privés, lien-local (dont 169.254.169.254, le service de métadonnées des nuages),
 * CGNAT, multicast, plages réservées et de documentation.
 */
function isPrivateV4(addr: string): boolean {
  const o = v4Octets(addr);
  if (!o) return false;
  const [a, b] = o;
  if (a === 0) return true;                        // 0.0.0.0/8 « ce réseau »
  if (a === 10) return true;                       // privé
  if (a === 127) return true;                      // boucle locale
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
  if (a === 169 && b === 254) return true;         // lien-local + métadonnées
  if (a === 172 && b >= 16 && b <= 31) return true; // privé
  if (a === 192 && b === 168) return true;         // privé
  if (a === 192 && b === 0) return true;           // 192.0.0/24 + TEST-NET-1
  if (a === 192 && b === 88) return true;          // 6to4 relais
  if (a === 198 && (b === 18 || b === 19)) return true; // bancs d'essai
  if (a === 198 && b === 51) return true;          // TEST-NET-2
  if (a === 203 && b === 0) return true;           // TEST-NET-3
  if (a >= 224) return true;                       // multicast + réservé + broadcast
  return false;
}

/** Développe une IPv6 (forme compressée acceptée) en 8 groupes de 16 bits. */
function v6Groups(addr: string): number[] | null {
  let s = addr.trim().replace(/^\[|\]$/g, "");
  const pct = s.indexOf("%"); // identifiant de zone (fe80::1%eth0)
  if (pct !== -1) s = s.slice(0, pct);
  if (!s.includes(":")) return null;

  // Queue IPv4 (::ffff:127.0.0.1) → deux groupes de 16 bits.
  let tail: number[] = [];
  const lastColon = s.lastIndexOf(":");
  const maybeV4 = s.slice(lastColon + 1);
  if (maybeV4.includes(".")) {
    const o = v4Octets(maybeV4);
    if (!o) return null;
    tail = [(o[0] << 8) | o[1], (o[2] << 8) | o[3]];
    s = s.slice(0, lastColon + 1) + "0:0";
  }

  const [avant, apres, ...reste] = s.split("::");
  if (reste.length) return null; // « :: » ne peut apparaître qu'une fois

  const lire = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    for (const g of part.split(":")) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  const tete = lire(avant ?? "");
  const queue = apres === undefined ? [] : lire(apres);
  if (!tete || !queue) return null;

  let groupes: number[];
  if (apres === undefined) {
    groupes = tete;
  } else {
    const manquants = 8 - tete.length - queue.length;
    if (manquants < 0) return null;
    groupes = [...tete, ...Array(manquants).fill(0), ...queue];
  }
  // La queue IPv4 a été remplacée par « 0:0 » plus haut : on réinjecte sa valeur.
  if (tail.length) groupes = [...groupes.slice(0, 6), ...tail];
  return groupes.length === 8 ? groupes : null;
}

/**
 * Vrai si l'IPv6 n'est pas routable publiquement : boucle locale, non spécifiée,
 * lien-local, adresses locales uniques, multicast, documentation — et toute forme
 * qui ENCAPSULE une IPv4 privée (::ffff:a.b.c.d, ::a.b.c.d, NAT64 64:ff9b::/96).
 */
function isPrivateV6(addr: string): boolean {
  const g = v6Groups(addr);
  if (!g) return false;

  const v4Encapsulee = (): string =>
    `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`;

  // ::ffff:a.b.c.d (IPv4 mappée) et ::a.b.c.d (compatible, obsolète)
  const prefixeNul = g.slice(0, 5).every((x) => x === 0);
  if (prefixeNul && (g[5] === 0xffff || g[5] === 0)) {
    if (g[6] === 0 && g[7] === 0) return true; // ::
    if (g[6] === 0 && g[7] === 1) return true; // ::1 boucle locale
    return isPrivateV4(v4Encapsulee());
  }
  // 64:ff9b::/96 — NAT64, encapsule aussi une IPv4.
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isPrivateV4(v4Encapsulee());
  }
  // 64:ff9b:1::/48 — NAT64 à usage local (RFC 8215) : jamais une destination publique.
  if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true;
  // 2002::/16 — 6to4 : l'IPv4 encapsulée est dans les groupes 1 et 2. Une passerelle
  // 6to4 joignable rendrait sinon `2002:7f00:1::` (127.0.0.1) ou `2002:a9fe:a9fe::`
  // (métadonnées du nuage) en adresse « publique ».
  if (g[0] === 0x2002) {
    return isPrivateV4(`${g[1] >> 8}.${g[1] & 0xff}.${g[2] >> 8}.${g[2] & 0xff}`);
  }
  // 2001::/32 — Teredo : tunnel dont l'IPv4 du client est masquée ; aucun site
  // légitime ne s'y héberge, refusé en bloc.
  if (g[0] === 0x2001 && g[1] === 0) return true;
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 locales uniques
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 lien-local
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x0100 && g.slice(1, 4).every((x) => x === 0)) return true; // 100::/64 rebut
  return false;
}

/** Vrai si l'adresse (v4 ou v6) n'est pas joignable sur l'internet public. */
export function isPrivateAddress(addr: string): boolean {
  return isPrivateV4(addr) || isPrivateV6(addr);
}

/**
 * Résolveur de noms. INJECTÉ plutôt qu'importé en dur : c'est la seule dépendance
 * réseau de ce module, et un test qui doit simuler « ce nom pointe sur 10.0.0.5 »
 * ne doit pas dépendre du DNS de la machine qui exécute la suite.
 */
export type Resolver = (hostname: string) => Promise<string[]>;

const dnsResolver: Resolver = async (hostname) =>
  (await lookup(hostname, { all: true })).map((a) => a.address);

/**
 * Vrai si l'hôte se résout UNIQUEMENT vers des adresses publiques.
 *
 * Un littéral IP est jugé directement. Un nom est résolu, et TOUTES ses adresses
 * doivent être publiques : un domaine qui répond à la fois une IP publique et une
 * IP privée est refusé, sinon le choix de l'adresse par la pile réseau déciderait
 * de la sécurité. Une résolution qui échoue est refusée (on ne sait pas → non).
 */
export async function publicAddressesFor(
  hostname: string,
  resolve: Resolver = dnsResolver,
): Promise<string[] | null> {
  const hote = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (hote === "") return null;
  // Noms non résolvables publiquement, court-circuit sans requête DNS.
  if (hote === "localhost" || hote.endsWith(".localhost")) return null;
  if (hote.endsWith(".local") || hote.endsWith(".internal") || hote.endsWith(".home.arpa")) return null;

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hote) || hote.includes(":")) {
    return isPrivateAddress(hote) ? null : [hote];
  }

  try {
    const adresses = await resolve(hote);
    if (!adresses.length) return null;
    return adresses.every((a) => !isPrivateAddress(a)) ? adresses : null;
  } catch {
    return null;
  }
}

export async function hostIsPublic(
  hostname: string,
  resolve: Resolver = dnsResolver,
): Promise<boolean> {
  return (await publicAddressesFor(hostname, resolve)) !== null;
}

/**
 * Normalise une URL saisie et refuse tout ce qui ne vise pas un site public en
 * http(s). Renvoie `null` si l'URL est inexploitable ou interdite.
 */
export async function normalizePublicUrl(
  raw: string,
  resolve: Resolver = dnsResolver,
): Promise<URL | null> {
  let s = raw.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = "https://" + s;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null; // http://interne@public/ — trompe-l'œil
  return (await hostIsPublic(u.hostname, resolve)) ? u : null;
}

/**
 * `fetch` qui déroule les redirections À LA MAIN en revalidant chaque saut.
 * `redirect: "follow"` rendait la vérification initiale décorative : il suffisait
 * d'un 302 depuis un hôte public pour atterrir où l'on voulait.
 *
 * Renvoie `null` si un saut vise une cible interdite, si la chaîne est trop longue
 * ou si le réseau échoue.
 */
/**
 * Dispatcher undici dont la résolution de noms est COURT-CIRCUITÉE : il ne
 * consulte pas le DNS, il rend l'adresse déjà validée. C'est ce qui interdit à la
 * connexion d'atterrir ailleurs que là où la vérification a eu lieu.
 */
/** Signature attendue par undici pour `connect.lookup`. */
export type LookupEpingle = (
  hostname: string,
  options: { all?: boolean },
  callback: (
    err: NodeJS.ErrnoException | null,
    address: string | { address: string; family: number }[],
    family?: number,
  ) => void,
) => void;

/**
 * Fabrique le `lookup` court-circuité. Exporté pour être testable seul : c'est
 * LUI la garantie anti-rebinding, pas l'Agent qui l'enveloppe.
 *
 * On rend TOUTES les adresses validées, pas seulement la première. Chacune a été
 * vérifiée, donc la sécurité est la même — mais la connectivité, elle, ne l'est
 * pas : beaucoup de domaines répondent d'abord en IPv6, et un hébergeur sans
 * route IPv6 échouerait sur un épinglage à la première adresse. Laisser le choix
 * à undici DANS un ensemble entièrement validé, c'est le bon compromis.
 */
export function lookupEpingle(adresses: string[]): LookupEpingle {
  const famille = (a: string) => (a.includes(":") ? 6 : 4);
  return (_hostname, options, callback) => {
    // undici peut imposer une famille ; on ne rend alors que les adresses qui y
    // correspondent, sinon la connexion échouerait sur un type d'adresse refusé.
    const demandee = (options as { family?: number })?.family;
    const retenues =
      demandee === 4 || demandee === 6
        ? adresses.filter((a) => famille(a) === demandee)
        : adresses;
    const liste = retenues.length ? retenues : adresses;

    if (options?.all) {
      callback(null, liste.map((a) => ({ address: a, family: famille(a) })));
    } else {
      callback(null, liste[0], famille(liste[0]));
    }
  };
}

function agentEpingle(adresses: string[]): Agent {
  return new Agent({ connect: { lookup: lookupEpingle(adresses) } });
}

/** Transport HTTP. Injectable pour que les tests n'ouvrent aucune socket. */
export type Fetcher = (url: string, init: Record<string, unknown>) => Promise<Response>;

/**
 * `fetch` qui déroule les redirections À LA MAIN en revalidant chaque saut, et
 * qui épingle chaque connexion sur l'adresse validée pour ce saut.
 *
 * `redirect: "follow"` rendait la vérification initiale décorative : il suffisait
 * d'un 302 depuis un hôte public pour atterrir où l'on voulait. Et sans épinglage,
 * même sans redirection, la résolution au moment de connecter pouvait différer de
 * celle qu'on venait de valider.
 *
 * Renvoie `null` si un saut vise une cible interdite, si la chaîne est trop longue
 * ou si le réseau échoue.
 */
export async function safePublicFetch(
  url: string,
  init: RequestInit & { signal?: AbortSignal },
  resolve: Resolver = dnsResolver,
  fetcher?: Fetcher,
): Promise<Response | null> {
  let courante = await normalizePublicUrl(url, resolve);
  if (!courante) return null;

  for (let saut = 0; saut <= MAX_REDIRECTS; saut++) {
    const adresses = await publicAddressesFor(courante.hostname, resolve);
    if (!adresses) return null; // l'hôte a cessé d'être public entre-temps

    let res: Response;
    try {
      const requete = { ...(init as Record<string, unknown>), redirect: "manual" };
      res = fetcher
        ? await fetcher(courante.href, requete)
        : // `dispatcher` est une extension undici, absente du type RequestInit.
          ((await undiciFetch(courante.href, {
            ...requete,
            dispatcher: agentEpingle(adresses),
          } as never)) as unknown as Response);
    } catch {
      return null;
    }
    if (res.status < 300 || res.status > 399) return res;

    const emplacement = res.headers.get("location");
    if (!emplacement) return res;
    // La cible est résolue CONTRE le saut courant (une redirection relative est
    // légitime), puis rejugée comme une URL de premier niveau.
    let suivante: URL;
    try {
      suivante = new URL(emplacement, courante);
    } catch {
      return null;
    }
    const validee = await normalizePublicUrl(suivante.href, resolve);
    if (!validee) return null;
    courante = validee;
  }
  return null; // trop de redirections
}

/**
 * Lit le corps en flux et s'arrête à `max` octets. `arrayBuffer()` chargerait le corps
 * ENTIER avant de le tronquer : une page distante (pilotée par qui soumet l'URL) servant
 * des centaines de Mo pendant le délai tiendrait la mémoire de la fonction. À employer
 * pour tout corps reçu par `safePublicFetch`.
 */
export async function lireBorne(
  res: Response,
  max: number,
): Promise<{ buf: Buffer; tronque: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) return { buf: Buffer.alloc(0), tronque: false };
  const morceaux: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    morceaux.push(value);
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return { buf: Buffer.concat(morceaux).subarray(0, max), tronque: true };
    }
  }
  return { buf: Buffer.concat(morceaux), tronque: false };
}
