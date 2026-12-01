import { describe, it, expect, vi, afterEach } from "vitest";
import {
  isPrivateAddress, hostIsPublic, normalizePublicUrl, safePublicFetch,
  publicAddressesFor, lookupEpingle, lireBorne,
} from "@/lib/ssrfGuard";

describe("lireBorne", () => {
  // Un corps distant se lit en flux et s'arrête au plafond, au lieu d'être chargé entier
  // par `arrayBuffer()` puis tronqué.
  function flux(morceaux: number[]): Response {
    let annule = false;
    const corps = new ReadableStream<Uint8Array>({
      pull(ctrl) {
        const n = morceaux.shift();
        if (n === undefined || annule) ctrl.close();
        else ctrl.enqueue(new Uint8Array(n).fill(65));
      },
      cancel() {
        annule = true;
      },
    });
    return new Response(corps);
  }

  it("rend le corps entier sous le plafond", async () => {
    const { buf, tronque } = await lireBorne(flux([3, 4]), 10);
    expect(buf.length).toBe(7);
    expect(tronque).toBe(false);
  });

  it("🛑 coupe au plafond et signale la coupure, sans lire la suite", async () => {
    const restants = [6, 6, 1_000_000, 1_000_000];
    const { buf, tronque } = await lireBorne(flux(restants), 10);
    expect(buf.length).toBe(10);
    expect(tronque).toBe(true);
    // Les gros morceaux n'ont pas tous été tirés.
    expect(restants.length).toBeGreaterThanOrEqual(1);
  });

  it("un corps absent rend un tampon vide", async () => {
    const { buf, tronque } = await lireBorne(new Response(null), 10);
    expect(buf.length).toBe(0);
    expect(tronque).toBe(false);
  });
});

// ─── Régression ─────────────────────────────────────────────────────────────
// /api/brand/extract va chercher une URL fournie par l'utilisateur. Son garde-fou
// testait des CHAÎNES d'hôte et suivait ensuite les redirections. Trois
// contournements tenaient : un nom dont l'enregistrement A vise une IP privée,
// [::ffff:127.0.0.1], et un 302 depuis un hôte public. Ce qui remontait n'était
// pas rien : le <title> de la cible et tout corps image/* en base64.

/**
 * Faux résolveur : « ce nom pointe sur telle adresse ». Injecté dans le garde
 * plutôt que posé par vi.mock — la résolution est la seule dépendance réseau du
 * module, et la suite ne doit pas dépendre du DNS de la machine qui l'exécute.
 */
const TABLE: Record<string, string[]> = {
  "site-public.fr": ["93.184.216.34"],
  // Le cœur du contournement : un nom parfaitement innocent qui vise le réseau
  // interne de l'hébergeur. Aucune expression régulière sur la chaîne ne le voit.
  "interne.attaquant.fr": ["10.0.0.5"],
  "metadata.attaquant.fr": ["169.254.169.254"],
  // Réponse mixte : une IP publique ET une privée. Laisser passer reviendrait à
  // confier la sécurité au choix d'adresse de la pile réseau.
  "mixte.attaquant.fr": ["93.184.216.34", "127.0.0.1"],
  "v6interne.attaquant.fr": ["::ffff:127.0.0.1"],
  "redirige.fr": ["93.184.216.34"],
};

const resolve = async (hote: string): Promise<string[]> => {
  const ips = TABLE[hote];
  if (!ips) throw new Error("ENOTFOUND");
  return ips;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isPrivateAddress", () => {
  const PRIVEES = [
    "127.0.0.1", "127.1.2.3", "10.0.0.5", "10.255.255.255",
    "192.168.1.1", "172.16.0.1", "172.31.255.255",
    "169.254.169.254",            // service de métadonnées des nuages
    "100.64.0.1",                 // CGNAT
    "0.0.0.0", "255.255.255.255", "224.0.0.1",
    "198.18.0.1", "192.0.2.1", "203.0.113.1",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1",
    "::ffff:127.0.0.1",           // IPv4 boucle locale encapsulée
    "::ffff:10.0.0.1",
    "::ffff:169.254.169.254",
    "64:ff9b::10.0.0.1",          // NAT64 vers une IPv4 privée
    "64:ff9b:1::5",               // NAT64 à usage local
    "2002:7f00:1::",              // 6to4 vers 127.0.0.1
    "2002:a9fe:a9fe::1",          // 6to4 vers 169.254.169.254
    "2002:0a00:0001::1",          // 6to4 vers 10.0.0.1
    "2001:0:4136:e378:8000:63bf:3fff:fdd2", // Teredo
    "2001:db8::1",
  ];
  it.each(PRIVEES)("refuse %s", (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  const PUBLIQUES = [
    "93.184.216.34", "8.8.8.8", "1.1.1.1", "172.32.0.1", "172.15.255.255",
    "100.63.255.255", "100.128.0.1", "2606:4700::1111", "::ffff:93.184.216.34",
    "2002:5db8:d822::1",          // 6to4 vers 93.184.216.34, publique
    "2001:4860:4860::8888",       // 2001::/16 hors Teredo
  ];
  it.each(PUBLIQUES)("accepte %s", (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });

  it("ne se laisse pas berner par une chaîne qui n'est pas une adresse", () => {
    expect(isPrivateAddress("pas-une-ip")).toBe(false);
    expect(isPrivateAddress("999.1.1.1")).toBe(false);
  });
});

describe("hostIsPublic — on juge des adresses, pas des chaînes", () => {
  it("accepte un hôte qui se résout publiquement", async () => {
    await expect(hostIsPublic("site-public.fr", resolve)).resolves.toBe(true);
  });

  it("refuse un nom anodin qui pointe sur une IP privée", async () => {
    await expect(hostIsPublic("interne.attaquant.fr", resolve)).resolves.toBe(false);
    await expect(hostIsPublic("metadata.attaquant.fr", resolve)).resolves.toBe(false);
    await expect(hostIsPublic("v6interne.attaquant.fr", resolve)).resolves.toBe(false);
  });

  it("refuse une résolution MIXTE (une seule IP privée suffit)", async () => {
    await expect(hostIsPublic("mixte.attaquant.fr", resolve)).resolves.toBe(false);
  });

  it("refuse les noms locaux sans même résoudre", async () => {
    for (const h of ["localhost", "app.localhost", "svc.local", "db.internal", "x.home.arpa"]) {
      await expect(hostIsPublic(h, resolve)).resolves.toBe(false);
    }
  });

  it("refuse quand la résolution échoue (on ne sait pas → non)", async () => {
    await expect(hostIsPublic("inexistant.invalid", resolve)).resolves.toBe(false);
  });

  it("juge un littéral IP sans passer par le DNS", async () => {
    await expect(hostIsPublic("127.0.0.1", resolve)).resolves.toBe(false);
    await expect(hostIsPublic("[::ffff:127.0.0.1]", resolve)).resolves.toBe(false);
    await expect(hostIsPublic("93.184.216.34", resolve)).resolves.toBe(true);
  });
});

describe("normalizePublicUrl", () => {
  it("préfixe en https quand le schéma manque", async () => {
    const u = await normalizePublicUrl("site-public.fr/a", resolve);
    expect(u?.protocol).toBe("https:");
    expect(u?.hostname).toBe("site-public.fr");
  });

  it("refuse les schémas hors http(s)", async () => {
    for (const s of ["file:///etc/passwd", "gopher://site-public.fr", "data:text/html,x"]) {
      await expect(normalizePublicUrl(s, resolve)).resolves.toBe(null);
    }
  });

  it("refuse les identifiants dans l'URL (hôte en trompe-l'œil)", async () => {
    await expect(normalizePublicUrl("http://site-public.fr@127.0.0.1/", resolve)).resolves.toBe(null);
  });

  it("refuse une cible interne, accepte une cible publique", async () => {
    await expect(normalizePublicUrl("http://interne.attaquant.fr", resolve)).resolves.toBe(null);
    expect(await normalizePublicUrl("https://site-public.fr", resolve)).not.toBe(null);
  });

  it("refuse une entrée vide", async () => {
    await expect(normalizePublicUrl("   ", resolve)).resolves.toBe(null);
  });
});

describe("safePublicFetch — chaque redirection est rejugée", () => {
  /** Transport scripté, INJECTÉ : aucune socket n'est ouverte. */
  function transport(routes: Record<string, { status: number; location?: string }>) {
    const appels: string[] = [];
    const fetcher = async (href: string): Promise<Response> => {
      appels.push(href);
      const r = routes[href] ?? { status: 404 };
      return new Response(null, {
        status: r.status,
        headers: r.location ? { location: r.location } : {},
      });
    };
    return { appels, fetcher };
  }

  it("suit une redirection vers une cible publique", async () => {
    const { appels, fetcher } = transport({
      "https://redirige.fr/": { status: 302, location: "https://site-public.fr/final" },
      "https://site-public.fr/final": { status: 200 },
    });
    const res = await safePublicFetch("https://redirige.fr/", {}, resolve, fetcher);
    expect(res?.status).toBe(200);
    expect(appels).toEqual(["https://redirige.fr/", "https://site-public.fr/final"]);
  });

  // LE contournement : l'hôte de départ est irréprochable, la redirection ne l'est pas.
  it("refuse une redirection vers le service de métadonnées", async () => {
    const { appels, fetcher } = transport({
      "https://redirige.fr/": { status: 302, location: "http://169.254.169.254/latest/meta-data/" },
    });
    await expect(safePublicFetch("https://redirige.fr/", {}, resolve, fetcher)).resolves.toBe(null);
    // La cible interne n'a JAMAIS été contactée.
    expect(appels).toEqual(["https://redirige.fr/"]);
  });

  it("refuse une redirection vers un nom qui pointe sur une IP privée", async () => {
    const { fetcher } = transport({
      "https://redirige.fr/": { status: 302, location: "https://interne.attaquant.fr/secret" },
    });
    await expect(safePublicFetch("https://redirige.fr/", {}, resolve, fetcher)).resolves.toBe(null);
  });

  it("refuse d'emblée une URL de départ interne", async () => {
    const { appels, fetcher } = transport({});
    await expect(safePublicFetch("http://127.0.0.1:8080/", {}, resolve, fetcher)).resolves.toBe(null);
    expect(appels).toEqual([]);
  });

  it("coupe une chaîne de redirections trop longue", async () => {
    const { fetcher } = transport({
      "https://redirige.fr/": { status: 302, location: "https://redirige.fr/" },
    });
    await expect(safePublicFetch("https://redirige.fr/", {}, resolve, fetcher)).resolves.toBe(null);
  });

  it("rend la réponse telle quelle sur une 3xx sans en-tête location", async () => {
    const { fetcher } = transport({ "https://site-public.fr/": { status: 304 } });
    const res = await safePublicFetch("https://site-public.fr/", {}, resolve, fetcher);
    expect(res?.status).toBe(304);
  });
});

// ─── Épinglage d'adresse : la défense contre la réattribution DNS ────────────
//
// Vérifier l'hôte puis laisser la pile réseau re-résoudre au moment de connecter,
// c'est vérifier pour rien : un domaine à durée de vie très courte peut répondre
// une IP publique au contrôle et une IP privée à la connexion. On impose donc à
// undici un `lookup` qui ne résout RIEN et rend l'adresse déjà validée.
describe("lookupEpingle — la connexion ne peut pas dériver", () => {
  /** Exécute le lookup et rend ce qu'il a passé au rappel. */
  function resoudre(adresses: string[], all: boolean) {
    return new Promise<{ err: Error | null; address: unknown; family?: number }>((res) => {
      lookupEpingle(adresses)("peu-importe.example", { all }, (err, address, family) =>
        res({ err, address, family }),
      );
    });
  }

  it("rend l'adresse validée, quel que soit le nom demandé", async () => {
    const r = await resoudre(["93.184.216.34"], false);
    expect(r.err).toBe(null);
    expect(r.address).toBe("93.184.216.34");
    expect(r.family).toBe(4);
  });

  it("respecte la forme attendue quand undici demande all:true", async () => {
    const r = await resoudre(["93.184.216.34"], true);
    expect(r.address).toEqual([{ address: "93.184.216.34", family: 4 }]);
  });

  it("détecte la famille IPv6", async () => {
    const r = await resoudre(["2606:4700::1111"], false);
    expect(r.family).toBe(6);
  });

  // Épingler la SEULE première adresse casserait la connectivité : beaucoup de
  // domaines répondent d'abord en IPv6, et un hébergeur sans route IPv6 échouerait.
  // Toutes les adresses rendues ont été validées, donc laisser le choix à undici
  // dans cet ensemble ne coûte rien en sécurité.
  it("rend TOUTES les adresses validées, pas seulement la première", async () => {
    const r = await resoudre(["2606:4700::1111", "93.184.216.34"], true);
    expect(r.address).toEqual([
      { address: "2606:4700::1111", family: 6 },
      { address: "93.184.216.34", family: 4 },
    ]);
  });

  it("respecte la famille imposée par undici", async () => {
    const v4 = await new Promise<unknown>((res) => {
      lookupEpingle(["2606:4700::1111", "93.184.216.34"])(
        "x", { all: true, family: 4 } as never, (_e, a) => res(a));
    });
    expect(v4).toEqual([{ address: "93.184.216.34", family: 4 }]);
  });

  it("ne rend jamais une liste vide quand la famille demandée est absente", async () => {
    // Mieux vaut tenter une adresse validée d'une autre famille qu'un lookup vide,
    // qui ferait échouer la connexion sans raison de sécurité.
    const r = await new Promise<unknown>((res) => {
      lookupEpingle(["93.184.216.34"])("x", { all: true, family: 6 } as never, (_e, a) => res(a));
    });
    expect(r).toEqual([{ address: "93.184.216.34", family: 4 }]);
  });

  it("ne consulte JAMAIS le DNS : le nom passé est ignoré", async () => {
    // Même en demandant explicitement un hôte interne, la socket part sur
    // l'adresse validée. C'est toute la propriété recherchée.
    const r = await new Promise<unknown>((res) => {
      lookupEpingle(["93.184.216.34"])("attaquant-rebind.fr", {}, (_e, a) => res(a));
    });
    expect(r).toBe("93.184.216.34");
  });
});

describe("publicAddressesFor — rend les adresses à épingler", () => {
  it("rend les adresses résolues d'un hôte public", async () => {
    await expect(publicAddressesFor("site-public.fr", resolve)).resolves.toEqual(["93.184.216.34"]);
  });

  it("rend le littéral lui-même pour une IP publique", async () => {
    await expect(publicAddressesFor("93.184.216.34", resolve)).resolves.toEqual(["93.184.216.34"]);
  });

  it("rend null (donc rien à épingler) sur un hôte interne ou mixte", async () => {
    await expect(publicAddressesFor("interne.attaquant.fr", resolve)).resolves.toBe(null);
    await expect(publicAddressesFor("mixte.attaquant.fr", resolve)).resolves.toBe(null);
    await expect(publicAddressesFor("127.0.0.1", resolve)).resolves.toBe(null);
  });
});
