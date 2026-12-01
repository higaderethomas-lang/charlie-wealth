// Registre des simulateurs patrimoniaux. Chaque def de `defs/` s'enregistre
// ici — l'UI (grille, formulaires) et le routing IA lisent ce registre, jamais
// les modules directement. Trié par titre pour une grille stable.

import type { SimulateurDef } from "./types";

import epargneCapitalisation from "./defs/epargne-capitalisation";
import impotRevenu from "./defs/impot-revenu";
import perEconomieImpot from "./defs/per-economie-impot";
import retraiteDeficit from "./defs/retraite-deficit";
import avRachat from "./defs/av-rachat";
import pvMobiliere from "./defs/pv-mobiliere";
import creditImmobilier from "./defs/credit-immobilier";
import plusValueImmobiliere from "./defs/plus-value-immobiliere";
import comparateurEnveloppes from "./defs/comparateur-enveloppes";
import lmnp from "./defs/lmnp";
import deficitFoncier from "./defs/deficit-foncier";
import scpi from "./defs/scpi";
import defiscFcpiFip from "./defs/defisc-fcpi-fip";
import bilanPatrimonial from "./defs/bilan-patrimonial";
import cessionEntreprise from "./defs/cession-entreprise";
import rembourserOuPlacer from "./defs/rembourser-ou-placer";
import renteViagere from "./defs/rente-viagere";
import perSortie from "./defs/per-sortie";
import remunerationDirigeant from "./defs/remuneration-dirigeant";
import pretInFine from "./defs/pret-in-fine";
import apportCession from "./defs/apport-cession";
import actionnariatSalarie from "./defs/actionnariat-salarie";
import rachatTrimestres from "./defs/rachat-trimestres";
import defiscImmobiliere from "./defs/defisc-immobiliere";
import nuePropriete from "./defs/nue-propriete";
import exitTax from "./defs/exit-tax";

export const SIMULATEURS: SimulateurDef[] = [
  epargneCapitalisation,
  impotRevenu,
  perEconomieImpot,
  retraiteDeficit,
  avRachat,
  pvMobiliere,
  creditImmobilier,
  plusValueImmobiliere,
  comparateurEnveloppes,
  lmnp,
  deficitFoncier,
  scpi,
  defiscFcpiFip,
  bilanPatrimonial,
  cessionEntreprise,
  rembourserOuPlacer,
  renteViagere,
  perSortie,
  remunerationDirigeant,
  pretInFine,
  apportCession,
  actionnariatSalarie,
  rachatTrimestres,
  defiscImmobiliere,
  nuePropriete,
  exitTax,
].sort((a, b) => a.title.localeCompare(b.title, "fr"));

export const SIMULATEUR_BY_ID: Record<string, SimulateurDef> = Object.fromEntries(
  SIMULATEURS.map((c) => [c.id, c]),
);
