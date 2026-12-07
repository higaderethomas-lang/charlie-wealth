-- Mesures de risque des fonds déposés (export Quantalys ou fichier du CGP).
-- Un fonds déposé n'a pas de série de prix locale : `inv_prices_stale` le marque
-- « périmé » et la vue masquait sa volatilité, son Sharpe et sa perte max, alors que
-- ses performances restaient visibles grâce à `__ext_fresh` (valeurs fournies par une
-- source externe, mises à jour depuis moins de 150 jours). Même règle ici pour les six
-- mesures de risque ; les valeurs aberrantes (`__insane_*`) restent masquées.
-- Vue recopiée de schema.sql : seules les six lignes de risque changent (mêmes
-- colonnes, même ordre, mêmes types), les vues dépendantes n'ont rien à refaire.

CREATE OR REPLACE VIEW "public"."investissement_funds_cgp" AS
 SELECT "isin",
    "name",
    "product_type",
    "asset_class_broad",
    "asset_class",
    "category_normalized",
    "region_normalized",
    "sector",
    "management_style",
    "management_company_normalized" AS "gestionnaire",
    "aum_eur",
    "currency",
    "inception_date",
    "track_record_years",
    "ter",
    "ongoing_charges",
    "entry_fee_max",
    "exit_fee_max",
    "performance_fee",
    "retrocession_cgp",
    "holding_period_years",
    (
        CASE
            WHEN ("__stale" AND (NOT ("__ext_fresh" AND ("performance_1y" >= ('-60'::integer)::numeric) AND ("performance_1y" <= (200)::numeric)))) THEN NULL::numeric
            ELSE "performance_1y"
        END)::numeric(8,4) AS "performance_1y",
        CASE
            WHEN ("__stale" AND (NOT ("__ext_fresh" AND ("performance_3y" >= ('-90'::integer)::numeric) AND ("performance_3y" <= (1000)::numeric)))) THEN NULL::numeric
            ELSE "public"."inv_annualize_pt"("performance_3y", (3)::numeric, "product_type")
        END AS "performance_3y",
        CASE
            WHEN ("__stale" AND (NOT ("__ext_fresh" AND ("performance_5y" >= ('-95'::integer)::numeric) AND ("performance_5y" <= (1000)::numeric)))) THEN NULL::numeric
            ELSE "public"."inv_annualize_pt"("performance_5y", (5)::numeric, "product_type")
        END AS "performance_5y",
    (
        CASE
            WHEN "__stale" THEN NULL::numeric
            ELSE "average_performance"
        END)::numeric(8,4) AS "average_performance",
    (
        CASE
            WHEN (("__stale" AND NOT COALESCE("__ext_fresh", false)) OR "__insane_1y") THEN NULL::numeric
            ELSE "volatility_1y"
        END)::numeric(8,4) AS "volatility_1y",
    (
        CASE
            WHEN (("__stale" AND NOT COALESCE("__ext_fresh", false)) OR "__insane_3y") THEN NULL::numeric
            ELSE "volatility_3y"
        END)::numeric(8,4) AS "volatility_3y",
    (
        CASE
            WHEN (("__stale" AND NOT COALESCE("__ext_fresh", false)) OR "__insane_1y") THEN NULL::numeric
            ELSE "sharpe_1y"
        END)::numeric(8,4) AS "sharpe_1y",
    (
        CASE
            WHEN (("__stale" AND NOT COALESCE("__ext_fresh", false)) OR "__insane_3y") THEN NULL::numeric
            ELSE "sharpe_3y"
        END)::numeric(8,4) AS "sharpe_3y",
    (
        CASE
            WHEN (("__stale" AND NOT COALESCE("__ext_fresh", false)) OR "__insane_1y") THEN NULL::numeric
            ELSE "max_drawdown_1y"
        END)::numeric(8,4) AS "max_drawdown_1y",
    (
        CASE
            WHEN (("__stale" AND NOT COALESCE("__ext_fresh", false)) OR "__insane_3y") THEN NULL::numeric
            ELSE "max_drawdown_3y"
        END)::numeric(8,4) AS "max_drawdown_3y",
    "sri" AS "risk_score",
    "sfdr_article",
    "labels",
    "pea_eligible",
    "pea_pme_eligible",
    "per_eligible",
    "av_fr_eligible",
    "av_lux_eligible",
    "cto_eligible",
    "ucits_compliant",
    "is_institutional",
        CASE
            WHEN (("is_institutional" IS FALSE) OR ("is_institutional" IS NULL)) THEN true
            ELSE false
        END AS "accessible_retail",
    "hedged",
    "morningstar_rating",
    "share_class_group_id",
    "kid_url",
    "kid_parsed_at",
    "data_completeness",
    "data_source",
    "field_sources",
    "updated_at",
    "is_primary_share_class",
    "tickers",
    "tickers_search",
    "allocation_profile",
    "benchmark_index",
    "benchmark_variant",
    "benchmark_is_category",
    (
        CASE
            WHEN "__stale" THEN NULL::numeric
            ELSE "alpha_1y"
        END)::numeric(8,4) AS "alpha_1y",
    (
        CASE
            WHEN "__stale" THEN NULL::numeric
            ELSE "alpha_3y"
        END)::numeric(8,4) AS "alpha_3y",
    (
        CASE
            WHEN "__stale" THEN NULL::numeric
            ELSE "alpha_5y"
        END)::numeric(8,4) AS "alpha_5y",
    "esg_exclusions",
    "sustainable_investment_pct",
    "taxonomy_alignment_pct",
    "pai_considered",
    "tax_scheme",
    "tax_reduction_rate",
    "tax_lock_up_years",
    "vintage_year",
    "per_refute_par_referencement"
   FROM ( SELECT "f_1"."isin",
            "f_1"."name",
            "f_1"."product_type",
            "f_1"."management_company",
            "f_1"."category",
            "f_1"."asset_class",
            "f_1"."region_exposure",
            "f_1"."currency",
            "f_1"."hedged",
            "f_1"."inception_date",
            "f_1"."track_record_years",
            "f_1"."pea_eligible",
            "f_1"."distributor_france",
            "f_1"."risk_level",
            "f_1"."srri",
            "f_1"."aum_eur",
            "f_1"."morningstar_rating",
            "f_1"."ongoing_charges",
            "f_1"."data_source",
            "f_1"."performance_1y",
            "f_1"."performance_3y",
            "f_1"."performance_5y",
            "f_1"."average_performance",
            "f_1"."volatility_1y",
            "f_1"."volatility_3y",
            "f_1"."sharpe_1y",
            "f_1"."sharpe_3y",
            "f_1"."max_drawdown_1y",
            "f_1"."max_drawdown_3y",
            "f_1"."sfdr_article",
            "f_1"."ter",
            "f_1"."sri",
            "f_1"."kid_url",
            "f_1"."kid_hash",
            "f_1"."kid_parsed_at",
            "f_1"."data_completeness",
            "f_1"."created_at",
            "f_1"."updated_at",
            "f_1"."field_sources",
            "f_1"."av_lux_eligible",
            "f_1"."share_class_group_id",
            "f_1"."management_company_normalized",
            "f_1"."asset_class_broad",
            "f_1"."sector",
            "f_1"."region_normalized",
            "f_1"."management_style",
            "f_1"."labels",
            "f_1"."per_eligible",
            "f_1"."ucits_compliant",
            "f_1"."is_institutional",
            "f_1"."min_subscription_eur",
            "f_1"."category_normalized",
            "f_1"."ter_pct",
            "f_1"."ongoing_charges_pct",
            "f_1"."av_fr_eligible",
            "f_1"."pea_pme_eligible",
            "f_1"."cto_eligible",
            "f_1"."entry_fee_max",
            "f_1"."exit_fee_max",
            "f_1"."performance_fee",
            "f_1"."retrocession_cgp",
            "f_1"."holding_period_years",
            "f_1"."is_primary_share_class",
            "f_1"."benchmark_index",
            "f_1"."benchmark_code",
            "f_1"."benchmark_variant",
            "f_1"."tracking_diff_1y",
            "f_1"."tracking_diff_3y",
            "f_1"."tracking_diff_5y",
            "f_1"."tracking_diff_computed_at",
            "f_1"."tickers",
            "f_1"."tickers_search",
            "f_1"."allocation_profile",
            "f_1"."benchmark_is_category",
            "f_1"."benchmark_perf_1y",
            "f_1"."benchmark_perf_3y",
            "f_1"."benchmark_perf_5y",
            "f_1"."alpha_1y",
            "f_1"."alpha_3y",
            "f_1"."alpha_5y",
            "f_1"."benchmark_computed_at",
            "f_1"."taxonomy_alignment_pct",
            "f_1"."sustainable_investment_pct",
            "f_1"."pai_considered",
            "f_1"."sustainability_source",
            "f_1"."sustainability_computed_at",
            "f_1"."esg_exclusions",
            "f_1"."esg_exclusions_source",
            "f_1"."esg_exclusions_updated_at",
            "f_1"."tax_scheme",
            "f_1"."tax_reduction_rate",
            "f_1"."tax_lock_up_years",
            "f_1"."vintage_year",
            "f_1"."per_refute_par_referencement",
            "public"."inv_prices_stale"("cov"."last_price_date", "cov"."n_points", "f_1"."product_type") AS "__stale",
            (("cov"."last_price_date" IS NULL) AND ("f_1"."updated_at" > (CURRENT_DATE - 150))) AS "__ext_fresh",
            (("f_1"."product_type" = ANY (ARRAY['opcvm'::"text", 'etf'::"text"])) AND ("f_1"."asset_class_broad" IS DISTINCT FROM 'crypto'::"text") AND (COALESCE("f_1"."name", ''::"text") !~* 'leverage|levier|inverse|\mbear\m|ultra|\m[2-3]x\m|\mx[2-3]\m|daily.*[2-3]|crypto|bitcoin|blockchain|digital asset'::"text") AND ("f_1"."volatility_1y" > (60)::numeric)) AS "__insane_1y",
            (("f_1"."product_type" = ANY (ARRAY['opcvm'::"text", 'etf'::"text"])) AND ("f_1"."asset_class_broad" IS DISTINCT FROM 'crypto'::"text") AND (COALESCE("f_1"."name", ''::"text") !~* 'leverage|levier|inverse|\mbear\m|ultra|\m[2-3]x\m|\mx[2-3]\m|daily.*[2-3]|crypto|bitcoin|blockchain|digital asset'::"text") AND (("f_1"."volatility_3y" > (60)::numeric) OR ("f_1"."max_drawdown_3y" < ('-90'::integer)::numeric))) AS "__insane_3y"
           FROM ("public"."investissement_funds" "f_1"
             LEFT JOIN "public"."investissement_fund_price_coverage" "cov" ON (("cov"."isin" = "f_1"."isin")))) "f"
  WHERE ("isin" !~~ 'CSSF\_%'::"text");

COMMENT ON VIEW "public"."investissement_funds_cgp" IS 'Univers visible (screener, fiche, recherche). Exclut l''espace de nommage CSSF_ : registre d''entités luxembourgeoises sans ISIN, importé pour rapprochement, jamais rapproché.';

COMMENT ON FUNCTION "public"."inv_prices_stale"("p_last" "date", "p_n" integer, "p_type" "text") IS 'true => masquer les metriques derivees du prix (serie absente/perimee >45j/minuscule <8 pts). Perimetre : opcvm/etf/crypto. Source unique des seuils. Les valeurs fournies par une source externe recente (__ext_fresh dans investissement_funds_cgp) restent visibles.';

-- Les vues matérialisées lisent cette vue : on les recalcule pour une base déjà remplie.
REFRESH MATERIALIZED VIEW investissement_fund_insurers_mv;
REFRESH MATERIALIZED VIEW investissement_contract_groups_mv;
REFRESH MATERIALIZED VIEW investissement_insurers_list_mv;
REFRESH MATERIALIZED VIEW investissement_contract_metrics_mv;
