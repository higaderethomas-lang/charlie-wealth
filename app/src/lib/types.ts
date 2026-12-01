// ─────────────────────────────────────────────────────────────────────────────
// Domain types — Charlie Wealth
//
// Trois niveaux :
//   Fund        → colonnes de la VIEW investissement_funds_cgp (screener)
//   FundDetail  → sortie de get_fund_detail() RPC (fiche complète)
//   SimilarFund → sortie de get_similar_funds() RPC (fonds similaires)
//   NavPoint    → table investissement_fund_nav (historique VL)
// ─────────────────────────────────────────────────────────────────────────────

// ─── Fund (view investissement_funds_cgp) ─────────────────────────────────────
// Utilisé par : screener, matching, rapport PDF
export type Fund = {
  isin: string;
  name: string;
  product_type: string;

  // Classification
  asset_class_broad: string | null;
  asset_class: string | null;
  allocation_profile: string | null;   // profil d'allocation (diversifiés) : prudent/equilibre/dynamique/flexible
  category_normalized: string | null;
  region_normalized: string | null;
  sector: string | null;
  management_style: string | null;
  gestionnaire: string | null;

  // Frais — toujours en % (ex: 1.5 = 1.5 %)
  ter: number | null;
  ongoing_charges: number | null;

  // Performances annualisées (%)
  performance_1y: number | null;
  performance_3y: number | null;
  performance_5y: number | null;

  // Métriques de risque
  volatility_1y: number | null;
  volatility_3y: number | null;
  sharpe_1y: number | null;
  sharpe_3y: number | null;
  max_drawdown_1y: number | null;
  max_drawdown_3y: number | null;
  risk_score: number | null;       // = sri (nouvelle nomenclature PRIIPs)
  sfdr_article: number | null;

  // Encours & rating
  aum_eur: number | null;
  morningstar_rating: number | null;
  currency: string | null;

  // Dates
  inception_date: string | null;
  track_record_years: number | null;

  // Frais détaillés (vue v3)
  entry_fee_max: number | null;
  exit_fee_max: number | null;
  performance_fee: number | null;
  retrocession_cgp: number | null;

  // Benchmark + alpha vs indice (migration 20260619100000). alpha_* déjà en %
  // (1y cumulé, 3y/5y annualisé). benchmark_is_category=true → indice de catégorie
  // (proxy), false → indice exact répliqué (ETF vanille).
  benchmark_index: string | null;
  benchmark_variant: string | null;
  benchmark_is_category: boolean | null;
  alpha_1y: number | null;
  alpha_3y: number | null;
  alpha_5y: number | null;

  // Fonds obligataire daté (à échéance) : millésime d'échéance dérivé du nom
  // (migration 20260623120000), NULL hors univers daté. Sert au filtre « fonds à
  // échéance » et au badge « Échéance YYYY ».
  maturity_year?: number | null;

  // Éligibilités
  pea_eligible: boolean | null;
  per_eligible: boolean | null;
  av_lux_eligible: boolean | null;
  av_fr_eligible: boolean | null;
  pea_pme_eligible: boolean | null;
  cto_eligible: boolean | null;
  ucits_compliant: boolean | null;

  // Défiscalisation (FIP/FCPI/FCPR) : renseignée pour les fonds fiscaux, null sinon.
  tax_scheme?: string | null;          // 'fip' | 'fip_corse' | 'fip_outremer' | 'fcpi' | 'fcpr'
  tax_reduction_rate?: number | null;  // fraction (ex. 0.18) de réduction d'IR à la souscription
  tax_lock_up_years?: number | null;   // durée de blocage minimale (ans)
  vintage_year?: number | null;        // millésime (année de collecte)

  is_institutional: boolean | null;
  accessible_retail: boolean | null;
  hedged: boolean | null;

  // Référencement assurantiel (assureurs qui référencent le fonds — vue cgp_ref)
  insurers: string[] | null;

  // Tickers boursiers (ETF cotés ; multi-bourses : DCAM, DCAMEUR…). Sert à
  // retrouver un ETF par son code de cotation. Null pour les fonds non cotés.
  tickers: string[] | null;

  // Labels & qualité
  labels: string[] | null;
  kid_url: string | null;
  kid_parsed_at: string | null;
  share_class_group_id: string | null;
  // Champs INTERNES : lus côté serveur (classement, garde-fous d'univers) mais
  // retirés de toute réponse publique par `stripInternal`. Optionnels pour cette
  // raison — un objet venu de l'API n'en a pas, un objet venu de la base oui.
  // Rien qui décrive l'état de notre base (complétude, date d'écriture) ne sort
  // du produit.
  data_completeness?: number;
  data_source?: string | null;
  field_sources?: Record<string, string> | null;
  updated_at?: string | null;
};


// ─── SimilarFund (RPC get_similar_funds) ─────────────────────────────────────
export type SimilarFund = {
  isin: string;
  name: string;
  gestionnaire: string | null;
  product_type: string;
  category_normalized: string | null;
  region_normalized: string | null;
  sfdr_article: number | null;
  risk_score: number | null;
  ter: number | null;
  performance_1y: number | null;
  performance_3y: number | null;
  morningstar_rating: number | null;
  retrocession_cgp: number | null;
  data_completeness: number;
  similarity_score: number;
};

// ─── NavPoint (table investissement_fund_nav) ─────────────────────────────────
export type NavPoint = {
  isin: string;
  nav_date: string;    // ISO date "YYYY-MM-DD"
  nav_value: number;
  currency: string;
  source: string | null;
};



// ─── Réponses API ─────────────────────────────────────────────────────────────

export type ScreenerResponse = {
  data: Fund[];
  total: number;
  /** La base ne contient encore aucun fonds (premier lancement, avant tout import). */
  empty_base?: boolean;
  page: number;
  per_page: number;
  total_pages: number;
  // true quand les résultats proviennent du filet de recherche approximative
  // (tolérance aux fautes) faute de correspondance exacte — l'UI peut le signaler.
  fuzzy?: boolean;
  // Libellés des critères automatiquement ASSOUPLIS faute de correspondance exacte
  // (relâchement gracieux : 0 résultat → on retire les filtres les moins structurants
  // jusqu'à obtenir des fonds). Vide/absent = aucun assouplissement. L'UI le signale.
  relaxed?: string[];
  /**
   * Les filtres STRUCTURANTS qui, retirés SEULS, sortiraient la liste du vide, avec
   * le nombre de fonds que chacun rendrait. Aucun n'est désigné comme fautif : quand
   * plusieurs débloquent, le serveur n'a pas de quoi savoir lequel tient à cœur.
   * Absent si aucun ne suffit à lui seul, ou s'il n'y a qu'un filtre posé — l'écran
   * le montre alors déjà. `key` est une clé de `ParsedFilters`, de quoi retrouver la
   * puce correspondante et la retirer.
   */
  unblock?: Array<{ key: string; count: number }>;
};


export type SimilarFundsResponse = {
  data: SimilarFund[];
  ref_isin: string;
};

export type NavResponse = {
  data: NavPoint[];
  isin: string;
  count: number;
};


// ─── Filtres disponibles (GET /api/screener/filters) ─────────────────────────

type FilterOption = {
  value: string;
  label?: string;
  count: number;
};

type NumericFilterOption = {
  value: number;
  count: number;
};

type NumericRange = {
  min: number | null;
  max: number | null;
};

export type ScreenerFiltersResponse = {
  product_types: FilterOption[];
  asset_classes?: FilterOption[];
  regions: FilterOption[];
  categories: FilterOption[];
  sectors: FilterOption[];
  management_styles: FilterOption[];
  gestionnaires: FilterOption[];
  sfdr_articles: NumericFilterOption[];
  ter_range: NumericRange;
  perf_3y_range: NumericRange;
};

// ─── ParsedFilters (NLP → UI) ─────────────────────────────────────────────────
export type ParsedFilters = {
  sfdr?: number[];
  sri_min?: number;
  sri_max?: number;
  ter_max?: number;
  perf_1y_min?: number;
  perf_3y_min?: number;
  perf_5y_min?: number;
  vol_max?: number;           // volatilité 1 an max en %
  vol_3y_max?: number;        // volatilité 3 ans max en %
  sharpe_min?: number;        // ratio Sharpe 1 an min
  sharpe_3y_min?: number;     // ratio Sharpe 3 ans min
  drawdown_max?: number;      // perte max (magnitude positive) sur 3 ans, ex: 20 = drawdown limité à -20%
  no_entry_fee?: boolean;     // « sans frais d'entrée » : exclut les fonds à frais d'entrée connus
  aum_min?: number;
  track_record_min?: number;
  retrocession_min?: number; // en % (ex: 0.5 = 0.5%)
  envelopes?: string[];
  universe?: string[];        // type de produit (opcvm, etf, scpi…)
  tax_schemes?: string[];     // dispositifs de défiscalisation (fip/fip_corse/fip_outremer/fcpi/fcpr/fpci) → colonne tax_scheme
  asset_class?: string[];     // classe d'actif large (action, obligation, diversifie…) → asset_class_broad
  allocation_profile?: string[]; // profil d'allocation des diversifiés (prudent/equilibre/dynamique/flexible)
  insurers?: string[];        // assureurs référençant le fonds (ex: "AXA France", "SwissLife France")
  contracts?: string[];       // contrats précis, clé composite "Assureur::Contrat" (ex: "Suravenir::Linxea Spirit 2")
  gestionnaires?: string[];   // sélection rapide de sociétés de gestion (match exact, ex: "Amundi")
  region?: string[];         // zone géographique normalisée (world, europe, usa…)
  sector?: string[];
  exclude_sectors?: string[]; // secteurs à EXCLURE (négation : « peu exposé tech » → ["Technologie"])
  exclude_regions?: string[]; // zones à EXCLURE (négation : « hors US » → ["usa"])
  management_style?: string[];
  currency?: string[];
  morningstar_min?: number;
  manager_search?: string;
  free_text?: string;
  has_kid?: boolean;
  beats_benchmark?: boolean;  // « bat son indice » : alpha 3 ans > 0
  labels?: string[];          // labels officiels durabilité (isr/greenfin/finansol)
  // « Marché large » : écarte les fonds THÉMATIQUES (un secteur, une filière).
  //
  // 🛑 C'est la distinction qui manquait au schéma. `region_normalized='world'`
  // signifie « titres répartis dans le monde » — ce qui est VRAI de MSCI Water
  // comme de MSCI World. Mais « ETF monde » dans la bouche d'un CGP veut dire
  // « indice mondial LARGE, non thématique ». Sans ce filtre, une recherche
  // « ETF monde » rendait 780 lignes dont 247 fonds sectoriels : VanEck Defense,
  // VanEck Semiconductor, iShares Automation & Robotics, iShares Global Clean
  // Energy, quatre ETC sur l'or…
  //
  // Porté par la DONNÉE, pas par une règle de lecture : `sector` dit déjà le
  // thème, et « Multisecteur » dit déjà le marché large. On ne crée donc pas un
  // second champ qui répéterait le premier et finirait par diverger — on lit
  // celui qui existe. Prédicat null-safe : seul ce qui est POSITIVEMENT reconnu
  // comme thématique sort ; `sector IS NULL` (obligataire, non classé) reste.
  broad_market?: boolean;
  target_maturity?: boolean;  // fonds obligataires datés (à échéance) uniquement
  maturity_year_min?: number; // borne basse du millésime d'échéance (ex: 2027)
  maturity_year_max?: number; // borne haute du millésime d'échéance (ex: 2030)
  // Intention de TRI déduite de la formulation (« frais bas », « performant »…).
  // Éphémère : consommée au parse pour choisir sort_by/sort_dir, jamais
  // sérialisée comme filtre. `field` ∈ colonnes triables (VALID_SORT).
  sort_intent?: { field: string; dir: "asc" | "desc" };
  // Préférences DOUCES (jamais des filtres durs) : signaux du profil client sans
  // équivalent filtre fiable, consommés UNIQUEMENT par le score d'adéquation (fit)
  // pour nuancer le classement du couloir intention/profil. Sérialisées en pref_*.
  prefs?: {
    income?: boolean;        // objectif revenus / besoin de revenus réguliers
    envelopes?: string[];    // enveloppes à FAVORISER (TMI élevé → PER/PEA), pas à filtrer
    novice?: boolean;        // investisseur novice → écarter les produits complexes
    small_ticket?: boolean;  // petit montant → favoriser l'accessible retail
  };
};

// ─── FundDetailHF (fiche fonds — adapté aux données disponibles) ──────────────
export type NavPointHF = { date: string; nav: number };

export type FundDetailHF = {
  isin: string;
  name: string;
  gestionnaire: string | null;
  management_company: string | null;
  product_type: string | null;
  tickers: string[] | null;            // tickers boursiers (ETF cotés : DCAM, DCAMEUR…)
  category: string | null;             // catégorie brute (non normalisée)
  category_normalized: string | null;
  asset_class_broad: string | null;    // classe d'actif large, normalisée (colonne de référence)
  asset_class: string | null;          // classe d'actif fine (peut contenir un secteur)
  allocation_profile: string | null;   // profil d'allocation (diversifiés) : prudent/equilibre/dynamique/flexible
  region_normalized: string | null;
  region_exposure: string | null;      // exposition géographique brute
  currency: string | null;
  fund_domicile: string | null;        // domicile du fonds (déduit du préfixe ISIN)
  distribution_policy: string | null;  // 'capitalisation' | 'distribution' (déduit du nom)
  min_subscription_eur: number | null; // minimum d'investissement initial, en €
  price_per_share: number | null;       // prix de part (SCPI — investissement_scpi_metrics)
  dvm: number | null;                   // SCPI : taux de distribution (DVM), en % (ex. 5.0)
  tof: number | null;                   // SCPI : taux d'occupation financier, en % (ex. 91.2)
  scpi_period: string | null;           // SCPI : période des métriques (ex. « 2024-Q4 »)
  inception_date: string | null;
  track_record_years: number | null;
  hedged: boolean | null;              // version couverte en devise
  distributor_france: boolean | null;  // distribué en France
  ucits_compliant: boolean | null;     // conforme UCITS
  // 🛑 NI `data_source` NI `field_sources` : la provenance par champ (« morningstar »…)
  // partirait dans chaque fiche publique, HTML indexé compris, sans qu'aucun écran ne la
  // lise. Elle reste en base, jamais servie.
  sfdr_article: number | null;
  risk_score: number | null;
  srri: number | null;
  management_style: string | null;
  performance_1y: number | null;
  performance_3y: number | null;
  performance_5y: number | null;
  volatility_1y: number | null;
  volatility_3y: number | null;
  sharpe_1y: number | null;
  sharpe_3y: number | null;
  max_drawdown_1y: number | null;
  max_drawdown_3y: number | null;
  ongoing_charges: number | null;
  ter: number | null;
  // Benchmark + alpha vs indice (migration 20260619100000). alpha_* : écart
  // fonds − indice (1y cumulé, 3y/5y annualisé, %). benchmark_perf_* : rendement
  // de l'indice (cumulé %, annualisé à la lecture comme performance_*).
  // benchmark_is_category=true → indice de catégorie (proxy) ; false → indice
  // exact répliqué (ETF vanille). tracking_diff_* : legacy (déprécié, lu en repli).
  benchmark_index: string | null;
  benchmark_variant: string | null;   // 'net' | 'gross' | 'price'
  benchmark_is_category: boolean | null;
  benchmark_perf_1y: number | null;
  benchmark_perf_3y: number | null;
  benchmark_perf_5y: number | null;
  alpha_1y: number | null;
  alpha_3y: number | null;
  alpha_5y: number | null;
  tracking_diff_1y: number | null;
  tracking_diff_3y: number | null;
  tracking_diff_5y: number | null;
  // Durabilité / DDA (migration 20260619140000) : SFDR (sfdr_article) + labels
  // déjà présents ; ces 3 catégories MiFID sont enrichies en fond, null sinon.
  taxonomy_alignment_pct: number | null;
  sustainable_investment_pct: number | null;
  pai_considered: boolean | null;
  // Exclusions sectorielles documentées (EET, migration 20260721160000) :
  // {clé canonique: bool} — true = le fonds exclut le secteur, false = il
  // documente ne PAS l'exclure ; clé absente/null = inconnu.
  esg_exclusions: Record<string, boolean> | null;
  pea_eligible: boolean | null;
  per_eligible: boolean | null;
  av_lux_eligible: boolean | null;
  av_fr_eligible: boolean | null;
  pea_pme_eligible: boolean | null;
  cto_eligible: boolean | null;
  // Défiscalisation (FIP/FCPI/FCPR) : renseignée pour les fonds fiscaux, null sinon.
  // tax_reduction_rate = fraction de réduction d'IR à la souscription (0.18/0.30 ;
  // 0.0 pour un FCPR, dont l'avantage porte sur l'exonération des plus-values).
  tax_scheme: string | null;          // 'fip' | 'fip_corse' | 'fip_outremer' | 'fcpi' | 'fcpr' | 'fpci'
  tax_reduction_rate: number | null;  // fraction (ex. 0.18) — jamais convertie en base
  tax_lock_up_years: number | null;   // durée de blocage minimale (ans)
  vintage_year: number | null;        // millésime (année de collecte)
  tax_regime_detail: string | null;   // 'ir_pme' | 'exoneration_pv' | 'apport_cession_150_0_b_ter'
  investment_quota_note: string | null; // quota d'investissement statutaire (texte indicatif)
  // Frais détaillés (migration 20260529000004)
  entry_fee_max: number | null;
  exit_fee_max: number | null;
  performance_fee: number | null;
  retrocession_cgp: number | null;
  holding_period_years: number | null;
  aum_eur: number | null;
  morningstar_rating: number | null;
  labels: string[] | null;
  kid_url: string | null;
  nav_history: NavPointHF[];
  holdings: FundHoldingHF[];
  sectors: FundBreakdownHF[];
  geos: FundBreakdownHF[];
  insurers?: FundInsurerRef[];  // référencement assurantiel (assureur + contrats)
  contract_terms?: FundContractTerms[];  // frais d'enveloppe par contrat référencé
  structured?: StructuredProductHF | null;  // attributs produit structuré (investissement_structured_products)
};

// Attributs spécifiques d'un produit structuré / fonds à formule
// (table investissement_structured_products). Pourcentages en points (7.08 = 7,08 %).
export type StructuredProductHF = {
  famille: string | null;              // fonds à formule | EMTN | certificat | note
  mecanisme: string | null;            // autocall | phoenix | athena | coupon digital | taux fixe…
  emetteur: string | null;             // banque émettrice / garant
  gestionnaire: string | null;         // société de gestion / distributeur
  sous_jacent: string | null;          // indice / action / panier
  sous_jacent_type: string | null;     // indice | action | panier | thématique | taux
  protection_capital_pct: number | null;   // niveau de protection du capital à l'échéance (%)
  protection_type: string | null;      // garanti à échéance | protégé partiel | barrière désactivante
  barriere_protection_pct: number | null;  // barrière de protection / PDI (ex 40 => -40 %)
  barriere_rappel_pct: number | null;  // seuil de rappel anticipé (autocall)
  barriere_coupon_pct: number | null;  // seuil de versement du coupon
  coupon_pct: number | null;           // coupon conditionnel annualisé (%)
  frequence_observation: string | null;// annuelle | trimestrielle | mensuelle
  date_lancement: string | null;
  date_echeance: string | null;        // maturité / remboursement final
  duree_max_annees: number | null;
  statut: string | null;               // en cours | échu
  periode_commercialisation: string | null;
  source_url: string | null;
};

// Référencement d'un fonds chez un assureur (sortie get_fund_insurers)
type FundInsurerRef = {
  company: string;
  // Peut être null : get_fund_insurers renvoie un assureur référencé sans
  // liste de contrats détaillée. Toujours garder avec `?? []` avant .filter/.map.
  contracts: string[] | null;
  // Minimum de souscription du support PAR CONTRAT, en euros ({ "Nom contrat": 1000 }).
  // Présent uniquement pour les contrats où le minimum de CE support est connu
  // (table investissement_av_fund_envelope_terms). Peut être null/absent.
  minimums?: Record<string, number> | null;
};

// Économie d'un contrat où le fonds est référencé (sortie get_fund_contract_economics).
// ⚠ Frais exprimés en POURCENTAGE direct (0.65 = 0,65 %), contrairement aux frais
// FONDS de FundDetailHF qui sont en fraction — ne pas ×100 à l'affichage.
export type FundContractTerms = {
  key: string;           // "Assureur::Contrat"
  company: string;
  contract: string;
  frais_entree_pct: number | null;
  frais_gestion_uc_pct: number | null;
  frais_gestion_fonds_euros_pct: number | null;
  frais_arbitrage_pct: number | null;
  confidence: string | null;
};

export type FundHoldingHF = {
  rank: number;
  position_name: string;
  ticker: string | null;
  asset_type: string | null;
  sector: string | null;
  country: string | null;
  weight: number;
};

export type FundBreakdownHF = {
  label: string;
  weight: number;
};
