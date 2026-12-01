-- Structure de la base locale de Charlie Wealth.
-- Générée par scripts/clean-schema.mjs depuis un export de la base de production
-- (structure seule, aucune donnée). Les évolutions passent par db/migrations/.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
SET check_function_bodies = false;

CREATE OR REPLACE FUNCTION "public"."get_best_share_classes"("p_min_completeness" integer DEFAULT 60) RETURNS TABLE("isin" "text", "name" "text", "product_type" "text", "asset_class" "text", "category_normalized" "text", "region_normalized" "text", "gestionnaire" "text", "ter" numeric, "ongoing_charges" numeric, "performance_1y" numeric, "performance_3y" numeric, "performance_5y" numeric, "volatility_3y" numeric, "sharpe_3y" numeric, "max_drawdown_3y" numeric, "risk_score" integer, "sfdr_article" integer, "labels" "jsonb", "pea_eligible" boolean, "av_lux_eligible" boolean, "per_eligible" boolean, "aum_eur" numeric, "morningstar_rating" integer, "data_completeness" numeric, "share_class_group_id" "text", "kid_url" "text")
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  SELECT DISTINCT ON (COALESCE(f.share_class_group_id, f.isin))
    f.isin::text,
    f.name::text,
    f.product_type::text,
    f.asset_class::text,
    f.category_normalized::text,
    f.region_normalized::text,
    f.gestionnaire::text,
    f.ter,
    f.ongoing_charges,
    f.performance_1y,
    f.performance_3y,
    f.performance_5y,
    f.volatility_3y,
    f.sharpe_3y,
    f.max_drawdown_3y,
    f.risk_score::integer,
    f.sfdr_article::integer,
    f.labels::jsonb,
    f.pea_eligible,
    f.av_lux_eligible,
    f.per_eligible,
    f.aum_eur,
    f.morningstar_rating::integer,
    f.data_completeness,
    f.share_class_group_id::text,
    f.kid_url::text
  FROM investissement_funds_cgp f
  WHERE f.data_completeness >= p_min_completeness
  ORDER BY
    COALESCE(f.share_class_group_id, f.isin),
    f.aum_eur DESC NULLS LAST,
    f.data_completeness DESC
$$;

CREATE OR REPLACE FUNCTION "public"."get_contract_overview"("p_key" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  WITH supports AS (
    SELECT v.isin, v.asset_class_broad, v.region_normalized,
           v.risk_score, v.gestionnaire,
           COALESCE(v.ongoing_charges, v.ter) AS fee
    FROM investissement_funds_cgp_ref v
    WHERE v.is_primary_share_class
      AND v.data_completeness >= 50
      AND v.contracts @> ARRAY[p_key]
  ),
  grp AS (
    SELECT g.company, g.repr_key, g.repr_contract, g.group_key
    FROM investissement_contract_groups_mv g
    WHERE g.key = p_key
    LIMIT 1
  ),
  grp_agg AS (
    SELECT gg.company,
           gg.repr_contract AS contract,
           to_jsonb(array_agg(DISTINCT g2.contract_type ORDER BY g2.contract_type)) AS types,
           bool_and(g2.closed) AS closed,
           COALESCE(
             jsonb_agg(jsonb_build_object('contract', g2.contract, 'key', g2.key)
                       ORDER BY g2.contract) FILTER (WHERE g2.key <> gg.repr_key),
             '[]'::jsonb
           ) AS variants
    FROM grp gg
    JOIN investissement_contract_groups_mv g2 ON g2.group_key = gg.group_key
    GROUP BY gg.company, gg.repr_contract
  )
  SELECT jsonb_build_object(
    'key',      p_key,
    'company',  COALESCE((SELECT company  FROM grp_agg), split_part(p_key, '::', 1)),
    'contract', COALESCE((SELECT contract FROM grp_agg), substr(p_key, position('::' in p_key) + 2)),
    'types',    COALESCE((SELECT types    FROM grp_agg), '["av"]'::jsonb),
    'closed',   COALESCE((SELECT closed   FROM grp_agg), false),
    'variants', COALESCE((SELECT variants FROM grp_agg), '[]'::jsonb),
    'funds',    (SELECT count(*) FROM supports),
    'avg_fee',  (SELECT avg(fee) FROM supports WHERE fee IS NOT NULL),
    'classes',  (SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'n', n) ORDER BY n DESC, label), '[]'::jsonb)
                 FROM (SELECT COALESCE(asset_class_broad, 'non classé') AS label, count(*) AS n
                       FROM supports GROUP BY 1 ORDER BY n DESC LIMIT 8) x),
    'regions',  (SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'n', n) ORDER BY n DESC, label), '[]'::jsonb)
                 FROM (SELECT region_normalized AS label, count(*) AS n
                       FROM supports WHERE region_normalized IS NOT NULL AND region_normalized <> ''
                       GROUP BY 1 ORDER BY n DESC LIMIT 8) x),
    'managers', (SELECT COALESCE(jsonb_agg(jsonb_build_object('label', label, 'n', n) ORDER BY n DESC, label), '[]'::jsonb)
                 FROM (SELECT gestionnaire AS label, count(*) AS n
                       FROM supports WHERE gestionnaire IS NOT NULL AND gestionnaire <> ''
                       GROUP BY 1 ORDER BY n DESC LIMIT 6) x),
    'sri',      (SELECT COALESCE(jsonb_object_agg(risk_score::text, n), '{}'::jsonb)
                 FROM (SELECT risk_score, count(*) AS n
                       FROM supports WHERE risk_score IS NOT NULL GROUP BY 1) x),
    'terms',    (
                 SELECT to_jsonb(t)
                 FROM investissement_av_contract_terms t
                 WHERE t.key IN (
                   SELECT g.key FROM investissement_contract_groups_mv g
                   WHERE g.group_key = (SELECT group_key FROM grp)
                 )
                 ORDER BY (t.key = p_key) DESC,
                          (t.confidence = 'scraped') DESC, t.as_of DESC NULLS LAST
                 LIMIT 1
                )
  );
$$;

CREATE OR REPLACE FUNCTION "public"."get_contracts_comparison"("p_keys" "text"[]) RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  WITH sel AS (
    -- Groupes sélectionnés (clé représentative = repr_key), tous assureurs confondus.
    SELECT DISTINCT company, group_key, repr_key, repr_contract
    FROM investissement_contract_groups_mv
    WHERE repr_key = ANY(p_keys)
  ),
  grp AS (
    SELECT s.company, s.group_key, s.repr_key, s.repr_contract,
           bool_and(g.closed) AS closed,
           to_jsonb(array_agg(DISTINCT g.contract_type ORDER BY g.contract_type)) AS types
    FROM sel s
    JOIN investissement_contract_groups_mv g
      ON g.group_key = s.group_key AND g.company = s.company
    GROUP BY s.company, s.group_key, s.repr_key, s.repr_contract
  ),
  agg AS (
    SELECT gr.company, gr.group_key, gr.repr_key, gr.repr_contract, gr.closed, gr.types,
           sup.funds, sup.avg_fee, sup.sri_avg, sup.top_class
    FROM grp gr
    JOIN LATERAL (
      SELECT count(*) AS funds,
             avg(COALESCE(v.ongoing_charges, v.ter)) AS avg_fee,
             avg(v.risk_score::numeric) AS sri_avg,
             mode() WITHIN GROUP (ORDER BY v.asset_class_broad)
               FILTER (WHERE v.asset_class_broad IS NOT NULL) AS top_class
      FROM investissement_funds_cgp_ref v
      WHERE v.contracts @> ARRAY[gr.repr_key]
        AND v.is_primary_share_class AND v.data_completeness >= 50
    ) sup ON true
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'company',                  a.company,
      'key',                      a.repr_key,
      'contract',                 a.repr_contract,
      'types',                    a.types,
      'closed',                   a.closed,
      'funds',                    a.funds,
      'avg_fee',                  a.avg_fee,
      'sri_avg',                  a.sri_avg,
      'top_class',                a.top_class,
      'frais_entree_pct',         t.frais_entree_pct,
      'frais_gestion_uc_pct',     t.frais_gestion_uc_pct,
      'frais_arbitrage_pct',      t.frais_arbitrage_pct,
      'frais_arbitrage_note',     t.frais_arbitrage_note,
      'fonds_euros_taux_pct',     t.fonds_euros_taux_pct,
      'fonds_euros_annee',        t.fonds_euros_annee,
      'gestion_sous_mandat',      t.gestion_sous_mandat,
      'ticket_entree',            t.ticket_entree,
      'terms_confidence',         t.confidence,
      'insurer_kind',             p.kind,
      'insurer_groupe',           p.groupe,
      'insurer_solvabilite_2_pct',p.solvabilite_2_pct,
      'insurer_notation',         p.notation,
      'insurer_notation_agence',  p.notation_agence,
      'insurer_ppb_pct',          p.ppb_pct
    ) ORDER BY a.closed, a.funds DESC
  ), '[]'::jsonb)
  FROM agg a
  LEFT JOIN LATERAL (
    SELECT tt.frais_entree_pct, tt.frais_gestion_uc_pct, tt.frais_arbitrage_pct,
           tt.frais_arbitrage_note, tt.fonds_euros_taux_pct, tt.fonds_euros_annee,
           tt.gestion_sous_mandat, tt.ticket_entree, tt.confidence
    FROM investissement_av_contract_terms tt
    WHERE tt.key IN (
      SELECT g2.key FROM investissement_contract_groups_mv g2 WHERE g2.group_key = a.group_key
    )
    ORDER BY CASE tt.confidence WHEN 'scraped' THEN 3 WHEN 'curated' THEN 2 ELSE 1 END DESC,
             tt.as_of DESC NULLS LAST
    LIMIT 1
  ) t ON true
  LEFT JOIN investissement_av_insurer_profiles p ON p.company = a.company;
$$;

CREATE OR REPLACE FUNCTION "public"."get_contracts_list"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'company',    company,
      'contract',   repr_contract,
      'key',        repr_key,
      'funds',      funds,
      'group_size', group_size,
      'types',      types,
      'closed',     closed,
      'variants',   variants
    ) ORDER BY closed, company, funds DESC
  ), '[]'::jsonb)
  FROM (
    SELECT company, group_key, repr_key, repr_contract,
           max(funds)      AS funds,
           count(*)        AS group_size,
           bool_and(closed) AS closed,
           to_jsonb(array_agg(DISTINCT contract_type ORDER BY contract_type)) AS types,
           COALESCE(
             jsonb_agg(jsonb_build_object('contract', contract, 'key', key)
                       ORDER BY contract) FILTER (WHERE NOT is_representative),
             '[]'::jsonb
           ) AS variants
    FROM investissement_contract_groups_mv
    GROUP BY company, group_key, repr_key, repr_contract
  ) t;
$$;

CREATE OR REPLACE FUNCTION "public"."get_data_freshness"() RETURNS TABLE("product_type" "text", "total" bigint, "exploitables" bigint, "avg_completeness" numeric, "last_updated_at" timestamp with time zone, "updated_last_24h" bigint, "updated_last_7d" bigint)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    SET "statement_timeout" TO '60s'
    AS $$
  SELECT
    COALESCE(product_type, 'unknown')::text                                      AS product_type,
    COUNT(*)                                                                      AS total,
    COUNT(*) FILTER (WHERE data_completeness >= 80)                              AS exploitables,
    ROUND(AVG(data_completeness)::numeric, 1)                                    AS avg_completeness,
    MAX(updated_at)                                                               AS last_updated_at,
    COUNT(*) FILTER (WHERE updated_at > NOW() - INTERVAL '24 hours')             AS updated_last_24h,
    COUNT(*) FILTER (WHERE updated_at > NOW() - INTERVAL '7 days')              AS updated_last_7d
  FROM investissement_funds
  GROUP BY product_type
  ORDER BY total DESC;
$$;

CREATE OR REPLACE FUNCTION "public"."get_fund_contract_economics"("p_isin" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  WITH ref AS (
    SELECT contracts
    FROM investissement_funds_cgp_ref
    WHERE isin = p_isin
    LIMIT 1
  ),
  keys AS (
    SELECT DISTINCT u AS key,
           split_part(u, '::', 1)             AS company,
           substr(u, position('::' in u) + 2) AS contract
    FROM ref, unnest(contracts) AS u
  ),
  resolved AS (
    SELECT
      k.key, k.company, k.contract,
      COALESCE(te.frais_entree_pct,              tg.frais_entree_pct)              AS frais_entree_pct,
      COALESCE(te.frais_gestion_uc_pct,          tg.frais_gestion_uc_pct)          AS frais_gestion_uc_pct,
      COALESCE(te.frais_gestion_fonds_euros_pct, tg.frais_gestion_fonds_euros_pct) AS frais_gestion_fonds_euros_pct,
      COALESCE(te.frais_arbitrage_pct,           tg.frais_arbitrage_pct)           AS frais_arbitrage_pct,
      COALESCE(te.confidence,                    tg.confidence)                    AS confidence
    FROM keys k
    LEFT JOIN investissement_av_contract_terms te
      ON te.key = k.key
     AND (te.frais_gestion_uc_pct IS NOT NULL OR te.frais_entree_pct IS NOT NULL)
    LEFT JOIN investissement_contract_groups_mv g
      ON g.key = k.key
    LEFT JOIN investissement_av_contract_terms tg
      ON tg.key = g.repr_key
     AND (tg.frais_gestion_uc_pct IS NOT NULL OR tg.frais_entree_pct IS NOT NULL)
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'key',                           key,
        'company',                       company,
        'contract',                      contract,
        'frais_entree_pct',              frais_entree_pct,
        'frais_gestion_uc_pct',          frais_gestion_uc_pct,
        'frais_gestion_fonds_euros_pct', frais_gestion_fonds_euros_pct,
        'frais_arbitrage_pct',           frais_arbitrage_pct,
        'confidence',                    confidence
      )
      ORDER BY company, contract
    ),
    '[]'::jsonb
  )
  FROM resolved
  WHERE frais_gestion_uc_pct IS NOT NULL
     OR frais_entree_pct IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION "public"."get_fund_detail"("p_isin" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_row investissement_funds%ROWTYPE;
  v_ter_pctile numeric; v_perf3y_pctile numeric; v_peer_count int;
BEGIN
  SELECT * INTO v_row FROM investissement_funds WHERE isin = p_isin;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF v_row.ter IS NOT NULL AND v_row.category_normalized IS NOT NULL THEN
    SELECT
      ROUND(COUNT(*) FILTER (WHERE ter > v_row.ter)::numeric /
            NULLIF(COUNT(*) FILTER (WHERE ter IS NOT NULL), 0) * 100, 1),
      COUNT(*) FILTER (WHERE ter IS NOT NULL)
    INTO v_ter_pctile, v_peer_count
    FROM investissement_funds
    WHERE category_normalized = v_row.category_normalized AND isin <> p_isin;
  END IF;

  IF v_row.performance_3y IS NOT NULL AND v_row.category_normalized IS NOT NULL THEN
    SELECT ROUND(COUNT(*) FILTER (WHERE performance_3y < v_row.performance_3y)::numeric /
                 NULLIF(COUNT(*) FILTER (WHERE performance_3y IS NOT NULL), 0) * 100, 1)
    INTO v_perf3y_pctile
    FROM investissement_funds
    WHERE category_normalized = v_row.category_normalized AND isin <> p_isin;
  END IF;

  RETURN
    jsonb_build_object(
      'isin', v_row.isin, 'name', v_row.name, 'product_type', v_row.product_type,
      'management_company', v_row.management_company,
      'gestionnaire', v_row.management_company_normalized,
      'currency', v_row.currency, 'asset_class_broad', v_row.asset_class_broad,
      'asset_class', v_row.asset_class, 'category', v_row.category,
      'category_normalized', v_row.category_normalized, 'region_exposure', v_row.region_exposure,
      'region_normalized', v_row.region_normalized, 'sector', v_row.sector,
      'management_style', v_row.management_style,
      'ter', v_row.ter, 'ongoing_charges', v_row.ongoing_charges,
      'risk_score', v_row.sri, 'srri', v_row.srri, 'sfdr_article', v_row.sfdr_article,
      'performance_1y', v_row.performance_1y,
      'performance_3y', inv_annualize_pt(v_row.performance_3y, 3, v_row.product_type),
      'performance_5y', inv_annualize_pt(v_row.performance_5y, 5, v_row.product_type),
      'average_performance', v_row.average_performance,
      'volatility_1y', v_row.volatility_1y, 'volatility_3y', v_row.volatility_3y,
      'sharpe_1y', v_row.sharpe_1y, 'sharpe_3y', v_row.sharpe_3y,
      'max_drawdown_1y', v_row.max_drawdown_1y, 'max_drawdown_3y', v_row.max_drawdown_3y,
      'aum_eur', v_row.aum_eur, 'morningstar_rating', v_row.morningstar_rating
    )
    ||
    jsonb_build_object(
      'inception_date', v_row.inception_date, 'track_record_years', v_row.track_record_years,
      'pea_eligible', v_row.pea_eligible, 'per_eligible', v_row.per_eligible,
      'av_lux_eligible', v_row.av_lux_eligible, 'ucits_compliant', v_row.ucits_compliant,
      'is_institutional', v_row.is_institutional,
      'accessible_retail', CASE WHEN v_row.is_institutional IS FALSE OR v_row.is_institutional IS NULL THEN true ELSE false END,
      'hedged', v_row.hedged, 'distributor_france', v_row.distributor_france,
      'min_subscription_eur', v_row.min_subscription_eur, 'labels', v_row.labels,
      'kid_url', v_row.kid_url, 'kid_parsed_at', v_row.kid_parsed_at,
      'share_class_group_id', v_row.share_class_group_id, 'field_sources', v_row.field_sources,
      'data_source', v_row.data_source, 'data_completeness', v_row.data_completeness,
      'created_at', v_row.created_at, 'updated_at', v_row.updated_at,
      'allocation_profile', v_row.allocation_profile,
      'ter_percentile_in_category', v_ter_pctile,
      'perf3y_percentile_in_category', v_perf3y_pctile,
      'peer_count_in_category', v_peer_count
    )
    ||
    jsonb_build_object(
      'benchmark_index', v_row.benchmark_index,
      'benchmark_variant', v_row.benchmark_variant,
      'benchmark_is_category', v_row.benchmark_is_category,
      'benchmark_perf_1y', v_row.benchmark_perf_1y,
      'benchmark_perf_3y', inv_annualize_pt(v_row.benchmark_perf_3y, 3, 'opcvm'),
      'benchmark_perf_5y', inv_annualize_pt(v_row.benchmark_perf_5y, 5, 'opcvm'),
      'alpha_1y', v_row.alpha_1y, 'alpha_3y', v_row.alpha_3y, 'alpha_5y', v_row.alpha_5y,
      'taxonomy_alignment_pct', v_row.taxonomy_alignment_pct,
      'sustainable_investment_pct', v_row.sustainable_investment_pct,
      'pai_considered', v_row.pai_considered
    ) || jsonb_build_object('price_per_share', (SELECT m.price_per_share FROM investissement_scpi_metrics m WHERE m.isin = p_isin));
END;
$$;

COMMENT ON FUNCTION "public"."get_fund_detail"("p_isin" "text") IS 'Fiche complète d''un fonds + percentiles TER/perf3Y dans sa catégorie normalisée.
   ter_percentile=80 → moins cher que 80% des pairs.
   perf3y_percentile=70 → meilleures perf que 70% des pairs.';

CREATE OR REPLACE FUNCTION "public"."get_fund_insurers"("p_isin" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  WITH ref AS (
    SELECT isin, insurers, contracts
    FROM investissement_funds_cgp_ref
    WHERE isin = p_isin
    LIMIT 1
  ),
  comp AS (
    SELECT unnest(insurers) AS company FROM ref
  ),
  ctr AS (
    SELECT split_part(u, '::', 1)              AS company,
           substr(u, position('::' in u) + 2)  AS contract
    FROM ref, unnest(contracts) AS u
  ),
  mins AS (
    SELECT split_part(t.key, '::', 1)              AS company,
           substr(t.key, position('::' in t.key) + 2) AS contract,
           t.min_investment_eur
    FROM investissement_av_fund_envelope_terms t
    WHERE t.isin = (SELECT isin FROM ref)
      AND t.min_investment_eur IS NOT NULL
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object('company', c.company, 'contracts', t.contracts, 'minimums', m.minimums)
      ORDER BY c.company
    ),
    '[]'::jsonb
  )
  FROM comp c
  LEFT JOIN LATERAL (
    SELECT array_agg(DISTINCT ctr.contract ORDER BY ctr.contract)
             FILTER (WHERE ctr.contract IS NOT NULL) AS contracts
    FROM ctr WHERE ctr.company = c.company
  ) t ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_object_agg(mins.contract, mins.min_investment_eur) AS minimums
    FROM mins WHERE mins.company = c.company
  ) m ON true;
$$;

CREATE OR REPLACE FUNCTION "public"."get_insurer_comparison"("p_company" "text") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  WITH groups AS (
    SELECT company, group_key, repr_key, repr_contract,
           bool_and(closed) AS closed,
           to_jsonb(array_agg(DISTINCT contract_type ORDER BY contract_type)) AS types,
           COALESCE(
             jsonb_agg(jsonb_build_object('contract', contract, 'key', key)
                       ORDER BY contract) FILTER (WHERE NOT is_representative),
             '[]'::jsonb
           ) AS variants
    FROM investissement_contract_groups_mv
    WHERE company = p_company
    GROUP BY company, group_key, repr_key, repr_contract
  ),
  agg AS (
    SELECT g.group_key, g.repr_key, g.repr_contract, g.closed, g.types, g.variants,
           COALESCE(mm.funds, 0) AS funds, mm.avg_fee, mm.sri_avg, mm.top_class
    FROM groups g
    LEFT JOIN investissement_contract_metrics_mv mm ON mm.key = g.repr_key
  )
  SELECT jsonb_build_object(
    'company',     p_company,
    'funds_total', (SELECT funds FROM investissement_insurers_list_mv WHERE company = p_company),
    'contracts',   COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'key',                  a.repr_key,
          'contract',             a.repr_contract,
          'types',                a.types,
          'closed',               a.closed,
          'variants',             a.variants,
          'funds',                a.funds,
          'avg_fee',              a.avg_fee,
          'sri_avg',              a.sri_avg,
          'top_class',            a.top_class,
          'frais_entree_pct',     t.frais_entree_pct,
          'frais_gestion_uc_pct', t.frais_gestion_uc_pct,
          'fonds_euros_taux_pct', t.fonds_euros_taux_pct,
          'fonds_euros_annee',    t.fonds_euros_annee,
          'gestion_sous_mandat',  t.gestion_sous_mandat
        )
        ORDER BY a.closed, a.funds DESC
      )
      FROM agg a
      LEFT JOIN LATERAL (
        SELECT tt.frais_entree_pct, tt.frais_gestion_uc_pct, tt.fonds_euros_taux_pct,
               tt.fonds_euros_annee, tt.gestion_sous_mandat
        FROM investissement_av_contract_terms tt
        WHERE tt.key IN (
          SELECT g2.key FROM investissement_contract_groups_mv g2 WHERE g2.group_key = a.group_key
        )
        ORDER BY (tt.confidence = 'scraped') DESC, tt.as_of DESC NULLS LAST
        LIMIT 1
      ) t ON true
    ), '[]'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION "public"."get_insurers_list"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  SELECT COALESCE(
    jsonb_agg(jsonb_build_object('company', company, 'funds', funds) ORDER BY funds DESC),
    '[]'::jsonb)
  FROM investissement_insurers_list_mv;
$$;

CREATE OR REPLACE FUNCTION "public"."get_management_companies_list"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('company', gestionnaire, 'funds', n) ORDER BY n DESC), '[]'::jsonb)
  FROM (
    SELECT gestionnaire, count(*) AS n
    FROM investissement_funds_cgp
    WHERE gestionnaire IS NOT NULL AND gestionnaire <> ''
      AND (is_institutional IS NULL OR is_institutional = false)
      AND product_type NOT IN ('action','crypto','fps', 'structuré')
      AND data_completeness >= 50
    GROUP BY gestionnaire
    HAVING count(*) >= 8
    ORDER BY n DESC
    LIMIT 30
  ) t;
$$;

CREATE OR REPLACE FUNCTION "public"."get_partner_attributes"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $_$
with grp as (
  select company, group_key, repr_key, repr_contract,
         bool_and(closed) as closed,
         array_agg(distinct contract_type order by contract_type) as types
  from investissement_contract_groups_mv
  group by 1, 2, 3, 4
),
sup as (
  select k as key,
         count(*) as funds,
         avg(coalesce(v.ongoing_charges, v.ter)) as avg_fee,
         jsonb_strip_nulls(jsonb_build_object(
           'etf',       nullif(count(*) filter (where v.product_type = 'etf'), 0),
           'scpi',      nullif(count(*) filter (where v.product_type = 'scpi'), 0),
           'structuré', nullif(count(*) filter (where v.product_type = 'structuré'), 0),
           'fcpr',      nullif(count(*) filter (where v.product_type = 'fcpr'), 0),
           'fpci',      nullif(count(*) filter (where v.product_type = 'fpci'), 0)
         )) as univers
  from investissement_funds_cgp_ref v, unnest(v.contracts) k
  where v.is_primary_share_class
    and v.data_completeness >= 50
  group by 1
),
univ_ins as (
  select c as company, v.product_type as pt, count(distinct v.isin) as n
  from investissement_funds_cgp_ref v, unnest(v.insurers) c
  where v.is_primary_share_class
    and v.data_completeness >= 50
    and v.product_type in ('etf', 'scpi', 'structuré', 'fcpr', 'fpci')
  group by 1, 2
),
univ_ins_agg as (
  select company, jsonb_object_agg(pt, n) as univers from univ_ins group by 1
),
fe_millesime as (
  select company, max(annee) as annee
  from investissement_av_fonds_euros_history group by 1
),
fe as (
  select h.company, l.annee, max(h.taux_pct) as taux_pct
  from investissement_av_fonds_euros_history h
  join fe_millesime l on l.company = h.company and l.annee = h.annee
  group by h.company, l.annee
),
contrats as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'key',                  g.repr_key,
    'company',              g.company,
    'contract',             g.repr_contract,
    'types',                to_jsonb(g.types),
    'closed',               g.closed,
    'funds',                s.funds,
    'avg_fee',              s.avg_fee,
    'frais_entree_pct',     t.frais_entree_pct,
    'frais_gestion_uc_pct', t.frais_gestion_uc_pct,
    'frais_arbitrage_pct',  t.frais_arbitrage_pct,
    'fonds_euros_taux_pct', t.fonds_euros_taux_pct,
    'versement_min_eur',    case
                              when t.versement_min ~ '^[[:space:]0-9  ]+[[:space:]]*€?$'
                              then nullif(regexp_replace(t.versement_min, '[^0-9]', '', 'g'), '')::numeric
                            end,
    'univers',              coalesce(s.univers, '{}'::jsonb)
  ) order by g.company, g.repr_contract), '[]'::jsonb) as j
  from grp g
  left join sup s on s.key = g.repr_key
  left join investissement_av_contract_terms t on t.key = g.repr_key
),
contrats_par_env as (
  select g.company,
         jsonb_object_agg(e.env, e.n) filter (where e.n > 0) as par_env
  from (select distinct company from grp) g
  cross join lateral (
    select env, (
      select count(*) from grp x
      where x.company = g.company
        and env = any(x.types)
        and not (x.repr_contract = g.company
                 and (select count(*) from grp y where y.company = g.company) = 1)
    ) as n
    from unnest(array['av', 'capi', 'per', 'pea']) as env
  ) e
  group by g.company
),
assureurs as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'company',            i.company,
    'funds',              i.funds,
    'contracts',          coalesce(ce.par_env, '{}'::jsonb),
    'solvabilite_2_pct',  p.solvabilite_2_pct,
    'fonds_euros_taux_pct', f.taux_pct,
    'univers',            coalesce(u.univers, '{}'::jsonb)
  ) order by i.company), '[]'::jsonb) as j
  from investissement_insurers_list_mv i
  left join contrats_par_env ce on ce.company = i.company
  left join investissement_av_insurer_profiles p on p.company = i.company
  left join fe f on f.company = i.company
  left join univ_ins_agg u on u.company = i.company
)
select jsonb_build_object(
  'contracts', (select j from contrats),
  'insurers',  (select j from assureurs)
);
$_$;

COMMENT ON FUNCTION "public"."get_partner_attributes"() IS 'Attributs classables des contrats et des assureurs (frais, supports, univers par famille de produit, solvabilité, fonds euros). Sert les questions superlatives de l''onglet Partenaires.';

CREATE OR REPLACE FUNCTION "public"."get_screener_filter_options"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  WITH
    types AS (
      SELECT product_type AS val, COUNT(*) AS n
      FROM investissement_funds
      WHERE product_type IS NOT NULL
      GROUP BY product_type ORDER BY n DESC
    ),
    asset_classes AS (
      SELECT asset_class AS val, COUNT(*) AS n
      FROM investissement_funds
      WHERE asset_class IS NOT NULL
      GROUP BY asset_class ORDER BY n DESC LIMIT 30
    ),
    regions AS (
      SELECT region_normalized AS val, COUNT(*) AS n
      FROM investissement_funds
      WHERE region_normalized IS NOT NULL
      GROUP BY region_normalized ORDER BY n DESC
    ),
    categories AS (
      SELECT category_normalized AS val, COUNT(*) AS n
      FROM investissement_funds
      WHERE category_normalized IS NOT NULL
      GROUP BY category_normalized ORDER BY n DESC
    ),
    gestionnaires AS (
      SELECT management_company_normalized AS val, COUNT(*) AS n
      FROM investissement_funds
      WHERE management_company_normalized IS NOT NULL
      GROUP BY management_company_normalized ORDER BY n DESC LIMIT 150
    ),
    sfdr AS (
      SELECT sfdr_article AS val, COUNT(*) AS n
      FROM investissement_funds
      WHERE sfdr_article IS NOT NULL
      GROUP BY sfdr_article ORDER BY sfdr_article
    ),
    sectors AS (
      SELECT sector AS val, COUNT(*) AS n
      FROM investissement_funds
      WHERE sector IS NOT NULL
      GROUP BY sector ORDER BY n DESC
    ),
    management_styles AS (
      SELECT management_style AS val, COUNT(*) AS n
      FROM investissement_funds
      WHERE management_style IS NOT NULL
      GROUP BY management_style ORDER BY n DESC
    ),
    ter_range AS (
      SELECT
        ROUND(MIN(ter_pct)::numeric, 3) AS ter_min,
        ROUND(MAX(ter_pct)::numeric, 3) AS ter_max
      FROM investissement_funds
      WHERE ter_pct BETWEEN 0.01 AND 10
    ),
    perf3y_range AS (
      SELECT
        ROUND(MIN(performance_3y)::numeric, 2) AS perf3y_min,
        ROUND(MAX(performance_3y)::numeric, 2) AS perf3y_max
      FROM investissement_funds
      WHERE performance_3y BETWEEN -50 AND 200
    )
  SELECT jsonb_build_object(
    'product_types',      (SELECT jsonb_agg(jsonb_build_object('value', val, 'count', n)) FROM types),
    'asset_classes',      (SELECT jsonb_agg(jsonb_build_object('value', val, 'count', n)) FROM asset_classes),
    'regions',            (SELECT jsonb_agg(jsonb_build_object('value', val, 'count', n)) FROM regions),
    'categories',         (SELECT jsonb_agg(jsonb_build_object('value', val, 'count', n)) FROM categories),
    'gestionnaires',      (SELECT jsonb_agg(jsonb_build_object('value', val, 'count', n)) FROM gestionnaires),
    'sfdr_articles',      (SELECT jsonb_agg(jsonb_build_object('value', val, 'count', n)) FROM sfdr),
    'sectors',            (SELECT jsonb_agg(jsonb_build_object('value', val, 'count', n)) FROM sectors),
    'management_styles',  (SELECT jsonb_agg(jsonb_build_object('value', val, 'count', n)) FROM management_styles),
    'ter_range',          jsonb_build_object('min', (SELECT ter_min FROM ter_range), 'max', (SELECT ter_max FROM ter_range)),
    'perf_3y_range',      jsonb_build_object('min', (SELECT perf3y_min FROM perf3y_range), 'max', (SELECT perf3y_max FROM perf3y_range))
  );
$$;

CREATE OR REPLACE FUNCTION "public"."get_screener_stats"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  WITH
    totals AS (
      SELECT
        COUNT(*)                                              AS total_funds,
        COUNT(*) FILTER (WHERE data_completeness >= 60)       AS exploitable_funds,
        COUNT(*) FILTER (WHERE kid_url IS NOT NULL)            AS with_kid,
        COUNT(*) FILTER (WHERE retrocession_cgp > 0)           AS with_retrocession
      FROM investissement_funds
    ),
    by_type AS (
      SELECT product_type, COUNT(*) AS n
      FROM investissement_funds
      WHERE product_type IS NOT NULL
      GROUP BY product_type
    ),
    by_sfdr AS (
      SELECT sfdr_article, COUNT(*) AS n
      FROM investissement_funds
      WHERE sfdr_article IS NOT NULL
      GROUP BY sfdr_article
    ),
    avg_perf AS (
      SELECT ROUND(AVG(performance_3y)::numeric, 2) AS avg_perf_3y
      FROM investissement_funds
      WHERE performance_3y BETWEEN -50 AND 200
    )
  SELECT jsonb_build_object(
    'total_funds',        (SELECT total_funds        FROM totals),
    'exploitable_funds',  (SELECT exploitable_funds  FROM totals),
    'with_kid',           (SELECT with_kid           FROM totals),
    'with_retrocession',  (SELECT with_retrocession  FROM totals),
    'by_type',            (SELECT jsonb_object_agg(product_type, n) FROM by_type),
    'by_sfdr',            (SELECT jsonb_object_agg(sfdr_article::text, n) FROM by_sfdr),
    'avg_perf_3y',        (SELECT avg_perf_3y FROM avg_perf)
  );
$$;

CREATE OR REPLACE FUNCTION "public"."get_similar_funds"("p_isin" "text", "p_limit" integer DEFAULT 6) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_catalog'
    AS $$
DECLARE
  v_product_type text; v_category_normalized text; v_region_normalized text;
  v_asset_class_broad text; v_sector text; v_management_style text;
  v_sfdr_article smallint; v_sri smallint; v_results jsonb;
  v_source_levier boolean;
BEGIN
  SELECT product_type, category_normalized, region_normalized, asset_class_broad,
         sector, management_style, sfdr_article, sri, inv_est_levier(name)
  INTO v_product_type, v_category_normalized, v_region_normalized, v_asset_class_broad,
       v_sector, v_management_style, v_sfdr_article, v_sri, v_source_levier
  FROM investissement_funds WHERE isin = p_isin;
  IF NOT FOUND THEN RETURN '[]'::jsonb; END IF;

  SELECT jsonb_agg(row_to_json(r)) INTO v_results
  FROM (
    SELECT isin, name, management_company_normalized AS gestionnaire, product_type,
      category_normalized, region_normalized, sfdr_article, sri AS risk_score,
      ter, performance_1y, inv_annualize_pt(performance_3y, 3, product_type) AS performance_3y,
      morningstar_rating, retrocession_cgp, data_completeness,
      (CASE WHEN asset_class_broad = v_asset_class_broad THEN 2 ELSE 0 END +
       CASE WHEN sfdr_article = v_sfdr_article THEN 2 ELSE 0 END +
       CASE WHEN region_normalized = v_region_normalized THEN 1 ELSE 0 END +
       CASE WHEN v_sri IS NOT NULL AND sri IS NOT NULL AND ABS(sri - v_sri) <= 1 THEN 3
            WHEN v_sri IS NOT NULL AND sri IS NOT NULL AND ABS(sri - v_sri) = 2 THEN 1
            ELSE 0 END +
       CASE WHEN management_style IS NOT DISTINCT FROM v_management_style THEN 1 ELSE 0 END +
       CASE WHEN sector IS NOT DISTINCT FROM v_sector THEN 2 ELSE 0 END) AS similarity_score
    FROM investissement_funds
    WHERE isin <> p_isin AND product_type = v_product_type
      AND category_normalized = v_category_normalized AND data_completeness >= 60
      AND (v_source_levier OR NOT inv_est_levier(name))
    ORDER BY similarity_score DESC,
      ABS(COALESCE(sri, 99) - COALESCE(v_sri, sri, 99)) ASC,
      aum_eur DESC NULLS LAST, data_completeness DESC
    LIMIT p_limit
  ) r;

  IF v_results IS NULL OR jsonb_array_length(v_results) < p_limit THEN
    SELECT jsonb_agg(row_to_json(r)) INTO v_results
    FROM (
      SELECT isin, name, management_company_normalized AS gestionnaire, product_type,
        category_normalized, region_normalized, sfdr_article, sri AS risk_score,
        ter, performance_1y, inv_annualize_pt(performance_3y, 3, product_type) AS performance_3y,
        morningstar_rating, retrocession_cgp, data_completeness,
        CASE WHEN category_normalized = v_category_normalized THEN 3 ELSE 0 END +
        CASE WHEN asset_class_broad = v_asset_class_broad THEN 2 ELSE 0 END +
        CASE WHEN sfdr_article = v_sfdr_article THEN 2 ELSE 0 END +
        CASE WHEN region_normalized = v_region_normalized THEN 1 ELSE 0 END +
        CASE WHEN v_sri IS NOT NULL AND sri IS NOT NULL AND ABS(sri - v_sri) <= 1 THEN 3
             WHEN v_sri IS NOT NULL AND sri IS NOT NULL AND ABS(sri - v_sri) = 2 THEN 1
             ELSE 0 END +
        CASE WHEN management_style IS NOT DISTINCT FROM v_management_style THEN 1 ELSE 0 END +
        CASE WHEN sector IS NOT DISTINCT FROM v_sector THEN 2 ELSE 0 END AS similarity_score
      FROM investissement_funds
      WHERE isin <> p_isin AND product_type = v_product_type
        AND (category_normalized = v_category_normalized OR region_normalized = v_region_normalized)
        AND data_completeness >= 60
        AND (v_source_levier OR NOT inv_est_levier(name))
      ORDER BY similarity_score DESC,
        ABS(COALESCE(sri, 99) - COALESCE(v_sri, sri, 99)) ASC,
        aum_eur DESC NULLS LAST, data_completeness DESC
      LIMIT p_limit
    ) r;
  END IF;
  RETURN COALESCE(v_results, '[]'::jsonb);
END;
$$;

COMMENT ON FUNCTION "public"."get_similar_funds"("p_isin" "text", "p_limit" integer) IS 'Retourne jusqu''à p_limit fonds similaires (même type/catégorie/région, complétude ≥ 60).';

CREATE OR REPLACE FUNCTION "public"."get_top_performers"("p_product_type" "text" DEFAULT NULL::"text", "p_category" "text" DEFAULT NULL::"text", "p_region" "text" DEFAULT NULL::"text", "p_sort_by" "text" DEFAULT 'performance_3y'::"text", "p_limit" integer DEFAULT 10, "p_min_completeness" integer DEFAULT 70, "p_min_aum" bigint DEFAULT NULL::bigint) RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  SELECT jsonb_agg(row_to_json(t))
  FROM (
    SELECT
      isin, name, product_type, asset_class, category_normalized, region_normalized,
      management_company_normalized AS gestionnaire,
      ter, ongoing_charges,
      performance_1y,
      inv_annualize_pt(performance_3y, 3, product_type) AS performance_3y,
      inv_annualize_pt(performance_5y, 5, product_type) AS performance_5y,
      volatility_1y, sharpe_3y, aum_eur, morningstar_rating,
      sfdr_article, sri AS risk_score, labels,
      pea_eligible, per_eligible, av_lux_eligible,
      data_completeness, kid_url, inception_date, track_record_years
    FROM investissement_funds
    WHERE
      (p_product_type IS NULL OR product_type = p_product_type)
      AND (p_category IS NULL OR category_normalized = p_category)
      AND (p_region IS NULL OR region_normalized = p_region)
      AND is_institutional IS NOT TRUE
      AND data_completeness >= p_min_completeness
      AND (p_min_aum IS NULL OR aum_eur >= p_min_aum)
      AND (performance_3y IS NULL
           OR product_type IN ('action', 'crypto')
           OR performance_3y <= 150)
      AND CASE p_sort_by
            WHEN 'performance_3y' THEN performance_3y IS NOT NULL
            WHEN 'performance_1y' THEN performance_1y IS NOT NULL
            WHEN 'sharpe_3y' THEN sharpe_3y IS NOT NULL
            WHEN 'aum_eur' THEN aum_eur IS NOT NULL
            ELSE TRUE
          END
    ORDER BY
      CASE p_sort_by
        WHEN 'performance_3y' THEN investissement_funds.performance_3y
        WHEN 'performance_1y' THEN investissement_funds.performance_1y
        WHEN 'sharpe_3y' THEN sharpe_3y
        WHEN 'aum_eur' THEN aum_eur::numeric
        ELSE data_completeness::numeric
      END DESC NULLS LAST
    LIMIT LEAST(p_limit, 50)
  ) t;
$$;

CREATE OR REPLACE FUNCTION "public"."inv_annualize"("p_cumul" numeric, "p_years" numeric) RETURNS numeric
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public'
    AS $$
  SELECT CASE
    WHEN p_cumul IS NULL THEN NULL
    WHEN p_cumul <= -100 THEN NULL
    ELSE round((power(1 + p_cumul / 100.0, 1.0 / p_years) - 1) * 100, 2)
  END
$$;

CREATE OR REPLACE FUNCTION "public"."inv_annualize_pt"("p_cumul" numeric, "p_years" numeric, "p_pt" "text") RETURNS numeric
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'public'
    AS $$
  SELECT CASE
    WHEN p_pt IN ('scpi','livret') THEN p_cumul
    ELSE inv_annualize(p_cumul, p_years)
  END
$$;

CREATE OR REPLACE FUNCTION "public"."inv_completeness_v2"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  s int;
  txt_mngmt   boolean := coalesce(NEW.management_company,'') <> '';
  txt_cat     boolean := coalesce(NEW.category,'') <> '';
  txt_cur     boolean := coalesce(NEW.currency,'') <> '';
  txt_asset   boolean := coalesce(NEW.asset_class,'') <> '';
  txt_region  boolean := coalesce(NEW.region_exposure,'') <> '';
  has_frais   boolean := NEW.ter is not null or NEW.ongoing_charges is not null;
  has_risque  boolean := NEW.sri is not null or NEW.srri is not null;
  has_kid     boolean := NEW.kid_parsed_at is not null or NEW.kid_url is not null;
  has_track   boolean := NEW.inception_date is not null or NEW.track_record_years is not null;
begin
  s := case NEW.product_type

    when 'etf' then
        (case when has_frais then 18 else 0 end)
      + (case when has_risque then 18 else 0 end)
      + (case when NEW.performance_1y is not null then 12 else 0 end)
      + (case when NEW.performance_3y is not null then 10 else 0 end)
      + (case when NEW.aum_eur is not null then 12 else 0 end)
      + (case when has_kid then 14 else 0 end)
      + (case when NEW.volatility_1y is not null then 8 else 0 end)
      + (case when has_track then 4 else 0 end)
      + (case when txt_mngmt then 4 else 0 end)

    when 'opcvm' then
        (case when has_frais then 18 else 0 end)
      + (case when has_risque then 18 else 0 end)
      + (case when NEW.performance_1y is not null then 12 else 0 end)
      + (case when NEW.performance_3y is not null then 10 else 0 end)
      + (case when NEW.aum_eur is not null then 10 else 0 end)
      + (case when has_kid then 14 else 0 end)
      + (case when NEW.volatility_1y is not null then 8 else 0 end)
      + (case when has_track then 6 else 0 end)
      + (case when txt_mngmt then 4 else 0 end)

    when 'structuré' then
        (case when has_risque then 22 else 0 end)
      + (case when NEW.kid_parsed_at is not null then 22
              when NEW.kid_url is not null then 12 else 0 end)
      + (case when NEW.entry_fee_max is not null
                or NEW.exit_fee_max is not null then 16 else 0 end)
      + (case when has_frais then 8 else 0 end)
      + (case when NEW.holding_period_years is not null
                or NEW.inception_date is not null then 12 else 0 end)
      + (case when txt_mngmt then 10 else 0 end)
      + (case when txt_cur then 6 else 0 end)
      + (case when NEW.aum_eur is not null then 4 else 0 end)

    when 'action' then
        (case when txt_cur then 20 else 0 end)
      + (case when NEW.aum_eur is not null then 25 else 0 end)
      + (case when NEW.performance_1y is not null then 20 else 0 end)
      + (case when NEW.performance_3y is not null then 15 else 0 end)
      + (case when NEW.performance_5y is not null then 10 else 0 end)
      + (case when txt_asset then 5 else 0 end)
      + 5

    when 'scpi' then
        (case when NEW.performance_1y is not null then 25 else 0 end)
      + (case when NEW.performance_3y is not null then 10 else 0 end)
      + (case when NEW.aum_eur is not null then 15 else 0 end)
      + (case when has_frais then 10 else 0 end)
      + (case when has_risque then 10 else 0 end)
      + (case when txt_mngmt then 10 else 0 end)
      + (case when NEW.inception_date is not null then 10 else 0 end)
      + (case when txt_cat then 5 else 0 end)
      + (case when txt_region then 5 else 0 end)

    when 'crypto' then
        (case when NEW.aum_eur is not null then 25 else 0 end)
      + (case when NEW.performance_1y is not null then 20 else 0 end)
      + (case when NEW.performance_3y is not null then 15 else 0 end)
      + (case when NEW.volatility_1y is not null then 15 else 0 end)
      + (case when has_risque then 10 else 0 end)
      + (case when txt_cat then 10 else 0 end)
      + (case when txt_cur then 5 else 0 end)

    when 'fonds_euros' then
        (case when NEW.performance_1y is not null then 35 else 0 end)
      + (case when has_frais then 20 else 0 end)
      + (case when txt_mngmt then 15 else 0 end)
      + (case when has_risque then 10 else 0 end)
      + (case when NEW.aum_eur is not null then 10 else 0 end)
      + (case when NEW.performance_3y is not null then 10 else 0 end)
      + (case when NEW.performance_5y is not null then 10 else 0 end)

    when 'livret' then
        (case when NEW.performance_1y is not null then 50 else 0 end)
      + (case when txt_mngmt then 20 else 0 end)
      + (case when NEW.aum_eur is not null then 15 else 0 end)
      + (case when has_risque then 10 else 0 end)
      + (case when txt_cur then 5 else 0 end)

    when 'obligation' then
        (case when NEW.performance_1y is not null then 15 else 0 end)
      + (case when NEW.performance_3y is not null then 10 else 0 end)
      + (case when has_risque then 15 else 0 end)
      + (case when NEW.morningstar_rating is not null then 15 else 0 end)
      + (case when NEW.aum_eur is not null then 10 else 0 end)
      + (case when NEW.volatility_1y is not null then 10 else 0 end)
      + (case when has_track then 10 else 0 end)
      + (case when txt_mngmt then 10 else 0 end)
      + (case when txt_cur then 5 else 0 end)

    when 'opci' then
        (case when NEW.performance_1y is not null then 25 else 0 end)
      + (case when NEW.performance_3y is not null then 15 else 0 end)
      + (case when has_risque then 15 else 0 end)
      + (case when NEW.aum_eur is not null then 15 else 0 end)
      + (case when has_frais then 10 else 0 end)
      + (case when txt_mngmt then 10 else 0 end)
      + (case when NEW.inception_date is not null then 10 else 0 end)

    else null
  end;

  if s is null then
    if NEW.product_type in ('fcpi','fip','fcpr') then
      s :=  (case when NEW.aum_eur is not null then 15 else 0 end)
          + (case when txt_mngmt then 15 else 0 end)
          + (case when txt_cat then 10 else 0 end)
          + (case when NEW.inception_date is not null then 10 else 0 end)
          + (case when NEW.track_record_years is not null then 10 else 0 end)
          + (case when has_risque then 20 else 0 end)
          + (case when NEW.performance_1y is not null then 10 else 0 end)
          + (case when NEW.performance_3y is not null then 5 else 0 end)
          + (case when has_frais then 5 else 0 end);
    elsif NEW.product_type in ('fpci','fps','fct','fcpe') then
      s :=  (case when txt_mngmt then 25 else 0 end)
          + (case when NEW.inception_date is not null then 20 else 0 end)
          + (case when NEW.track_record_years is not null then 15 else 0 end)
          + (case when NEW.aum_eur is not null then 20 else 0 end)
          + (case when txt_cat then 10 else 0 end)
          + (case when txt_cur then 5 else 0 end)
          + (case when txt_asset then 5 else 0 end);
    else
      s :=  (case when has_frais then 21 else 0 end)
          + (case when has_risque then 21 else 0 end)
          + (case when NEW.performance_1y is not null then 14 else 0 end)
          + (case when NEW.performance_3y is not null then 14 else 0 end)
          + (case when NEW.aum_eur is not null then 14 else 0 end)
          + (case when NEW.kid_parsed_at is not null then 16 else 0 end);
    end if;
  end if;

  NEW.data_completeness := least(100, greatest(0, s));
  return NEW;
end
$$;

COMMENT ON FUNCTION "public"."inv_completeness_v2"() IS 'Complétude 0-100 par type de produit. Ne compte PLUS `sfdr_article` (retiré le 18/08/2026) : un barème qui paie la présence d''un champ paie aussi le fait de le remplir avec n''importe quoi, et c''est ce qui a produit 7 410 faux « article 9 ».';

CREATE OR REPLACE FUNCTION "public"."inv_est_levier"("p_name" "text") RETURNS boolean
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO 'pg_catalog'
    AS $$
  select coalesce(
    p_name ~* '(\yleveraged?\y|\ylevier\y|\yapalancado\y|\ybear\y|\yinverse\y|\yinverso\y|-?[2-5]x\y)'
    or (
      p_name ~* '\yshort\y'
      and p_name ~* '\y(daily|swap)\y'
      and p_name !~* '(long\s*[/-]?\s*short|short[- ](duration|term|dated|maturit|corporate|bond|credit|plus|inc\y)|ultra[- ]?short)'
    ),
    false);
$$;

COMMENT ON FUNCTION "public"."inv_est_levier"("p_name" "text") IS 'Vrai si le nom annonce un effet de levier ou un sens inverse. Jumeau SQL de LEVERAGE_RE / SHORT_RE dans app/src/lib/portfolioQuality.ts.';

CREATE OR REPLACE FUNCTION "public"."inv_fill_allocation_profile_from_composition"() RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    SET "statement_timeout" TO '300s'
    SET "lock_timeout" TO '60s'
    AS $$
DECLARE n integer;
BEGIN
  WITH buckets AS (
    SELECT h.isin,
      sum(h.weight) FILTER (WHERE h.asset_type IN
        ('Equity','Equities','EQUITY_ORDINARY','PREFERENCE_SHARES','DEPOSITORY_RECEIPT','Depository Receipts')) eq,
      sum(h.weight) FILTER (WHERE h.asset_type IN
        ('Fixed Income','Bond','CORPORATE','GOVERNMENT','Corporate Bond','Government Bond','TREASURY_BILL','FNMA')) bond,
      sum(h.weight) FILTER (WHERE h.asset_type IN
        ('Cash','Cash Collateral and Margins','Money Market')) cash
    FROM investissement_fund_holdings h
    GROUP BY h.isin
  ),
  derived AS (
    SELECT isin,
      coalesce(eq,0)/NULLIF(coalesce(eq,0)+coalesce(bond,0)+coalesce(cash,0),0) AS eq_share,
      (coalesce(eq,0)+coalesce(bond,0)+coalesce(cash,0)) AS base
    FROM buckets
  )
  UPDATE investissement_funds f
  SET allocation_profile = CASE
        WHEN d.eq_share <= 0.35 THEN 'prudent'
        WHEN d.eq_share <= 0.65 THEN 'equilibre'
        ELSE 'dynamique' END
  FROM derived d
  WHERE f.isin = d.isin
    AND d.base >= 0.30 AND d.eq_share IS NOT NULL
    AND f.asset_class_broad = 'diversifie'
    AND f.product_type IN ('opcvm','etf')
    AND f.allocation_profile IS NULL;   -- fill-only
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION "public"."inv_fund_correlation"("p_isins" "text"[], "p_years" integer DEFAULT 3, "p_min_points" integer DEFAULT 26) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  result jsonb;
BEGIN
  IF p_isins IS NULL OR cardinality(p_isins) < 2 THEN
    RETURN jsonb_build_object('error', 'need_at_least_2_isins');
  END IF;

  WITH
  req AS (
    SELECT u.isin, u.idx
    FROM unnest(p_isins) WITH ORDINALITY AS u(isin, idx)
  ),
  span AS (
    SELECT r.isin, r.idx,
           min(p.price_date) AS d0, max(p.price_date) AS d1
    FROM req r JOIN public.investissement_fund_prices p ON p.isin = r.isin
    GROUP BY r.isin, r.idx
  ),
  win AS (
    SELECT GREATEST(min(d0), (max(d1) - make_interval(years => p_years))::date) AS start_d,
           max(d1) AS end_d
    FROM span
  ),
  grid AS (
    SELECT g::date AS d
    FROM win, generate_series((SELECT start_d FROM win), (SELECT end_d FROM win),
                              interval '7 day') AS g
  ),
  locf AS (
    SELECT g.d, s.isin, s.idx, lp.nav, lp.src_date
    FROM grid g
    CROSS JOIN span s
    LEFT JOIN LATERAL (
      SELECT p.nav, p.price_date AS src_date
      FROM public.investissement_fund_prices p
      WHERE p.isin = s.isin AND p.price_date <= g.d
      ORDER BY p.price_date DESC LIMIT 1
    ) lp ON TRUE
    WHERE g.d <= s.d1
  ),
  rets AS (
    SELECT d, isin, idx,
      CASE
        WHEN lp.src_date > lag(lp.src_date) OVER w
        THEN lp.nav / NULLIF(lag(lp.nav) OVER w, 0) - 1
      END AS ret
    FROM locf lp
    WINDOW w AS (PARTITION BY isin ORDER BY d)
  ),
  coverage AS (
    SELECT isin, count(*) FILTER (WHERE ret IS NOT NULL) AS n_points
    FROM rets GROUP BY isin
  ),
  pairs AS (
    SELECT a.isin AS ia, b.isin AS ib,
           count(*) AS n,
           round(corr(a.ret, b.ret)::numeric, 4) AS c
    FROM rets a JOIN rets b ON a.d = b.d AND a.idx < b.idx
    WHERE a.ret IS NOT NULL AND b.ret IS NOT NULL
    GROUP BY a.isin, b.isin
  )
  SELECT jsonb_build_object(
    'window', jsonb_build_object(
      'start', (SELECT start_d FROM win),
      'end',   (SELECT end_d FROM win),
      'n_weeks', (SELECT count(*) FROM grid),
      'min_points', p_min_points
    ),
    'coverage', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('isin', isin, 'n_points', n_points) ORDER BY isin)
      FROM coverage
    ), '[]'::jsonb),
    'pairs', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'a', ia, 'b', ib, 'n', n,
        'c', CASE WHEN n >= p_min_points THEN c END
      ))
      FROM pairs
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$$;

COMMENT ON FUNCTION "public"."inv_fund_correlation"("p_isins" "text"[], "p_years" integer, "p_min_points" integer) IS 'Corrélations par paires entre fonds (rendements hebdo sur observations fraîches, recouvrement par paire, fenêtre p_years, seuil p_min_points) pour le moteur d''allocation. Jumeau TS : app/src/lib/correlation.ts.';

CREATE OR REPLACE FUNCTION "public"."inv_fund_factor_betas"("p_isins" "text"[], "p_years" integer DEFAULT 3, "p_min_points" integer DEFAULT 52, "p_max_gap" integer DEFAULT 10) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE result jsonb; v_bad_src int[];
BEGIN
  IF p_isins IS NULL OR cardinality(p_isins) = 0 THEN
    RETURN jsonb_build_object('error','no_isins');
  END IF;
  p_years := LEAST(GREATEST(COALESCE(p_years,3),1),10);
  p_min_points := GREATEST(COALESCE(p_min_points,52),26);
  p_max_gap := LEAST(GREATEST(COALESCE(p_max_gap,10),3),40);
  SELECT array_agg(id) INTO v_bad_src FROM public.investissement_fund_price_sources
   WHERE code = 'yahoo-finance';
  WITH
  fac AS (SELECT * FROM (VALUES ('msci_world'),('eur_govt'),('eur_hy')) AS t(code)),
  win AS (
    SELECT (min(d1) - make_interval(years => p_years))::date AS start_d, min(d1) AS end_d
    FROM (SELECT max(p.price_date) AS d1 FROM public.investissement_index_prices p
            JOIN fac ON fac.code = p.index_code GROUP BY p.index_code) x),
  req AS (SELECT DISTINCT unnest(p_isins) AS isin),
  guaranteed AS (
    SELECT r.isin FROM req r JOIN public.investissement_funds f ON f.isin = r.isin
    WHERE f.asset_class_broad = 'fonds_euros'),
  pairs AS (
    SELECT isin, d_prev, d, (d - d_prev) AS dt, nav, nav_prev FROM (
      SELECT p.isin, p.price_date AS d, p.nav,
             lag(p.price_date) OVER (PARTITION BY p.isin ORDER BY p.price_date) AS d_prev,
             lag(p.nav) OVER (PARTITION BY p.isin ORDER BY p.price_date) AS nav_prev
      FROM public.investissement_fund_prices p JOIN req r ON r.isin = p.isin
      WHERE p.price_date >= (SELECT start_d FROM win) AND p.price_date <= (SELECT end_d FROM win)
        AND p.isin NOT IN (SELECT isin FROM guaranteed)
        AND NOT (p.source_id = ANY(COALESCE(v_bad_src, '{}')))) s
    WHERE d_prev IS NOT NULL AND nav_prev > 0 AND nav > 0 AND (d - d_prev) BETWEEN 1 AND p_max_gap),
  cal AS (SELECT g::date AS d FROM generate_series(
            (SELECT start_d FROM win), (SELECT end_d FROM win), interval '1 day') AS g),
  ipx AS (
    SELECT c.d, f.code, p.value, count(p.value) OVER (PARTITION BY f.code ORDER BY c.d) AS grp
    FROM cal c CROSS JOIN fac f
    LEFT JOIN public.investissement_index_prices p ON p.index_code=f.code AND p.price_date=c.d),
  ifill AS (SELECT d, code, first_value(value) OVER (PARTITION BY code, grp ORDER BY d) AS v FROM ipx),
  ivp AS (SELECT d, max(v) FILTER (WHERE code='msci_world') AS w,
                    max(v) FILTER (WHERE code='eur_govt') AS g,
                    max(v) FILTER (WHERE code='eur_hy') AS h FROM ifill GROUP BY d),
  obs AS (
    SELECT p.isin, (p.nav/p.nav_prev - 1)/sqrt(p.dt/365.25) AS y,
      (a.w/b.w - 1)/sqrt(p.dt/365.25) AS x1, (a.g/b.g - 1)/sqrt(p.dt/365.25) AS x2,
      (a.h/b.h - 1)/sqrt(p.dt/365.25) AS x3
    FROM pairs p JOIN ivp a ON a.d = p.d JOIN ivp b ON b.d = p.d_prev
    WHERE b.w > 0 AND b.g > 0 AND b.h > 0),
  sums AS (
    SELECT isin, count(*) AS n,
      sum(x1*x1)-sum(x1)*sum(x1)/count(*) AS s11, sum(x1*x2)-sum(x1)*sum(x2)/count(*) AS s12,
      sum(x1*x3)-sum(x1)*sum(x3)/count(*) AS s13, sum(x2*x2)-sum(x2)*sum(x2)/count(*) AS s22,
      sum(x2*x3)-sum(x2)*sum(x3)/count(*) AS s23, sum(x3*x3)-sum(x3)*sum(x3)/count(*) AS s33,
      sum(x1*y)-sum(x1)*sum(y)/count(*) AS s1y, sum(x2*y)-sum(x2)*sum(y)/count(*) AS s2y,
      sum(x3*y)-sum(x3)*sum(y)/count(*) AS s3y, sum(y*y)-sum(y)*sum(y)/count(*) AS syy,
      stddev_samp(y) AS vol
    FROM obs GROUP BY isin HAVING count(*) >= p_min_points),
  det AS (SELECT *, s11*(s22*s33-s23*s23)-s12*(s12*s33-s23*s13)+s13*(s12*s23-s22*s13) AS dd FROM sums),
  solved AS (
    SELECT isin, n, vol, syy,
      (s1y*(s22*s33-s23*s23)-s12*(s2y*s33-s23*s3y)+s13*(s2y*s23-s22*s3y))/dd AS b1,
      (s11*(s2y*s33-s23*s3y)-s1y*(s12*s33-s23*s13)+s13*(s12*s3y-s2y*s13))/dd AS b2,
      (s11*(s22*s3y-s2y*s23)-s12*(s12*s3y-s2y*s13)+s1y*(s12*s23-s22*s13))/dd AS b3,
      s1y, s2y, s3y FROM det WHERE dd <> 0 AND syy > 0),
  betas AS (SELECT isin, n, vol, b1, b2, b3,
      LEAST(1, GREATEST(0, (b1*s1y + b2*s2y + b3*s3y)/syy)) AS r2 FROM solved)
  SELECT jsonb_build_object(
    'meta', jsonb_build_object('start',(SELECT start_d FROM win),'end',(SELECT end_d FROM win),
      'years',p_years,'min_points',p_min_points,'max_gap',p_max_gap,
      'requested',(SELECT count(*) FROM req),
      'used',(SELECT count(*) FROM betas)+(SELECT count(*) FROM guaranteed)),
    'funds', (SELECT coalesce(jsonb_agg(x ORDER BY x->>'isin'),'[]'::jsonb) FROM (
        SELECT jsonb_build_object('isin',isin,'beta_eq',round(b1::numeric,4),
          'beta_govt',round(b2::numeric,4),'beta_hy',round(b3::numeric,4),
          'r2',round(r2::numeric,3),'volatility',round(vol::numeric,4),
          'residual_vol',round((vol*sqrt(GREATEST(0,1-r2)))::numeric,4),
          'n_points',n,'basis','estime') AS x FROM betas
        UNION ALL
        SELECT jsonb_build_object('isin',isin,'beta_eq',0,'beta_govt',0,'beta_hy',0,
          'r2',null,'volatility',0,'residual_vol',0,'n_points',null,'basis','garanti')
        FROM guaranteed) t),
    'excluded', (SELECT coalesce(jsonb_agg(isin ORDER BY isin),'[]'::jsonb) FROM req
                  WHERE isin NOT IN (SELECT isin FROM betas)
                    AND isin NOT IN (SELECT isin FROM guaranteed))
  ) INTO result;
  RETURN result;
END; $$;

COMMENT ON FUNCTION "public"."inv_fund_factor_betas"("p_isins" "text"[], "p_years" integer, "p_min_points" integer, "p_max_gap" integer) IS 'Sensibilité factorielle par fonds : bêtas actions monde / souverain euro / haut rendement euro, par régression multiple (Cramer) des rendements mesurés sur les bornes propres de chaque fonds, pas de grille imposée, sinon les fonds à VL non quotidienne sortent faux. Rend aussi r2, volatilité et residual_vol (garde anti-série-cassée). Socle du stress test : impact = somme des bêta x choc.';

CREATE OR REPLACE FUNCTION "public"."inv_funds_search"("q" "text") RETURNS TABLE("isin" "text", "name" "text", "product_type" "text", "asset_class_broad" "text", "asset_class" "text", "category_normalized" "text", "region_normalized" "text", "sector" "text", "management_style" "text", "gestionnaire" "text", "aum_eur" bigint, "currency" character, "inception_date" "date", "track_record_years" real, "ter" numeric, "ongoing_charges" numeric, "entry_fee_max" numeric, "exit_fee_max" numeric, "performance_fee" numeric, "retrocession_cgp" numeric, "holding_period_years" smallint, "performance_1y" numeric, "performance_3y" numeric, "performance_5y" numeric, "average_performance" numeric, "volatility_1y" numeric, "volatility_3y" numeric, "sharpe_1y" numeric, "sharpe_3y" numeric, "max_drawdown_1y" numeric, "max_drawdown_3y" numeric, "risk_score" smallint, "sfdr_article" smallint, "labels" "jsonb", "pea_eligible" boolean, "pea_pme_eligible" boolean, "per_eligible" boolean, "av_fr_eligible" boolean, "av_lux_eligible" boolean, "cto_eligible" boolean, "ucits_compliant" boolean, "is_institutional" boolean, "accessible_retail" boolean, "hedged" boolean, "morningstar_rating" smallint, "share_class_group_id" "text", "kid_url" "text", "kid_parsed_at" timestamp with time zone, "data_completeness" smallint, "data_source" "text", "field_sources" "jsonb", "updated_at" timestamp with time zone, "insurers" "text"[], "contracts" "text"[], "is_primary_share_class" boolean, "tickers" "text"[], "tickers_search" "text", "allocation_profile" "text", "benchmark_index" "text", "benchmark_variant" "text", "benchmark_is_category" boolean, "alpha_1y" numeric, "alpha_3y" numeric, "alpha_5y" numeric, "maturity_year" smallint, "is_target_maturity" boolean, "esg_exclusions" "jsonb", "sustainable_investment_pct" numeric, "taxonomy_alignment_pct" numeric, "pai_considered" boolean, "tax_scheme" "text", "tax_reduction_rate" numeric, "tax_lock_up_years" smallint, "vintage_year" smallint, "relevance" real)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_catalog'
    AS $$
  with t as (
    select array_agg('%' || unaccent(tok) || '%') as pats, count(*) as n,
           unaccent(lower(trim(q))) as ql
    from unnest(regexp_split_to_array(lower(trim(q)), '\s+')) tok
    where tok <> ''
  )
  select c.isin,
         c.name,
         c.product_type,
         c.asset_class_broad,
         c.asset_class,
         c.category_normalized,
         c.region_normalized,
         c.sector,
         c.management_style,
         c.gestionnaire,
         c.aum_eur,
         c.currency,
         c.inception_date,
         c.track_record_years,
         c.ter,
         c.ongoing_charges,
         c.entry_fee_max,
         c.exit_fee_max,
         c.performance_fee,
         c.retrocession_cgp,
         c.holding_period_years,
         c.performance_1y,
         c.performance_3y,
         c.performance_5y,
         c.average_performance,
         c.volatility_1y,
         c.volatility_3y,
         c.sharpe_1y,
         c.sharpe_3y,
         c.max_drawdown_1y,
         c.max_drawdown_3y,
         c.risk_score,
         c.sfdr_article,
         c.labels,
         c.pea_eligible,
         c.pea_pme_eligible,
         c.per_eligible,
         c.av_fr_eligible,
         c.av_lux_eligible,
         c.cto_eligible,
         c.ucits_compliant,
         c.is_institutional,
         c.accessible_retail,
         c.hedged,
         c.morningstar_rating,
         c.share_class_group_id,
         c.kid_url,
         c.kid_parsed_at,
         c.data_completeness,
         c.data_source,
         c.field_sources,
         c.updated_at,
         c.insurers,
         c.contracts,
         c.is_primary_share_class,
         c.tickers,
         c.tickers_search,
         c.allocation_profile,
         c.benchmark_index,
         c.benchmark_variant,
         c.benchmark_is_category,
         c.alpha_1y,
         c.alpha_3y,
         c.alpha_5y,
         c.maturity_year,
         c.is_target_maturity,
         c.esg_exclusions,
         c.sustainable_investment_pct,
         c.taxonomy_alignment_pct,
         c.pai_considered,
         c.tax_scheme,
         c.tax_reduction_rate,
         c.tax_lock_up_years,
         c.vintage_year,
    (case
       when unaccent(lower(c.name)) = t.ql then 1.0
       when t.n = 1 and c.tickers_search is not null
            and unaccent(lower(c.tickers_search)) ~ ('\y' || t.ql || '\y') then 0.97
       when unaccent(lower(c.name)) like (t.ql || '%') then 0.90
       when unaccent(lower(c.name)) like all (t.pats) then 0.70
       else 0.20
     end)::real as relevance
  from investissement_funds_cgp_ref c, t
  where (c.is_primary_share_class = true or c.product_type in ('fcpr','fcpi','fip','fpci'))
    and (c.data_completeness >= 50 or c.product_type in ('fcpr','fcpi','fip','fpci'))
    and unaccent(lower(
      coalesce(c.name,'') || ' ' || coalesce(c.isin,'') || ' ' ||
      coalesce(c.tickers_search,'') || ' ' || coalesce(c.gestionnaire,'') || ' ' ||
      coalesce(c.category_normalized,'') || ' ' || coalesce(c.region_normalized,'') || ' ' ||
      coalesce(c.asset_class,'') || ' ' || coalesce(c.sector,'')
    )) like all (t.pats);
$$;

CREATE OR REPLACE FUNCTION "public"."inv_garde_encours_implausible"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
begin
  if NEW.aum_eur is not null and NEW.aum_eur < 100000 then
    NEW.aum_eur := null;
  end if;
  return NEW;
end
$$;

COMMENT ON FUNCTION "public"."inv_garde_encours_implausible"() IS 'Vide `aum_eur` sous 100 000 €. En dessous de ce seuil il ne s''agit jamais de l''encours d''un fonds commercialisé mais d''une unité mal lue (l''API GECO publie le même champ en K€, M€ ou Md€ selon la part) ou d''une part d''amorçage. Même plancher que MIN_PLAUSIBLE_AUM dans geco-aum-enricher.py.';

CREATE OR REPLACE FUNCTION "public"."inv_garde_frais_implausibles"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
begin
  if NEW.ter is not null and NEW.ter > 0 and NEW.ter < 0.0003 then
    NEW.ter := null;
  end if;
  if NEW.ongoing_charges is not null and NEW.ongoing_charges > 0 and NEW.ongoing_charges < 0.0003 then
    NEW.ongoing_charges := null;
  end if;
  return NEW;
end
$$;

COMMENT ON FUNCTION "public"."inv_garde_frais_implausibles"() IS 'Vide les frais courants écrits dans la bande ]0 ; 0,03 %[, qui ne correspond à aucun tarif pratiqué : c''est la signature d''une autre ligne du tableau des coûts PRIIPs (transactions, accessoires) lue à la place des frais de gestion. Zéro reste permis (structurés, obligations, livrets).';

CREATE OR REPLACE FUNCTION "public"."inv_garde_product_type"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'pg_catalog', 'public'
    AS $$
declare
  figi text;
begin
  if NEW.product_type is distinct from 'opcvm'
     or OLD.product_type is not distinct from NEW.product_type then
    return NEW;
  end if;

  select security_type2 into figi
  from investissement_figi_security_type
  where isin = NEW.isin;

  if figi in ('Corp', 'Common Stock', 'REIT', 'Depositary Receipt', 'Preferred Stock') then
    -- On conserve le type existant, sans faire échouer l'écriture : le scraper
    -- met à jour légitimement d'autres colonnes dans le même upsert.
    NEW.product_type := OLD.product_type;
  end if;
  return NEW;
end
$$;

COMMENT ON FUNCTION "public"."inv_garde_product_type"() IS 'Empêche un catalogue AV de re-typer en opcvm un support qu''OpenFIGI classe action/REIT/titre de dette. Conserve silencieusement l''ancien type plutôt que de rejeter l''écriture, qui porte aussi des colonnes légitimes.';

CREATE OR REPLACE FUNCTION "public"."inv_isins_with_recent_prices"("p_since" "date", "p_after" "text" DEFAULT ''::"text", "p_lim" integer DEFAULT 1000) RETURNS TABLE("isin" "text")
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public'
    AS $$
  SELECT DISTINCT pr.isin
  FROM public.investissement_fund_prices pr
  WHERE pr.price_date >= p_since
    AND pr.isin > p_after
  ORDER BY pr.isin
  LIMIT p_lim;
$$;

CREATE OR REPLACE FUNCTION "public"."inv_nlp_cache_get"("p_key" "text", "p_max_age_days" integer) RETURNS "jsonb"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  UPDATE public.investissement_nlp_cache
     SET hits = hits + 1, last_hit_at = now()
   WHERE query_key = p_key
     AND created_at > now() - make_interval(days => p_max_age_days)
  RETURNING filters;
$$;

CREATE OR REPLACE FUNCTION "public"."inv_portfolio_analyze"("p_isins" "text"[], "p_weights" numeric[] DEFAULT NULL::numeric[], "p_years" integer DEFAULT 5, "p_rf" numeric DEFAULT 2.0, "p_benchmark" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  result jsonb;
BEGIN
  IF p_isins IS NULL OR cardinality(p_isins) = 0 THEN
    RETURN jsonb_build_object('error', 'no_isins');
  END IF;
  IF p_weights IS NULL OR cardinality(p_weights) <> cardinality(p_isins) THEN
    p_weights := (SELECT array_agg(1.0) FROM unnest(p_isins));
  END IF;

  WITH
  req AS (
    SELECT u.isin, COALESCE(u.w, 1.0) AS raw_w, u.idx
    FROM unnest(p_isins, p_weights) WITH ORDINALITY AS u(isin, w, idx)
  ),
  cov0 AS (
    SELECT r.isin, r.raw_w, r.idx,
           min(p.price_date) AS d0, max(p.price_date) AS d1, count(*) AS npts
    FROM req r JOIN public.investissement_fund_prices p ON p.isin = r.isin
    GROUP BY r.isin, r.raw_w, r.idx
  ),
  cov AS (
    SELECT isin, idx, d0, d1, npts, raw_w / NULLIF(sum(raw_w) OVER (), 0) AS w FROM cov0
  ),
  win AS (
    SELECT GREATEST(max(d0), (min(d1) - make_interval(years => p_years))::date) AS start_d,
           min(d1) AS end_d, count(*) AS n_funds FROM cov
  ),
  grid AS (
    SELECT g::date AS d FROM win, generate_series((SELECT start_d FROM win), (SELECT end_d FROM win), interval '7 day') AS g
  ),
  locf AS (
    SELECT g.d, c.isin, c.w, c.idx,
      (SELECT p.nav FROM public.investissement_fund_prices p WHERE p.isin = c.isin AND p.price_date <= g.d ORDER BY p.price_date DESC LIMIT 1) AS nav
    FROM grid g CROSS JOIN cov c
  ),
  rets AS (
    SELECT d, isin, w, idx, nav, nav / NULLIF(lag(nav) OVER (PARTITION BY isin ORDER BY d), 0) - 1 AS ret FROM locf
  ),
  blended AS (
    SELECT d, sum(w * ret) AS br FROM rets WHERE ret IS NOT NULL GROUP BY d HAVING count(*) = (SELECT n_funds FROM win)
  ),
  leveled AS (
    SELECT d, 100 * exp(sum(ln(1 + br)) OVER (ORDER BY d)) AS lvl FROM blended
  ),
  curve AS (
    SELECT (SELECT start_d FROM win) AS d, 100::numeric AS lvl UNION ALL SELECT d, lvl FROM leveled
  ),
  dd AS (
    SELECT d, lvl, lvl / max(lvl) OVER (ORDER BY d) - 1 AS drawdown FROM curve
  ),
  pstats AS (
    SELECT count(*) AS nweeks, stddev_samp(br) AS wsd, (SELECT lvl FROM leveled ORDER BY d DESC LIMIT 1) AS final_lvl FROM blended
  ),
  fstats AS (
    SELECT fr.isin, c.w, stddev_samp(fr.ret) * sqrt(52) AS vol, exp(sum(ln(1 + fr.ret))) - 1 AS total_ret
    FROM rets fr JOIN cov c ON c.isin = fr.isin WHERE fr.ret IS NOT NULL GROUP BY fr.isin, c.w
  ),
  pairs AS (
    SELECT a.isin AS ia, b.isin AS ib, corr(a.ret, b.ret) AS c
    FROM rets a JOIN rets b ON a.d = b.d AND a.idx < b.idx WHERE a.ret IS NOT NULL AND b.ret IS NOT NULL GROUP BY a.isin, b.isin
  ),
  bgrid AS (
    SELECT g.d, (SELECT ip.value FROM public.investissement_index_prices ip WHERE ip.index_code = p_benchmark AND ip.price_date <= g.d ORDER BY ip.price_date DESC LIMIT 1) AS val
    FROM grid g WHERE p_benchmark IS NOT NULL
  ),
  brets AS (SELECT d, val / NULLIF(lag(val) OVER (ORDER BY d), 0) - 1 AS ret FROM bgrid),
  bleveled AS (SELECT d, 100 * exp(sum(ln(1 + ret)) OVER (ORDER BY d)) AS lvl FROM brets WHERE ret IS NOT NULL),
  bcurve AS (SELECT (SELECT start_d FROM win) AS d, 100::numeric AS lvl UNION ALL SELECT d, lvl FROM bleveled),
  bdd AS (SELECT lvl / max(lvl) OVER (ORDER BY d) - 1 AS drawdown FROM bcurve),
  bstats AS (SELECT count(*) AS nweeks, stddev_samp(ret) AS wsd, (SELECT lvl FROM bleveled ORDER BY d DESC LIMIT 1) AS final_lvl FROM brets WHERE ret IS NOT NULL)
  SELECT jsonb_build_object(
    'meta', jsonb_build_object(
      'requested', cardinality(p_isins), 'used', (SELECT n_funds FROM win),
      'excluded', (SELECT coalesce(jsonb_agg(isin), '[]'::jsonb) FROM req WHERE isin NOT IN (SELECT isin FROM cov0)),
      'start', (SELECT start_d FROM win), 'end', (SELECT end_d FROM win),
      'n_weeks', (SELECT nweeks FROM pstats), 'rf_pct', p_rf),
    'ratios', (SELECT jsonb_build_object(
        'total_return', round((final_lvl/100 - 1)::numeric, 4),
        'annual_return', round((power(final_lvl/100, 52.0 / NULLIF(nweeks,0)) - 1)::numeric, 4),
        'volatility', round((wsd * sqrt(52))::numeric, 4),
        'sharpe', round(((power(final_lvl/100, 52.0 / NULLIF(nweeks,0)) - 1 - p_rf/100) / NULLIF(wsd * sqrt(52), 0))::numeric, 3),
        'max_drawdown', round((SELECT min(drawdown) FROM dd)::numeric, 4)) FROM pstats),
    'curve', (SELECT coalesce(jsonb_agg(jsonb_build_object('d', d, 'v', round(lvl::numeric, 4)) ORDER BY d), '[]'::jsonb) FROM curve),
    'funds', (SELECT coalesce(jsonb_agg(jsonb_build_object('isin', isin, 'weight', round(w::numeric, 4), 'volatility', round(vol::numeric, 4), 'total_return', round(total_ret::numeric, 4)) ORDER BY w DESC), '[]'::jsonb) FROM fstats),
    'correlation', (SELECT coalesce(jsonb_agg(jsonb_build_object('a', ia, 'b', ib, 'c', round(c::numeric, 3))), '[]'::jsonb) FROM pairs),
    'benchmark', CASE WHEN p_benchmark IS NULL THEN NULL ELSE (
        SELECT jsonb_build_object(
          'code', p_benchmark,
          'label', (SELECT label FROM public.investissement_index_catalog WHERE index_code = p_benchmark),
          'total_return', round((final_lvl/100 - 1)::numeric, 4),
          'annual_return', round((power(final_lvl/100, 52.0 / NULLIF(nweeks,0)) - 1)::numeric, 4),
          'volatility', round((wsd * sqrt(52))::numeric, 4),
          'sharpe', round(((power(final_lvl/100, 52.0 / NULLIF(nweeks,0)) - 1 - p_rf/100) / NULLIF(wsd * sqrt(52), 0))::numeric, 3),
          'max_drawdown', round((SELECT min(drawdown) FROM bdd)::numeric, 4),
          'curve', (SELECT coalesce(jsonb_agg(jsonb_build_object('d', d, 'v', round(lvl::numeric, 4)) ORDER BY d), '[]'::jsonb) FROM bcurve)
        ) FROM bstats) END)
  INTO result;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."inv_prices_stale"("p_last" "date", "p_n" integer, "p_type" "text") RETURNS boolean
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
  SELECT CASE
    WHEN p_type IS DISTINCT FROM 'opcvm'
     AND p_type IS DISTINCT FROM 'etf'
     AND p_type IS DISTINCT FROM 'crypto'        THEN false
    WHEN p_last IS NULL                          THEN true
    WHEN p_last < current_date - 45              THEN true
    WHEN p_n IS NOT NULL AND p_n < 8             THEN true
    ELSE false
  END;
$$;

COMMENT ON FUNCTION "public"."inv_prices_stale"("p_last" "date", "p_n" integer, "p_type" "text") IS 'true => masquer les metriques derivees du prix (serie absente/perimee >45j/minuscule <8 pts). Perimetre : opcvm/etf/crypto. Source unique des seuils (miroir TS : lib/format.ts shouldGateDerivedMetrics).';

CREATE OR REPLACE FUNCTION "public"."inv_prune_stale_av_eligibility"("p_apply" boolean DEFAULT false, "p_recent_days" integer DEFAULT 2, "p_stale_days" integer DEFAULT 100, "p_min_fresh_frac" numeric DEFAULT 0.5) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
DECLARE
  v_deleted int := 0; v_row int := 0;
  v_contracts_pruned int := 0; v_contracts_skipped int := 0;
  v_skipped jsonb := '[]'::jsonb; r record;
BEGIN
  FOR r IN
    WITH m AS (
      SELECT company_name, contract_name, max(scraped_at) AS max_s, count(*) AS total
      FROM investissement_av_lux_eligibility GROUP BY 1,2
    ),
    f AS (
      SELECT e.company_name, e.contract_name,
             count(*) FILTER (WHERE e.scraped_at >= now() - make_interval(days => p_stale_days)) AS fresh,
             count(*) FILTER (WHERE e.scraped_at <  now() - make_interval(days => p_stale_days)) AS stale
      FROM investissement_av_lux_eligibility e JOIN m USING (company_name, contract_name)
      GROUP BY 1,2
    )
    SELECT m.company_name, m.contract_name, m.total, f.fresh, f.stale
    FROM m JOIN f USING (company_name, contract_name)
    WHERE m.max_s >= now() - make_interval(days => p_recent_days)
      AND f.stale > 0
  LOOP
    IF r.fresh < p_min_fresh_frac * r.total THEN
      v_contracts_skipped := v_contracts_skipped + 1;
      v_skipped := v_skipped || jsonb_build_object('company', r.company_name, 'contract', r.contract_name,
        'fresh', r.fresh, 'stale', r.stale, 'total', r.total);
      CONTINUE;
    END IF;
    IF p_apply THEN
      DELETE FROM investissement_av_lux_eligibility e
      WHERE e.company_name = r.company_name AND e.contract_name = r.contract_name
        AND e.scraped_at < now() - make_interval(days => p_stale_days);
      GET DIAGNOSTICS v_row = ROW_COUNT;
      v_deleted := v_deleted + v_row;
    ELSE
      v_deleted := v_deleted + r.stale;
    END IF;
    v_contracts_pruned := v_contracts_pruned + 1;
  END LOOP;

  RETURN jsonb_build_object('applied', p_apply, 'stale_days', p_stale_days,
    'links_pruned', v_deleted, 'contracts_pruned', v_contracts_pruned,
    'contracts_skipped_partial', v_contracts_skipped, 'skipped_detail', v_skipped);
END;
$$;

CREATE OR REPLACE FUNCTION "public"."inv_rebuild_composite_indices"() RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
DECLARE
  v_written integer := 0;
  v_n       integer;
  v_code    text;
BEGIN
  FOR v_code IN SELECT DISTINCT composite_code FROM public.investissement_index_composites LOOP
    DELETE FROM public.investissement_index_prices WHERE index_code = v_code;

    WITH comps AS (
      SELECT component_code, weight
      FROM public.investissement_index_composites WHERE composite_code = v_code
    ),
    vals AS (
      SELECT p.price_date, p.index_code, p.value, c.weight
      FROM public.investissement_index_prices p
      JOIN comps c ON c.component_code = p.index_code
      WHERE p.value IS NOT NULL
    ),
    common_dates AS (
      SELECT price_date FROM vals
      GROUP BY price_date
      HAVING count(*) = (SELECT count(*) FROM comps)
    ),
    filtered AS (
      SELECT v.* FROM vals v JOIN common_dates d ON d.price_date = v.price_date
    ),
    rets AS (
      SELECT price_date, weight,
        value / NULLIF(lag(value) OVER (PARTITION BY index_code ORDER BY price_date), 0) - 1 AS r
      FROM filtered
    ),
    blended AS (
      SELECT price_date, sum(weight * COALESCE(r, 0)) AS br
      FROM rets GROUP BY price_date
    ),
    leveled AS (
      SELECT price_date,
        100 * exp(sum(ln(1 + br)) OVER (ORDER BY price_date)) AS lvl
      FROM blended
    )
    INSERT INTO public.investissement_index_prices (index_code, price_date, value, source)
    SELECT v_code, price_date, lvl, 'composite' FROM leveled;

    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_written := v_written + v_n;
  END LOOP;
  RETURN v_written;
END;
$$;

COMMENT ON FUNCTION "public"."inv_rebuild_composite_indices"() IS 'Reconstruit les séries des indices composites (mélange quotidien rééquilibré des composantes). Appeler après chaque refresh des composantes. Retourne le nb de points écrits.';

CREATE OR REPLACE FUNCTION "public"."inv_refresh_contract_metrics_mv"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    SET "statement_timeout" TO '300000'
    AS $$
begin
  refresh materialized view concurrently investissement_contract_metrics_mv;
end;
$$;

COMMENT ON FUNCTION "public"."inv_refresh_contract_metrics_mv"() IS 'Rafraîchit les métriques par contrat sans verrou (CONCURRENTLY). Appelée quotidiennement pour que la fiche compagnie ne retarde pas sur la fiche contrat entre deux pipelines hebdomadaires.';

CREATE OR REPLACE FUNCTION "public"."inv_refresh_fund_insurers_mv"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    SET "statement_timeout" TO '600000'
    AS $$
BEGIN
  REFRESH MATERIALIZED VIEW investissement_fund_insurers_mv;
  REFRESH MATERIALIZED VIEW investissement_contract_groups_mv;
  REFRESH MATERIALIZED VIEW investissement_insurers_list_mv;
  REFRESH MATERIALIZED VIEW investissement_contract_metrics_mv;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."inv_refresh_per_refute"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  n integer;
begin
  with per_contracts as (
    select distinct contract from investissement_av_contract_terms where envelope_type = 'per'
  ),
  ref as (
    select e.isin,
           count(distinct e.contract_name) as n_contrats,
           count(*) filter (where e.contract_name in (select contract from per_contracts)) as n_per
    from investissement_av_lux_eligibility e
    group by e.isin
  ),
  cible as (
    select f.isin,
           (r.isin is not null and r.n_contrats > 0 and r.n_per = 0) as refute
    from investissement_funds f
    left join ref r on r.isin = f.isin
  )
  update investissement_funds f
     set per_refute_par_referencement = c.refute
    from cible c
   where c.isin = f.isin
     and f.per_refute_par_referencement is distinct from c.refute;
  get diagnostics n = row_count;
  return n;
end
$$;

COMMENT ON FUNCTION "public"."inv_refresh_per_refute"() IS 'Recalcule per_refute_par_referencement depuis le référencement. À appeler après toute récolte de catalogue AV/PER. Rend le nombre de lignes modifiées.';

CREATE OR REPLACE FUNCTION "public"."inv_refresh_primary_share_class"() RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    SET "statement_timeout" TO '300s'
    SET "lock_timeout" TO '60s'
    AS $$
DECLARE n integer;
BEGIN
  WITH ranked AS (
    SELECT isin,
           CASE
             WHEN share_class_group_id IS NULL THEN 1  -- fonds seul = son propre représentant
             ELSE row_number() OVER (
               PARTITION BY share_class_group_id
               ORDER BY (data_completeness >= 50 AND product_type NOT IN ('action','crypto','fps','structuré')) DESC,
                        aum_eur DESC NULLS LAST, isin
             )
           END AS rn
    FROM investissement_funds
  )
  UPDATE investissement_funds f
  SET is_primary_share_class = (r.rn = 1)
  FROM ranked r
  WHERE f.isin = r.isin
    AND f.is_primary_share_class <> (r.rn = 1);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."inv_refresh_tickers_search"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
BEGIN
  WITH grp AS (
    SELECT share_class_group_id,
           string_agg(array_to_string(tickers, ' '), ' ') AS ts
    FROM investissement_funds
    WHERE tickers IS NOT NULL AND share_class_group_id IS NOT NULL
    GROUP BY share_class_group_id
  ),
  computed AS (
    SELECT f.isin,
           NULLIF(COALESCE(g.ts, array_to_string(f.tickers, ' ')), '') AS ts
    FROM investissement_funds f
    LEFT JOIN grp g ON g.share_class_group_id = f.share_class_group_id
  )
  UPDATE investissement_funds f
  SET tickers_search = c.ts
  FROM computed c
  WHERE c.isin = f.isin
    AND f.tickers_search IS DISTINCT FROM c.ts;
END;
$$;

CREATE OR REPLACE FUNCTION "public"."inv_resolve_funds_by_name"("names" "text"[]) RETURNS TABLE("query" "text", "isin" "text", "name" "text", "score" real)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_catalog'
    AS $$
  SELECT q.query, m.isin, m.name, m.score
  FROM (
    SELECT DISTINCT n AS query
    FROM unnest(names) AS n
    WHERE length(btrim(coalesce(n, ''))) >= 3
  ) q
  CROSS JOIN LATERAL (
    SELECT c.isin, c.name,
           greatest(similarity(c.name, q.query), word_similarity(q.query, c.name)) AS score
    FROM investissement_funds_cgp_ref c
    WHERE c.is_primary_share_class = true
      AND c.product_type NOT IN ('action', 'crypto', 'fps')
      AND (c.name % q.query OR q.query <% c.name)
    ORDER BY greatest(similarity(c.name, q.query), word_similarity(q.query, c.name)) DESC,
             c.aum_eur DESC NULLS LAST
    LIMIT 1
  ) m
$$;

CREATE OR REPLACE FUNCTION "public"."inv_search_funds_fuzzy"("q" "text", "lim" integer DEFAULT 50) RETURNS TABLE("isin" "text", "score" real)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_catalog'
    AS $$
  select c.isin,
    greatest(similarity(unaccent(c.name), unaccent(q)), word_similarity(unaccent(q), unaccent(c.name))) as score
  from investissement_funds_cgp_ref c
  where (c.is_primary_share_class = true or c.product_type in ('fcpr','fcpi','fip','fpci'))
    and (c.data_completeness >= 50 or c.product_type in ('fcpr','fcpi','fip','fpci'))
    and c.product_type not in ('action', 'crypto', 'fps', 'structuré')
    and (unaccent(c.name) % unaccent(q) or unaccent(q) <% unaccent(c.name))
  order by round(greatest(similarity(unaccent(c.name), unaccent(q)), word_similarity(unaccent(q), unaccent(c.name)))::numeric, 2) desc,
           c.aum_eur desc nulls last,
           c.data_completeness desc
  limit greatest(1, least(lim, 200));
$$;

CREATE OR REPLACE FUNCTION "public"."inv_sfdr_hors_champ"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
begin
  if NEW.sfdr_article is not null
     and NEW.product_type in ('action', 'crypto', 'livret', 'obligation') then
    NEW.sfdr_article := null;
    NEW.field_sources := coalesce(NEW.field_sources, '{}'::jsonb) - 'sfdr_article';
  end if;
  return NEW;
end
$$;

COMMENT ON FUNCTION "public"."inv_sfdr_hors_champ"() IS 'Neutralise sfdr_article sur les types hors champ du règlement (UE) 2019/2088 (action, crypto, livret, obligation vive) au lieu de rejeter la ligne entière.';

CREATE OR REPLACE FUNCTION "public"."inv_stamp_field_observed_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO 'pg_catalog'
    AS $$
declare
  suivies constant text[] := array[
    'performance_1y', 'performance_3y', 'performance_5y', 'average_performance',
    'volatility_1y', 'volatility_3y',
    'sharpe_1y', 'sharpe_3y',
    'max_drawdown_1y', 'max_drawdown_3y',
    'ter', 'ongoing_charges',
    'aum_eur', 'sri', 'srri'
  ];
  nouveau jsonb := to_jsonb(NEW);
  ancien  jsonb;
  acc     jsonb;
  stamp   constant jsonb := to_jsonb(now());
  col     text;
  touche  boolean := false;
begin
  if TG_OP = 'INSERT' then
    acc := coalesce(NEW.field_observed_at, '{}'::jsonb);
    foreach col in array suivies loop
      if jsonb_typeof(nouveau -> col) <> 'null' then
        acc := jsonb_set(acc, array[col], stamp, true);
        touche := true;
      end if;
    end loop;
  else
    ancien := to_jsonb(OLD);
    acc := coalesce(NEW.field_observed_at, OLD.field_observed_at, '{}'::jsonb);
    foreach col in array suivies loop
      if (nouveau -> col) is distinct from (ancien -> col) then
        if jsonb_typeof(nouveau -> col) = 'null' then
          acc := acc - col;
        else
          acc := jsonb_set(acc, array[col], stamp, true);
        end if;
        touche := true;
      end if;
    end loop;
  end if;

  if touche then
    NEW.field_observed_at := acc;
  end if;
  return NEW;
end
$$;

COMMENT ON FUNCTION "public"."inv_stamp_field_observed_at"() IS 'Stampe field_observed_at pour chaque champ suivi dont la valeur change. Retire la clé quand la valeur est effacée. Couvre tous les chemins d''écriture (safe_fill_funds, update_funds_bulk, scrapers directs).';

CREATE OR REPLACE FUNCTION "public"."search_funds"("p_query" "text", "p_min_completeness" integer DEFAULT 60, "p_limit" integer DEFAULT 20) RETURNS TABLE("isin" "text", "name" "text", "product_type" "text", "gestionnaire" "text", "ter" numeric, "performance_3y" numeric, "risk_score" smallint, "sfdr_article" smallint, "data_completeness" smallint, "pea_eligible" boolean, "per_eligible" boolean, "av_lux_eligible" boolean, "category_normalized" "text", "region_normalized" "text", "aum_eur" bigint, "rank" real)
    LANGUAGE "sql" STABLE
    SET "search_path" TO 'public', 'pg_catalog'
    AS $$
  SELECT
    f.isin,
    f.name,
    f.product_type,
    f.management_company_normalized   AS gestionnaire,
    f.ter_pct                         AS ter,
    f.performance_3y,
    f.sri                             AS risk_score,
    f.sfdr_article,
    f.data_completeness,
    f.pea_eligible,
    f.per_eligible,
    f.av_lux_eligible,
    f.category_normalized,
    f.region_normalized,
    f.aum_eur,
    ts_rank(
      to_tsvector('simple',
        coalesce(f.name, '') || ' ' ||
        coalesce(f.management_company_normalized, '') || ' ' ||
        coalesce(f.isin, '')
      ),
      plainto_tsquery('simple', p_query)
    )::real AS rank
  FROM investissement_funds f
  WHERE
    f.data_completeness >= p_min_completeness
    AND to_tsvector('simple',
          coalesce(f.name, '') || ' ' ||
          coalesce(f.management_company_normalized, '') || ' ' ||
          coalesce(f.isin, '')
        ) @@ plainto_tsquery('simple', p_query)
  ORDER BY rank DESC, f.aum_eur DESC NULLS LAST
  LIMIT p_limit;
$$;

COMMENT ON FUNCTION "public"."search_funds"("p_query" "text", "p_min_completeness" integer, "p_limit" integer) IS 'Recherche full-text sur name + management_company_normalized + isin.
   Utilise idx_funds_search_combined (GIN simple). Résultats triés par pertinence puis AUM.
   Paramètres : p_query (texte libre), p_min_completeness (défaut 60), p_limit (défaut 20).';

CREATE OR REPLACE FUNCTION "public"."search_funds_v2"("p_query" "text", "p_limit" integer DEFAULT 20, "p_min_complete" integer DEFAULT 60) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'extensions', 'pg_catalog'
    AS $$
DECLARE
  v_query     text;
  v_threshold float := 0.2;
  v_result    jsonb;
BEGIN
  v_query := lower(trim(p_query));

  IF v_query = '' OR v_query IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT jsonb_agg(row_to_json(r))
  INTO   v_result
  FROM (
    SELECT
      f.isin,
      f.name,
      f.product_type,
      f.asset_class_broad,
      f.category_normalized,
      f.region_normalized,
      f.management_company_normalized  AS gestionnaire,
      f.ter_pct                        AS ter,
      f.sri                            AS risk_score,
      f.sfdr_article,
      f.performance_1y,
      f.performance_3y,
      f.morningstar_rating,
      f.aum_eur,
      f.pea_eligible,
      f.per_eligible,
      f.av_lux_eligible,
      f.data_completeness,
      CASE
        WHEN lower(f.name) LIKE '%' || v_query || '%'
          THEN 1.0
        WHEN lower(COALESCE(f.management_company_normalized, '')) LIKE '%' || v_query || '%'
          THEN 0.85
        ELSE greatest(
          word_similarity(v_query, lower(f.name)),
          word_similarity(v_query, lower(COALESCE(f.management_company_normalized, '')))
        )
      END AS relevance_score
    FROM investissement_funds f
    WHERE
      f.data_completeness >= p_min_complete
      AND (
        f.name ILIKE '%' || p_query || '%'
        OR f.management_company_normalized ILIKE '%' || p_query || '%'
        OR word_similarity(v_query, lower(f.name)) >= v_threshold
        OR word_similarity(v_query, lower(COALESCE(f.management_company_normalized, ''))) >= v_threshold
      )
    ORDER BY
      relevance_score DESC,
      f.data_completeness DESC,
      f.aum_eur DESC NULLS LAST
    LIMIT p_limit
  ) r;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;

COMMENT ON FUNCTION "public"."search_funds_v2"("p_query" "text", "p_limit" integer, "p_min_complete" integer) IS 'Recherche textuelle sur name + gestionnaire avec pg_trgm. Supporte correspondances partielles et accents. Retourne un tableau JSON avec relevance_score.';

CREATE TABLE IF NOT EXISTS "public"."investissement_av_contract_terms" (
    "key" "text" NOT NULL,
    "company" "text" NOT NULL,
    "contract" "text" NOT NULL,
    "frais_entree_pct" numeric(5,2),
    "frais_gestion_uc_pct" numeric(5,2),
    "frais_gestion_fonds_euros_pct" numeric(5,2),
    "frais_arbitrage_pct" numeric(5,2),
    "frais_arbitrage_note" "text",
    "fonds_euros_nom" "text",
    "fonds_euros_taux_pct" numeric(5,2),
    "fonds_euros_annee" integer,
    "fonds_euros_bonus" "text",
    "fonds_euros_contrainte_uc" "text",
    "garantie_fonds_euros" "text",
    "univers_classes" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "gestion_sous_mandat" boolean,
    "options_gestion" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "ticket_entree" "text",
    "versement_min" "text",
    "distributeur" "text",
    "service_extranet" "text",
    "source_url" "text",
    "as_of" "date",
    "confidence" "text" DEFAULT 'curated'::"text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "notes" "text",
    "envelope_type" "text",
    "retraite_scheme" "text",
    "sortie_modes" "text"[],
    "deblocage_anticipe_cases" "text"[],
    "versements_deductibles" boolean,
    "transferable" boolean,
    "fonds_euros_taux_portee" "text",
    CONSTRAINT "investissement_av_contract_terms_confidence_check" CHECK (("confidence" = ANY (ARRAY['scraped'::"text", 'curated'::"text", 'indicative'::"text"]))),
    CONSTRAINT "investissement_av_contract_terms_fonds_euros_taux_portee_check" CHECK (("fonds_euros_taux_portee" = ANY (ARRAY['contrat'::"text", 'gamme'::"text"])))
);

COMMENT ON COLUMN "public"."investissement_av_contract_terms"."envelope_type" IS 'Bucket enveloppe, miroir exact de contract_groups_mv.contract_type (regex sur le nom).';

COMMENT ON COLUMN "public"."investissement_av_contract_terms"."retraite_scheme" IS 'Sous-type retraite (envelope_type=per) : perin/pereco/pero (PACTE), madelin/perp/art82/art83 (ancien), ancien=indéterminé.';

COMMENT ON COLUMN "public"."investissement_av_contract_terms"."versements_deductibles" IS 'Déductibilité disponible des versements (art. 163 quatervicies CGI pour PER, régimes Madelin/83 pour l''ancien). Indicatif.';

COMMENT ON COLUMN "public"."investissement_av_contract_terms"."fonds_euros_taux_portee" IS '''contrat'' = taux relevé pour CE contrat. ''gamme'' = valeur d''assureur recopiée sur un lot de contrats (bloc `bulk` du workflow av-fonds-euros-refresh) : elle ne prouve rien sur ce contrat. NULL = portée non établie.';

CREATE TABLE IF NOT EXISTS "public"."investissement_av_fonds_euros_history" (
    "company" "text" NOT NULL,
    "fonds_euros_nom" "text" NOT NULL,
    "annee" integer NOT NULL,
    "taux_pct" numeric NOT NULL,
    "net_de_frais" boolean DEFAULT true,
    "bonus_note" "text",
    "source_url" "text",
    "as_of" "date",
    "confidence" "text" DEFAULT 'presse'::"text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "taux_min_pct" numeric,
    "taux_max_pct" numeric,
    "n_contrats" integer,
    CONSTRAINT "investissement_av_fonds_euros_history_confidence_check" CHECK (("confidence" = ANY (ARRAY['assureur'::"text", 'presse'::"text", 'estime'::"text"])))
);

COMMENT ON TABLE "public"."investissement_av_fonds_euros_history" IS 'Taux servis des fonds euros, par (assureur, fonds, année). 🛑 Cette clé N''EST PAS celle du taux : le taux servi dépend du CONTRAT (niveau de frais du fonds euros, gestion libre ou sous mandat). Quand taux_min_pct < taux_max_pct, taux_pct ne vaut que comme repère d''assureur.';

COMMENT ON COLUMN "public"."investissement_av_fonds_euros_history"."taux_min_pct" IS 'Taux le plus bas servi par ce fonds euros cette année-là, tous contrats de l''assureur confondus (source per-contrat). NULL = dispersion inconnue.';

COMMENT ON COLUMN "public"."investissement_av_fonds_euros_history"."taux_max_pct" IS 'Taux le plus haut servi. taux_min_pct < taux_max_pct ⇒ taux_pct est un REPÈRE D''ASSUREUR : aucun contrat ne peut se le voir attribuer sans preuve propre.';

COMMENT ON COLUMN "public"."investissement_av_fonds_euros_history"."n_contrats" IS 'Nombre de contrats sur lesquels la dispersion a été mesurée.';

CREATE TABLE IF NOT EXISTS "public"."investissement_av_fund_envelope_terms" (
    "isin" "text" NOT NULL,
    "key" "text" NOT NULL,
    "min_investment_eur" numeric,
    "source_url" "text",
    "as_of" "date",
    "confidence" "text" DEFAULT 'curated'::"text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "investissement_av_fund_envelope_terms_confidence_check" CHECK (("confidence" = ANY (ARRAY['scraped'::"text", 'curated'::"text", 'indicative'::"text"])))
);

COMMENT ON TABLE "public"."investissement_av_fund_envelope_terms" IS 'Minimum de souscription d''un SUPPORT dans un CONTRAT donné (fonds × enveloppe). Keyé (isin, « Compagnie::Contrat »). Distinct du minimum fund-level (min_subscription_eur) et du minimum d''ouverture du contrat (av_contract_terms.ticket_entree).';

CREATE TABLE IF NOT EXISTS "public"."investissement_av_insurer_profiles" (
    "company" "text" NOT NULL,
    "kind" "text" NOT NULL,
    "groupe" "text",
    "positionnement" "text",
    "fonds_euros" "text",
    "forces" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "limites" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "lux" "jsonb",
    "source" "text" DEFAULT 'docs/mapping-assureurs-contrats-cgp.md v1'::"text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "solvabilite_2_pct" numeric,
    "notation" "text",
    "notation_agence" "text",
    "notation_annee" integer,
    "ppb_pct" numeric,
    "encours_vie_mds" numeric,
    "sfcr_annee" integer,
    "sfcr_url" "text",
    "solidite_confidence" "text",
    "ppb_annee" integer,
    "ppb_source_url" "text",
    "encours_annee" integer,
    "encours_source_url" "text",
    "notation_source_url" "text",
    CONSTRAINT "investissement_av_insurer_profiles_kind_check" CHECK (("kind" = ANY (ARRAY['fr'::"text", 'lux'::"text"]))),
    CONSTRAINT "investissement_av_insurer_profiles_solidite_confidence_check" CHECK (("solidite_confidence" = ANY (ARRAY['sfcr'::"text", 'presse'::"text", 'estime'::"text"])))
);

COMMENT ON COLUMN "public"."investissement_av_insurer_profiles"."ppb_annee" IS 'Millésime de la PPB (la PPB par assureur en libre accès est publiée avec un an de décalage).';

COMMENT ON COLUMN "public"."investissement_av_insurer_profiles"."encours_annee" IS 'Millésime de l''encours vie (provisions techniques épargne/retraite).';

CREATE TABLE IF NOT EXISTS "public"."investissement_av_lux_companies" (
    "id" integer NOT NULL,
    "short_code" "text" NOT NULL,
    "name" "text" NOT NULL,
    "group_company" "text",
    "cssf_code" "text",
    "website" "text",
    "fund_universe_estimate" integer,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"()
);

CREATE SEQUENCE IF NOT EXISTS "public"."investissement_av_lux_companies_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE "public"."investissement_av_lux_companies_id_seq" OWNED BY "public"."investissement_av_lux_companies"."id";

CREATE TABLE IF NOT EXISTS "public"."investissement_av_lux_eligibility" (
    "id" bigint NOT NULL,
    "isin" "text" NOT NULL,
    "company_name" "text" NOT NULL,
    "contract_name" "text" NOT NULL,
    "source_url" "text",
    "universe_id" "text",
    "scraped_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE SEQUENCE IF NOT EXISTS "public"."investissement_av_lux_eligibility_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE "public"."investissement_av_lux_eligibility_id_seq" OWNED BY "public"."investissement_av_lux_eligibility"."id";

CREATE TABLE IF NOT EXISTS "public"."investissement_benchmark_rules" (
    "id" bigint NOT NULL,
    "priority" smallint NOT NULL,
    "match_asset_class" "text",
    "match_region" "text",
    "match_style" "text",
    "index_code" "text" NOT NULL,
    "is_category_proxy" boolean DEFAULT true NOT NULL,
    "active" boolean DEFAULT true NOT NULL
);

CREATE SEQUENCE IF NOT EXISTS "public"."investissement_benchmark_rules_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE "public"."investissement_benchmark_rules_id_seq" OWNED BY "public"."investissement_benchmark_rules"."id";

CREATE TABLE IF NOT EXISTS "public"."investissement_fund_price_coverage" (
    "isin" "text" NOT NULL,
    "last_price_date" "date",
    "n_points" integer,
    "updated_at" timestamp with time zone DEFAULT "now"()
);

CREATE TABLE IF NOT EXISTS "public"."investissement_funds" (
    "isin" "text" NOT NULL,
    "name" "text" NOT NULL,
    "product_type" "text" DEFAULT 'opcvm'::"text",
    "management_company" "text",
    "category" "text",
    "asset_class" "text",
    "region_exposure" "text",
    "currency" character(3) DEFAULT 'EUR'::"bpchar",
    "hedged" boolean DEFAULT false,
    "inception_date" "date",
    "track_record_years" real,
    "pea_eligible" boolean DEFAULT false,
    "distributor_france" boolean DEFAULT true,
    "risk_level" "text",
    "srri" smallint,
    "aum_eur" bigint,
    "morningstar_rating" smallint,
    "ongoing_charges" numeric(6,4),
    "data_source" "text" DEFAULT 'manual'::"text",
    "performance_1y" numeric(8,4),
    "performance_3y" numeric(8,4),
    "performance_5y" numeric(8,4),
    "average_performance" numeric(8,4),
    "volatility_1y" numeric(8,4),
    "volatility_3y" numeric(8,4),
    "sharpe_1y" numeric(8,4),
    "sharpe_3y" numeric(8,4),
    "max_drawdown_1y" numeric(8,4),
    "max_drawdown_3y" numeric(8,4),
    "sfdr_article" smallint,
    "ter" numeric(6,4),
    "sri" smallint,
    "kid_url" "text",
    "kid_hash" "text",
    "kid_parsed_at" timestamp with time zone,
    "data_completeness" smallint DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "field_sources" "jsonb" DEFAULT '{}'::"jsonb",
    "av_lux_eligible" boolean,
    "share_class_group_id" "text",
    "management_company_normalized" "text",
    "asset_class_broad" "text",
    "sector" "text",
    "region_normalized" "text",
    "management_style" "text",
    "labels" "jsonb" DEFAULT '[]'::"jsonb",
    "per_eligible" boolean,
    "ucits_compliant" boolean,
    "is_institutional" boolean,
    "min_subscription_eur" numeric,
    "category_normalized" "text",
    "ter_pct" numeric GENERATED ALWAYS AS ("round"(("ter" * (100)::numeric), 4)) STORED,
    "ongoing_charges_pct" numeric GENERATED ALWAYS AS ("round"(("ongoing_charges" * (100)::numeric), 4)) STORED,
    "av_fr_eligible" boolean,
    "pea_pme_eligible" boolean,
    "cto_eligible" boolean,
    "entry_fee_max" numeric(8,6),
    "exit_fee_max" numeric(8,6),
    "performance_fee" numeric(8,6),
    "retrocession_cgp" numeric(8,6),
    "holding_period_years" smallint,
    "is_primary_share_class" boolean DEFAULT true NOT NULL,
    "benchmark_index" "text",
    "benchmark_code" "text",
    "benchmark_variant" "text",
    "tracking_diff_1y" numeric(8,4),
    "tracking_diff_3y" numeric(8,4),
    "tracking_diff_5y" numeric(8,4),
    "tracking_diff_computed_at" timestamp with time zone,
    "tickers" "text"[],
    "tickers_search" "text",
    "allocation_profile" "text",
    "benchmark_is_category" boolean DEFAULT false,
    "benchmark_perf_1y" numeric(10,4),
    "benchmark_perf_3y" numeric(10,4),
    "benchmark_perf_5y" numeric(10,4),
    "alpha_1y" numeric(8,4),
    "alpha_3y" numeric(8,4),
    "alpha_5y" numeric(8,4),
    "benchmark_computed_at" timestamp with time zone,
    "taxonomy_alignment_pct" numeric(5,2),
    "sustainable_investment_pct" numeric(5,2),
    "pai_considered" boolean,
    "sustainability_source" "text",
    "sustainability_computed_at" timestamp with time zone,
    "esg_exclusions" "jsonb",
    "esg_exclusions_source" "text",
    "esg_exclusions_updated_at" "date",
    "tax_scheme" "text",
    "tax_reduction_rate" numeric,
    "tax_lock_up_years" smallint,
    "vintage_year" smallint,
    "fund_domicile" "text",
    "distribution_policy" "text",
    "tax_regime_detail" "text",
    "investment_quota_note" "text",
    "field_observed_at" "jsonb",
    "per_refute_par_referencement" boolean DEFAULT false NOT NULL,
    CONSTRAINT "chk_ongoing_fraction" CHECK ((("ongoing_charges" IS NULL) OR (("ongoing_charges" >= (0)::numeric) AND ("ongoing_charges" <= 0.5)))),
    CONSTRAINT "chk_ter_fraction" CHECK ((("ter" IS NULL) OR (("ter" >= (0)::numeric) AND ("ter" <= 0.5)))),
    CONSTRAINT "investissement_funds_allocation_profile_check" CHECK ((("allocation_profile" IS NULL) OR ("allocation_profile" = ANY (ARRAY['prudent'::"text", 'equilibre'::"text", 'dynamique'::"text", 'flexible'::"text"])))),
    CONSTRAINT "investissement_funds_data_completeness_check" CHECK ((("data_completeness" >= 0) AND ("data_completeness" <= 100))),
    CONSTRAINT "investissement_funds_field_sources_object" CHECK (("jsonb_typeof"("field_sources") = 'object'::"text"))
);

COMMENT ON COLUMN "public"."investissement_funds"."field_sources" IS 'Traçabilité par champ : {"<col>": "<source>" | {"source": "...", "at": "..."}}. Coexiste avec data_source (legacy).';

COMMENT ON COLUMN "public"."investissement_funds"."category_normalized" IS 'Catégorie Morningstar normalisée (~20 labels stables, ex: Actions Zone Euro, Obligations EUR, Multi-Actifs Prudents)';

COMMENT ON COLUMN "public"."investissement_funds"."benchmark_variant" IS 'Variante de l''indice utilisée pour la TD : net (idéal), gross, ou price (approximation, à signaler).';

COMMENT ON COLUMN "public"."investissement_funds"."tracking_diff_1y" IS 'Tracking difference 1Y en % = perf ETF − perf indice TR (négatif = coût implicite / sous-performance).';

COMMENT ON COLUMN "public"."investissement_funds"."tracking_diff_3y" IS 'Tracking difference annualisée 3Y en %.';

COMMENT ON COLUMN "public"."investissement_funds"."esg_exclusions" IS 'Exclusions sectorielles documentées (EET/SFDR) : {clé: bool}. Clés canoniques : tobacco, controversial_weapons, weapons, thermal_coal, fossil, nuclear, gambling, alcohol, adult_entertainment, ungc_violations. Clé absente = inconnu.';

COMMENT ON COLUMN "public"."investissement_funds"."tax_reduction_rate" IS 'Taux statutaire de réduction IR à la souscription (indicatif, sous réserve loi de finances). FIP/FCPI 18%, FIP Corse/Outre-mer 30%.';

COMMENT ON COLUMN "public"."investissement_funds"."fund_domicile" IS 'Pays de domiciliation, déduit du préfixe ISIN (ISO 6166). Libellé FR ou code pays.';

COMMENT ON COLUMN "public"."investissement_funds"."distribution_policy" IS 'capitalisation | distribution, déduit du nom (signaux explicites seulement, sinon NULL).';

COMMENT ON COLUMN "public"."investissement_funds"."tax_regime_detail" IS 'Nature de l''avantage fiscal : ir_pme (réduction IR) / exoneration_pv / apport_cession_150_0_b_ter. Statutaire, indicatif.';

COMMENT ON COLUMN "public"."investissement_funds"."investment_quota_note" IS 'Quota d''investissement statutaire du fonds (indicatif, sous réserve du règlement du fonds et de la loi de finances).';

COMMENT ON COLUMN "public"."investissement_funds"."field_observed_at" IS 'Date d''observation par champ, {colonne: timestamptz}. Posée automatiquement par le trigger inv_stamp_field_observed_at à chaque écriture. Jumelle de field_sources (qui dit d''où vient le champ, pas de quand il date).';

COMMENT ON COLUMN "public"."investissement_funds"."per_refute_par_referencement" IS 'true quand le fonds est référencé dans au moins un contrat mais dans AUCUN contrat envelope_type=per : le référencement réfute alors le marquage per_eligible, posé par heuristique de nom. Ne vaut jamais true pour un fonds sans référencement (absence de preuve ≠ preuve d''absence). Rafraîchi par inv_refresh_per_refute().';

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
            WHEN ("__stale" OR "__insane_1y") THEN NULL::numeric
            ELSE "volatility_1y"
        END)::numeric(8,4) AS "volatility_1y",
    (
        CASE
            WHEN ("__stale" OR "__insane_3y") THEN NULL::numeric
            ELSE "volatility_3y"
        END)::numeric(8,4) AS "volatility_3y",
    (
        CASE
            WHEN ("__stale" OR "__insane_1y") THEN NULL::numeric
            ELSE "sharpe_1y"
        END)::numeric(8,4) AS "sharpe_1y",
    (
        CASE
            WHEN ("__stale" OR "__insane_3y") THEN NULL::numeric
            ELSE "sharpe_3y"
        END)::numeric(8,4) AS "sharpe_3y",
    (
        CASE
            WHEN ("__stale" OR "__insane_1y") THEN NULL::numeric
            ELSE "max_drawdown_1y"
        END)::numeric(8,4) AS "max_drawdown_1y",
    (
        CASE
            WHEN ("__stale" OR "__insane_3y") THEN NULL::numeric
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

CREATE MATERIALIZED VIEW "public"."investissement_fund_insurers_mv" AS
 WITH "base" AS (
         SELECT COALESCE("f_1"."share_class_group_id", "e"."isin") AS "grp_key",
            "e"."company_name",
            "e"."contract_name"
           FROM ("public"."investissement_av_lux_eligibility" "e"
             JOIN "public"."investissement_funds_cgp" "f_1" ON (("f_1"."isin" = "e"."isin")))
          WHERE (("e"."company_name" IS NOT NULL) AND ("e"."company_name" <> 'Assureur inconnu'::"text"))
        ), "grp_agg" AS (
         SELECT "base"."grp_key",
            "array_agg"(DISTINCT "base"."company_name" ORDER BY "base"."company_name") AS "insurers",
            "array_agg"(DISTINCT (("base"."company_name" || '::'::"text") || "base"."contract_name") ORDER BY (("base"."company_name" || '::'::"text") || "base"."contract_name")) FILTER (WHERE (("base"."contract_name" IS NOT NULL) AND ("base"."contract_name" <> "base"."company_name"))) AS "contracts"
           FROM "base"
          GROUP BY "base"."grp_key"
        )
 SELECT "f"."isin",
    "g"."insurers",
    "g"."contracts"
   FROM ("public"."investissement_funds_cgp" "f"
     JOIN "grp_agg" "g" ON (("g"."grp_key" = COALESCE("f"."share_class_group_id", "f"."isin"))))
  WITH NO DATA;

CREATE TABLE IF NOT EXISTS "public"."investissement_structured_products" (
    "isin" "text" NOT NULL,
    "famille" "text",
    "mecanisme" "text",
    "emetteur" "text",
    "gestionnaire" "text",
    "sous_jacent" "text",
    "sous_jacent_type" "text",
    "devise" "text",
    "protection_capital_pct" numeric,
    "protection_type" "text",
    "barriere_protection_pct" numeric,
    "barriere_rappel_pct" numeric,
    "barriere_coupon_pct" numeric,
    "coupon_pct" numeric,
    "frequence_observation" "text",
    "date_lancement" "date",
    "date_echeance" "date",
    "duree_max_annees" numeric,
    "statut" "text",
    "periode_commercialisation" "text",
    "source_url" "text",
    "as_of" "date",
    "confidence" "text",
    "notes" "text",
    "updated_at" timestamp with time zone DEFAULT "now"()
);

COMMENT ON TABLE "public"."investissement_structured_products" IS 'Attributs spécifiques des produits structurés / fonds à formule (émetteur, mécanisme, sous-jacent, barrières, protection, échéance). 1 ligne par ISIN structuré. Alimenté fill-only.';

CREATE OR REPLACE VIEW "public"."investissement_funds_cgp_ref" AS
 SELECT "isin",
    "name",
    "product_type",
    "asset_class_broad",
    "asset_class",
    "category_normalized",
    "region_normalized",
    "sector",
    "management_style",
    "gestionnaire",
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
    "performance_1y",
    "performance_3y",
    "performance_5y",
    "average_performance",
    "volatility_1y",
    "volatility_3y",
    "sharpe_1y",
    "sharpe_3y",
    "max_drawdown_1y",
    "max_drawdown_3y",
    "risk_score",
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
    "accessible_retail",
    "hedged",
    "morningstar_rating",
    "share_class_group_id",
    "kid_url",
    "kid_parsed_at",
    "data_completeness",
    "data_source",
    "field_sources",
    "updated_at",
    "insurers",
    "contracts",
    "is_primary_share_class",
    "tickers",
    "tickers_search",
    "allocation_profile",
    "benchmark_index",
    "benchmark_variant",
    "benchmark_is_category",
    "alpha_1y",
    "alpha_3y",
    "alpha_5y",
    "maturity_year",
    (("maturity_year" IS NOT NULL) AND ("product_type" = ANY (ARRAY['opcvm'::"text", 'etf'::"text"]))) AS "is_target_maturity",
    "esg_exclusions",
    "sustainable_investment_pct",
    "taxonomy_alignment_pct",
    "pai_considered",
    "tax_scheme",
    "tax_reduction_rate",
    "tax_lock_up_years",
    "vintage_year",
    "per_refute_par_referencement"
   FROM ( SELECT "c"."isin",
            "c"."name",
            "c"."product_type",
            "c"."asset_class_broad",
            "c"."asset_class",
            "c"."category_normalized",
            "c"."region_normalized",
            "c"."sector",
            "c"."management_style",
            "c"."gestionnaire",
            "c"."aum_eur",
            "c"."currency",
            "c"."inception_date",
            "c"."track_record_years",
            "c"."ter",
            "c"."ongoing_charges",
            "c"."entry_fee_max",
            "c"."exit_fee_max",
            "c"."performance_fee",
            "c"."retrocession_cgp",
            "c"."holding_period_years",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."performance_1y"
                END)::numeric(8,4) AS "performance_1y",
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."performance_3y"
                END AS "performance_3y",
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."performance_5y"
                END AS "performance_5y",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."average_performance"
                END)::numeric(8,4) AS "average_performance",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."volatility_1y"
                END)::numeric(8,4) AS "volatility_1y",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."volatility_3y"
                END)::numeric(8,4) AS "volatility_3y",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."sharpe_1y"
                END)::numeric(8,4) AS "sharpe_1y",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."sharpe_3y"
                END)::numeric(8,4) AS "sharpe_3y",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."max_drawdown_1y"
                END)::numeric(8,4) AS "max_drawdown_1y",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."max_drawdown_3y"
                END)::numeric(8,4) AS "max_drawdown_3y",
            "c"."risk_score",
            "c"."sfdr_article",
            "c"."labels",
            "c"."pea_eligible",
            "c"."pea_pme_eligible",
            "c"."per_eligible",
            "c"."av_fr_eligible",
            "c"."av_lux_eligible",
            "c"."cto_eligible",
            "c"."ucits_compliant",
            "c"."is_institutional",
            "c"."accessible_retail",
            "c"."hedged",
            "c"."morningstar_rating",
            "c"."share_class_group_id",
            "c"."kid_url",
            "c"."kid_parsed_at",
            "c"."data_completeness",
            "c"."data_source",
            "c"."field_sources",
            "c"."updated_at",
            "m"."insurers",
            "m"."contracts",
            "c"."is_primary_share_class",
            "c"."tickers",
            "c"."tickers_search",
            "c"."allocation_profile",
            "c"."benchmark_index",
            "c"."benchmark_variant",
            "c"."benchmark_is_category",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."alpha_1y"
                END)::numeric(8,4) AS "alpha_1y",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."alpha_3y"
                END)::numeric(8,4) AS "alpha_3y",
            (
                CASE
                    WHEN ("c"."product_type" = ANY (ARRAY['fcpr'::"text", 'fcpi'::"text", 'fip'::"text", 'fpci'::"text"])) THEN NULL::numeric
                    ELSE "c"."alpha_5y"
                END)::numeric(8,4) AS "alpha_5y",
                CASE
                    WHEN (("c"."product_type" = ANY (ARRAY['opcvm'::"text", 'etf'::"text"])) AND ("c"."asset_class_broad" = 'obligation'::"text") AND ("c"."name" ~* '\y20(2[4-9]|3[0-9]|4[0-5])\y'::"text") AND ("c"."name" ~* 'oblig|bond|cr[ée]dit|rendement|[ée]ch[ée]ance|target|matur|portage|mill[ée]sim|horizon|ibonds|\yterm\y|high yield|perspective|opportunit|\ycap\y|buy.?and.?hold'::"text")) THEN (("regexp_match"("c"."name", '\y(20(?:2[4-9]|3[0-9]|4[0-5]))\y'::"text"))[1])::smallint
                    WHEN ("c"."product_type" = 'structuré'::"text") THEN ( SELECT (EXTRACT(year FROM "sp"."date_echeance"))::smallint AS "extract"
                       FROM "public"."investissement_structured_products" "sp"
                      WHERE (("sp"."isin" = "c"."isin") AND ("sp"."date_echeance" IS NOT NULL) AND (EXTRACT(year FROM "sp"."date_echeance") >= (2000)::numeric) AND (EXTRACT(year FROM "sp"."date_echeance") <= (2100)::numeric)))
                    ELSE NULL::smallint
                END AS "maturity_year",
            "c"."esg_exclusions",
            "c"."sustainable_investment_pct",
            "c"."taxonomy_alignment_pct",
            "c"."pai_considered",
            "c"."tax_scheme",
            "c"."tax_reduction_rate",
            "c"."tax_lock_up_years",
            "c"."vintage_year",
            "c"."per_refute_par_referencement"
           FROM ("public"."investissement_funds_cgp" "c"
             LEFT JOIN "public"."investissement_fund_insurers_mv" "m" ON (("m"."isin" = "c"."isin")))) "r";

CREATE MATERIALIZED VIEW "public"."investissement_contract_groups_mv" AS
 WITH "cf" AS (
         SELECT "u"."u" AS "key",
            "split_part"("u"."u", '::'::"text", 1) AS "company",
            "v"."isin"
           FROM "public"."investissement_funds_cgp_ref" "v",
            LATERAL "unnest"("v"."contracts") "u"("u")
          WHERE ("v"."is_primary_share_class" AND (("v"."data_completeness" >= 50) OR ("v"."performance_1y" IS NOT NULL)))
        ), "per_contract" AS (
         SELECT "cf"."key",
            "cf"."company",
            "substr"("cf"."key", (POSITION(('::'::"text") IN ("cf"."key")) + 2)) AS "contract",
            "count"(*) AS "funds",
            "md5"("string_agg"("cf"."isin", ','::"text" ORDER BY "cf"."isin")) AS "set_hash"
           FROM "cf"
          GROUP BY "cf"."key", "cf"."company"
        ), "typed" AS (
         SELECT "pc"."key",
            "pc"."company",
            "pc"."contract",
            "pc"."funds",
            "pc"."set_hash",
            ("pc"."contract" ~* 'fermé|closed'::"text") AS "closed",
            COALESCE("t"."envelope_type",
                CASE
                    WHEN ("pc"."contract" ~* 'plan d.epargne en actions|\mpea\M'::"text") THEN 'pea'::"text"
                    WHEN ("pc"."contract" ~* 'retraite|\mper\M|perin|\mpero\M|perp|madelin'::"text") THEN 'per'::"text"
                    WHEN ("pc"."contract" ~* '\mpep\M|plan d.epargne populaire'::"text") THEN 'pep'::"text"
                    WHEN ("pc"."contract" ~* 'capitalisation|\mcapi'::"text") THEN 'capi'::"text"
                    ELSE 'av'::"text"
                END) AS "contract_type"
           FROM ("per_contract" "pc"
             LEFT JOIN "public"."investissement_av_contract_terms" "t" ON ((("lower"("t"."contract") = "lower"("pc"."contract")) AND ("lower"("t"."company") = "lower"("pc"."company")))))
        )
 SELECT "key",
    "company",
    "contract",
    "funds",
    "closed",
    "contract_type",
    (("company" || '::'::"text") || "set_hash") AS "group_key",
    "first_value"("key") OVER "w" AS "repr_key",
    "first_value"("contract") OVER "w" AS "repr_contract",
    ("row_number"() OVER "w" = 1) AS "is_representative"
   FROM "typed"
  WINDOW "w" AS (PARTITION BY "company", "set_hash" ORDER BY "closed",
        CASE "contract_type"
            WHEN 'av'::"text" THEN 0
            WHEN 'capi'::"text" THEN 1
            WHEN 'per'::"text" THEN 2
            WHEN 'pea'::"text" THEN 3
            ELSE 4
        END, ("length"("contract")), "contract")
  WITH NO DATA;

COMMENT ON MATERIALIZED VIEW "public"."investissement_contract_groups_mv" IS 'Contrats référencés, avec regroupement des doublons par set_hash. Même prédicat que investissement_insurers_list_mv et que le screener sous filtre contrat : aucune exclusion par type de produit.';

CREATE MATERIALIZED VIEW "public"."investissement_contract_metrics_mv" AS
 SELECT "ck" AS "key",
    "count"(*) AS "funds",
    "avg"("fee") AS "avg_fee",
    "avg"(("risk_score")::numeric) AS "sri_avg",
    "mode"() WITHIN GROUP (ORDER BY "asset_class_broad") FILTER (WHERE ("asset_class_broad" IS NOT NULL)) AS "top_class"
   FROM ( SELECT "unnest"("m"."contracts") AS "ck",
            COALESCE("f"."ongoing_charges", "f"."ter") AS "fee",
            "f"."sri" AS "risk_score",
            "f"."asset_class_broad"
           FROM ("public"."investissement_fund_insurers_mv" "m"
             JOIN "public"."investissement_funds" "f" ON (("f"."isin" = "m"."isin")))
          WHERE ("f"."is_primary_share_class" AND ("f"."data_completeness" >= 50))) "x"
  GROUP BY "ck"
  WITH NO DATA;

CREATE TABLE IF NOT EXISTS "public"."investissement_external_fund_cache" (
    "isin" "text" NOT NULL,
    "name" "text",
    "source" "text",
    "product_type" "text",
    "management_company" "text",
    "miss" boolean DEFAULT false NOT NULL,
    "raw" "jsonb",
    "resolved_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "resolver_version" "text"
);

COMMENT ON TABLE "public"."investissement_external_fund_cache" IS 'Cache d''identité des ISIN hors catalogue récupérés en externe (GECO/justETF) au dépôt de portefeuille. Sert aussi de seeds pour l''enrichissement offline.';

COMMENT ON COLUMN "public"."investissement_external_fund_cache"."resolver_version" IS 'Version du résolveur (lib/externalFund.ts RESOLVER_VERSION) ayant produit cette entrée. Une entrée d''une version antérieure est ignorée à la lecture et re-résolue. À incrémenter dès qu''un changement peut modifier le nom rendu pour un même ISIN — sinon une erreur corrigée continue d''être servie.';

CREATE TABLE IF NOT EXISTS "public"."investissement_figi_security_type" (
    "isin" "text" NOT NULL,
    "security_type2" "text",
    "checked_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

COMMENT ON TABLE "public"."investissement_figi_security_type" IS 'Cache securityType2 OpenFIGI par ISIN (openfigi-classify). Évite de re-checker les fonds confirmés.';

CREATE TABLE IF NOT EXISTS "public"."investissement_fonds_euros_rates" (
    "isin" "text" NOT NULL,
    "year" smallint NOT NULL,
    "rate_pct" numeric NOT NULL,
    "source" "text" DEFAULT 'gvfm'::"text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

COMMENT ON TABLE "public"."investissement_fonds_euros_rates" IS 'Historique annuel des taux servis des fonds euros (source GVFM). Sert a materialiser une courbe NAV synthetique annuelle pour le moteur portefeuille et a afficher le detail des taux sur la fiche.';

CREATE OR REPLACE VIEW "public"."investissement_fund_freshness" AS
 SELECT "f"."isin",
    "f"."product_type",
    "f"."is_primary_share_class",
    "f"."data_completeness",
    "c"."last_price_date",
    (CURRENT_DATE - "c"."last_price_date") AS "age_vl_jours",
    (("f"."field_observed_at" ->> 'performance_1y'::"text"))::timestamp with time zone AS "perf_1y_vue_le",
    (("f"."field_observed_at" ->> 'ter'::"text"))::timestamp with time zone AS "ter_vu_le",
    (("f"."field_observed_at" ->> 'aum_eur'::"text"))::timestamp with time zone AS "encours_vu_le",
    "f"."performance_1y",
    "f"."ter",
    ("f"."field_sources" ->> 'performance_1y'::"text") AS "perf_1y_source",
    (EXISTS ( SELECT 1
           FROM "public"."investissement_av_lux_eligibility" "e"
          WHERE ("e"."isin" = "f"."isin"))) AS "reference_chez_un_assureur"
   FROM ("public"."investissement_funds" "f"
     LEFT JOIN "public"."investissement_fund_price_coverage" "c" ON (("c"."isin" = "f"."isin")));

COMMENT ON VIEW "public"."investissement_fund_freshness" IS 'Pilotage de la fraîcheur : âge de la VL et date d''observation des champs clés, croisés au référencement assurantiel. Outil interne (service_role).';

CREATE TABLE IF NOT EXISTS "public"."investissement_fund_geos" (
    "isin" "text" NOT NULL,
    "country_code" "text",
    "country_label" "text" NOT NULL,
    "weight" numeric(6,4) NOT NULL,
    "source" "text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE TABLE IF NOT EXISTS "public"."investissement_fund_holdings" (
    "isin" "text" NOT NULL,
    "rank" smallint NOT NULL,
    "position_name" "text" NOT NULL,
    "ticker" "text",
    "asset_type" "text",
    "sector" "text",
    "country" "text",
    "weight" numeric(9,6) NOT NULL,
    "source" "text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

COMMENT ON COLUMN "public"."investissement_fund_holdings"."weight" IS 'Poids en fraction (0.052300 = 5,23 %). numeric(9,6) pour capter les petites lignes des compositions complètes.';

CREATE TABLE IF NOT EXISTS "public"."investissement_fund_holdings_attempts" (
    "isin" "text" NOT NULL,
    "source" "text" NOT NULL,
    "attempted_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "status" "text"
);

CREATE TABLE IF NOT EXISTS "public"."investissement_fund_price_sources" (
    "id" smallint NOT NULL,
    "code" "text" NOT NULL
);

CREATE TABLE IF NOT EXISTS "public"."investissement_fund_prices" (
    "isin" "text" NOT NULL,
    "price_date" "date" NOT NULL,
    "nav" numeric(18,6),
    "currency" character(3) DEFAULT 'EUR'::"bpchar",
    "source_id" smallint
);

CREATE TABLE IF NOT EXISTS "public"."investissement_fund_sectors" (
    "isin" "text" NOT NULL,
    "sector_name" "text" NOT NULL,
    "weight" numeric(6,4) NOT NULL,
    "source" "text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE TABLE IF NOT EXISTS "public"."investissement_geco_share_map" (
    "isin" "text" NOT NULL,
    "share_id" bigint,
    "miss" boolean DEFAULT false NOT NULL,
    "resolved_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

COMMENT ON TABLE "public"."investissement_geco_share_map" IS 'Cache ISIN→idInterne GECO (geco-nav). hit=share_id non NULL ; miss=true re-tenté après TTL.';

CREATE TABLE IF NOT EXISTS "public"."investissement_index_catalog" (
    "index_code" "text" NOT NULL,
    "label" "text" NOT NULL,
    "currency" character(3) NOT NULL,
    "variant" "text" NOT NULL,
    "source" "text" NOT NULL,
    "ticker" "text",
    "msci_code" "text",
    "keywords" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "asset_class_broad" "text",
    "region" "text",
    "active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "investissement_index_catalog_source_check" CHECK (("source" = ANY (ARRAY['yahoo'::"text", 'msci'::"text", 'composite'::"text"]))),
    CONSTRAINT "investissement_index_catalog_variant_check" CHECK (("variant" = ANY (ARRAY['net'::"text", 'gross'::"text", 'price'::"text"])))
);

CREATE TABLE IF NOT EXISTS "public"."investissement_index_composites" (
    "composite_code" "text" NOT NULL,
    "component_code" "text" NOT NULL,
    "weight" numeric NOT NULL,
    CONSTRAINT "investissement_index_composites_weight_check" CHECK ((("weight" > (0)::numeric) AND ("weight" <= (1)::numeric)))
);

COMMENT ON TABLE "public"."investissement_index_composites" IS 'Définition des indices composites (mélanges actions/oblig). Σ poids par composite_code = 1. Séries reconstruites par inv_rebuild_composite_indices().';

CREATE TABLE IF NOT EXISTS "public"."investissement_index_prices" (
    "index_code" "text" NOT NULL,
    "price_date" "date" NOT NULL,
    "value" double precision NOT NULL,
    "source" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE MATERIALIZED VIEW "public"."investissement_insurers_list_mv" AS
 SELECT "u"."u" AS "company",
    ("count"(*))::integer AS "funds"
   FROM "public"."investissement_funds_cgp_ref" "v",
    LATERAL "unnest"("v"."insurers") "u"("u")
  WHERE ("v"."is_primary_share_class" AND (("v"."data_completeness" >= 50) OR ("v"."performance_1y" IS NOT NULL)))
  GROUP BY "u"."u"
  WITH NO DATA;

COMMENT ON MATERIALIZED VIEW "public"."investissement_insurers_list_mv" IS 'Nombre de supports référencés par assureur. Prédicat ALIGNÉ sur celui du screener sous filtre assureur (cf. baseFilters/relaxReferenced dans /api/funds) : aucune exclusion par type de produit, les titres vifs comptent. Toute divergence recrée l''écart carte/total corrigé le 04/08/2026.';

CREATE TABLE IF NOT EXISTS "public"."investissement_management_companies" (
    "amf_third_party_id" integer NOT NULL,
    "name" "text" NOT NULL,
    "name_normalized" "text",
    "former_names" "text"[],
    "agreement_num" "text",
    "agreement_date" "date",
    "legal_form" "text",
    "siren" "text",
    "lei" "text",
    "amf_code" "text",
    "authorized_activities" "text"[],
    "website" "text",
    "phone" "text",
    "address_line1" "text",
    "postal_code" "text",
    "city" "text",
    "country_code" "text",
    "funds_total" integer DEFAULT 0 NOT NULL,
    "funds_ucits" integer DEFAULT 0 NOT NULL,
    "funds_retail_aif" integer DEFAULT 0 NOT NULL,
    "funds_structured" integer DEFAULT 0 NOT NULL,
    "funds_real_estate" integer DEFAULT 0 NOT NULL,
    "funds_private_equity" integer DEFAULT 0 NOT NULL,
    "funds_employee_savings" integer DEFAULT 0 NOT NULL,
    "funds_professional" integer DEFAULT 0 NOT NULL,
    "segment" "text",
    "is_target" boolean DEFAULT false NOT NULL,
    "funds_in_db" integer DEFAULT 0 NOT NULL,
    "funds_referenced" integer DEFAULT 0 NOT NULL,
    "insurers_count" integer DEFAULT 0 NOT NULL,
    "source" "text" DEFAULT 'amf-geco'::"text" NOT NULL,
    "first_seen_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_seen_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "staff_range" "text",
    "company_category" "text",
    "naf_code" "text",
    "created_on" "date",
    "legal_name" "text",
    "siren_source" "text",
    "generic_email" "text",
    "team_page_url" "text",
    "email_pattern" "text",
    "pitch_note" "text",
    "contacts_scanned_at" timestamp with time zone,
    "insurers" "text"[],
    "website_source" "text" DEFAULT 'amf-geco'::"text" NOT NULL,
    "adossee_groupe" boolean DEFAULT false NOT NULL,
    "rep_parts" integer DEFAULT 0 NOT NULL,
    "rep_devises" integer DEFAULT 0 NOT NULL,
    "rep_domiciles" integer DEFAULT 0 NOT NULL,
    "rep_classes" integer DEFAULT 0 NOT NULL,
    "rep_sfdr" integer DEFAULT 0 NOT NULL,
    "rep_charge" integer DEFAULT 0 NOT NULL,
    "rep_note" "text",
    "budget_install" "text",
    "budget_recurrent" "text",
    "actionnariat_note" "text"
);

COMMENT ON TABLE "public"."investissement_management_companies" IS 'Registre AMF des societes de gestion agreees francaises (GECO). Socle du chantier partenariats SG.';

COMMENT ON COLUMN "public"."investissement_management_companies"."funds_total" IS 'Nombre de compartiments au registre AMF GECO. C est le vrai nombre de fonds.';

COMMENT ON COLUMN "public"."investissement_management_companies"."is_target" IS 'Gere au moins un OPCVM, FIVG ou fonds a formule. Faux pour les SG purement immobilieres ou professionnelles.';

COMMENT ON COLUMN "public"."investissement_management_companies"."funds_in_db" IS 'Nombre de PARTS (ISIN) de cette SG dans notre univers screener. Un fonds du registre AMF compte plusieurs parts : ne jamais presenter ce chiffre comme un nombre de fonds.';

COMMENT ON COLUMN "public"."investissement_management_companies"."funds_referenced" IS 'Parts (ISIN) referencees chez au moins un assureur.';

COMMENT ON COLUMN "public"."investissement_management_companies"."staff_range" IS 'Tranche d effectif salarie (INSEE), en clair. Sert a viser les petites structures.';

COMMENT ON COLUMN "public"."investissement_management_companies"."siren_source" IS 'geco = SIREN publie par l AMF ; recherche-entreprises = retrouve par raison sociale (verifie sur le code NAF).';

COMMENT ON COLUMN "public"."investissement_management_companies"."email_pattern" IS 'Format d adresse nominative OBSERVE sur le site (ex. prenom.nom@domaine). Jamais devine.';

COMMENT ON COLUMN "public"."investissement_management_companies"."pitch_note" IS 'Une phrase de contexte pour l accroche : positionnement, actualite, taille d equipe.';

COMMENT ON COLUMN "public"."investissement_management_companies"."contacts_scanned_at" IS 'Date du dernier passage du bot contacts. NULL = jamais scannee.';

COMMENT ON COLUMN "public"."investissement_management_companies"."insurers" IS 'Assureurs qui referencent au moins un fonds de cette SG. Sert d accroche : « vos fonds sont deja chez X et Y ».';

COMMENT ON COLUMN "public"."investissement_management_companies"."website_source" IS 'amf-geco = site tel que publie par l AMF ; verifie = corrige apres constat que le site AMF est mort ou faux. Le scraper trimestriel n ecrase JAMAIS un site verifie.';

COMMENT ON COLUMN "public"."investissement_management_companies"."adossee_groupe" IS 'Filiale d un groupe bancaire, assurantiel ou d un grand gestionnaire. La decision ne se prend pas dans l entite : hors cible pour une mission sur mesure.';

COMMENT ON COLUMN "public"."investissement_management_companies"."rep_charge" IS 'Score 0-10 de charge de reporting : combien d etats commerciaux et reglementaires cette maison doit produire chaque mois. Predit la douleur, donc l interet de la mission.';

COMMENT ON COLUMN "public"."investissement_management_companies"."rep_note" IS 'Explication en clair de la charge, utilisable telle quelle dans un appel ou un message.';

COMMENT ON COLUMN "public"."investissement_management_companies"."budget_install" IS 'Fourchette de frais d installation suggeree (10-20 k EUR selon taille et nombre de sources).';

COMMENT ON COLUMN "public"."investissement_management_companies"."actionnariat_note" IS 'Actionnariat connu quand il nuance l independance : un fonds de PE ou un groupe au capital ne retire pas forcement l autonomie de decision, mais doit etre su avant l appel.';

CREATE TABLE IF NOT EXISTS "public"."investissement_nlp_cache" (
    "query_key" "text" NOT NULL,
    "query_text" "text" NOT NULL,
    "filters" "jsonb" NOT NULL,
    "hits" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_hit_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE TABLE IF NOT EXISTS "public"."investissement_scpi_metrics" (
    "isin" "text" NOT NULL,
    "dvm" numeric(6,4),
    "tof" numeric(6,4),
    "price_per_share" numeric(12,2),
    "capitalization" bigint,
    "period" "text",
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "source" "text"
);

COMMENT ON COLUMN "public"."investissement_scpi_metrics"."source" IS 'Provenance du prix de part (ex: curated:scpi-lab, primaliance, ...). NULL = legacy/non renseigné.';

CREATE TABLE IF NOT EXISTS "public"."investissement_scpi_price_history" (
    "isin" "text" NOT NULL,
    "year" smallint NOT NULL,
    "price_per_share" numeric,
    "dvm" numeric,
    "source" "text" DEFAULT 'primaliance'::"text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

COMMENT ON TABLE "public"."investissement_scpi_price_history" IS 'Historique annuel du prix de part SCPI (+ DVM). Accumule au fil des refresh (1 point/an). Base d''une future serie de rendement total SCPI.';

ALTER TABLE ONLY "public"."investissement_av_lux_companies" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."investissement_av_lux_companies_id_seq"'::"regclass");

ALTER TABLE ONLY "public"."investissement_av_lux_eligibility" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."investissement_av_lux_eligibility_id_seq"'::"regclass");

ALTER TABLE ONLY "public"."investissement_benchmark_rules" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."investissement_benchmark_rules_id_seq"'::"regclass");

ALTER TABLE ONLY "public"."investissement_av_contract_terms"
    ADD CONSTRAINT "investissement_av_contract_terms_pkey" PRIMARY KEY ("key");

ALTER TABLE ONLY "public"."investissement_av_fonds_euros_history"
    ADD CONSTRAINT "investissement_av_fonds_euros_history_pkey" PRIMARY KEY ("company", "fonds_euros_nom", "annee");

ALTER TABLE ONLY "public"."investissement_av_fund_envelope_terms"
    ADD CONSTRAINT "investissement_av_fund_envelope_terms_pkey" PRIMARY KEY ("isin", "key");

ALTER TABLE ONLY "public"."investissement_av_insurer_profiles"
    ADD CONSTRAINT "investissement_av_insurer_profiles_pkey" PRIMARY KEY ("company");

ALTER TABLE ONLY "public"."investissement_av_lux_companies"
    ADD CONSTRAINT "investissement_av_lux_companies_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."investissement_av_lux_companies"
    ADD CONSTRAINT "investissement_av_lux_companies_short_code_key" UNIQUE ("short_code");

ALTER TABLE ONLY "public"."investissement_av_lux_eligibility"
    ADD CONSTRAINT "investissement_av_lux_eligibility_isin_contract_unique" UNIQUE ("isin", "contract_name");

ALTER TABLE ONLY "public"."investissement_av_lux_eligibility"
    ADD CONSTRAINT "investissement_av_lux_eligibility_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."investissement_benchmark_rules"
    ADD CONSTRAINT "investissement_benchmark_rules_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."investissement_external_fund_cache"
    ADD CONSTRAINT "investissement_external_fund_cache_pkey" PRIMARY KEY ("isin");

ALTER TABLE ONLY "public"."investissement_figi_security_type"
    ADD CONSTRAINT "investissement_figi_security_type_pkey" PRIMARY KEY ("isin");

ALTER TABLE ONLY "public"."investissement_fonds_euros_rates"
    ADD CONSTRAINT "investissement_fonds_euros_rates_pkey" PRIMARY KEY ("isin", "year");

ALTER TABLE ONLY "public"."investissement_fund_geos"
    ADD CONSTRAINT "investissement_fund_geos_pkey" PRIMARY KEY ("isin", "country_label");

ALTER TABLE ONLY "public"."investissement_fund_holdings_attempts"
    ADD CONSTRAINT "investissement_fund_holdings_attempts_pkey" PRIMARY KEY ("isin", "source");

ALTER TABLE ONLY "public"."investissement_fund_holdings"
    ADD CONSTRAINT "investissement_fund_holdings_pkey" PRIMARY KEY ("isin", "rank");

ALTER TABLE ONLY "public"."investissement_fund_price_coverage"
    ADD CONSTRAINT "investissement_fund_price_coverage_pkey" PRIMARY KEY ("isin");

ALTER TABLE ONLY "public"."investissement_fund_price_sources"
    ADD CONSTRAINT "investissement_fund_price_sources_code_key" UNIQUE ("code");

ALTER TABLE ONLY "public"."investissement_fund_price_sources"
    ADD CONSTRAINT "investissement_fund_price_sources_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."investissement_fund_prices"
    ADD CONSTRAINT "investissement_fund_prices_pkey" PRIMARY KEY ("isin", "price_date");

ALTER TABLE ONLY "public"."investissement_fund_sectors"
    ADD CONSTRAINT "investissement_fund_sectors_pkey" PRIMARY KEY ("isin", "sector_name");

ALTER TABLE ONLY "public"."investissement_funds"
    ADD CONSTRAINT "investissement_funds_pkey" PRIMARY KEY ("isin");

ALTER TABLE ONLY "public"."investissement_geco_share_map"
    ADD CONSTRAINT "investissement_geco_share_map_pkey" PRIMARY KEY ("isin");

ALTER TABLE ONLY "public"."investissement_index_catalog"
    ADD CONSTRAINT "investissement_index_catalog_pkey" PRIMARY KEY ("index_code");

ALTER TABLE ONLY "public"."investissement_index_composites"
    ADD CONSTRAINT "investissement_index_composites_pkey" PRIMARY KEY ("composite_code", "component_code");

ALTER TABLE ONLY "public"."investissement_index_prices"
    ADD CONSTRAINT "investissement_index_prices_pkey" PRIMARY KEY ("index_code", "price_date");

ALTER TABLE ONLY "public"."investissement_management_companies"
    ADD CONSTRAINT "investissement_management_companies_pkey" PRIMARY KEY ("amf_third_party_id");

ALTER TABLE ONLY "public"."investissement_nlp_cache"
    ADD CONSTRAINT "investissement_nlp_cache_pkey" PRIMARY KEY ("query_key");

ALTER TABLE ONLY "public"."investissement_scpi_metrics"
    ADD CONSTRAINT "investissement_scpi_metrics_pkey" PRIMARY KEY ("isin");

ALTER TABLE ONLY "public"."investissement_scpi_price_history"
    ADD CONSTRAINT "investissement_scpi_price_history_pkey" PRIMARY KEY ("isin", "year");

ALTER TABLE ONLY "public"."investissement_structured_products"
    ADD CONSTRAINT "investissement_structured_products_pkey" PRIMARY KEY ("isin");

CREATE INDEX "i_av_fe_history_company" ON "public"."investissement_av_fonds_euros_history" USING "btree" ("company");

CREATE UNIQUE INDEX "i_contract_groups_mv_key" ON "public"."investissement_contract_groups_mv" USING "btree" ("key");

CREATE UNIQUE INDEX "i_contract_metrics_mv_key" ON "public"."investissement_contract_metrics_mv" USING "btree" ("key");

CREATE INDEX "i_fund_insurers_mv_contracts" ON "public"."investissement_fund_insurers_mv" USING "gin" ("contracts");

CREATE INDEX "i_fund_insurers_mv_insurers" ON "public"."investissement_fund_insurers_mv" USING "gin" ("insurers");

CREATE UNIQUE INDEX "i_fund_insurers_mv_isin" ON "public"."investissement_fund_insurers_mv" USING "btree" ("isin");

CREATE INDEX "i_funds_allocation_profile" ON "public"."investissement_funds" USING "btree" ("allocation_profile") WHERE ("allocation_profile" IS NOT NULL);

CREATE INDEX "i_funds_alpha_3y" ON "public"."investissement_funds" USING "btree" ("alpha_3y" DESC NULLS LAST) WHERE (("is_primary_share_class" = true) AND ("data_completeness" >= 50));

CREATE INDEX "i_funds_asset_class_broad" ON "public"."investissement_funds" USING "btree" ("asset_class_broad");

CREATE INDEX "i_funds_asset_region" ON "public"."investissement_funds" USING "btree" ("asset_class_broad", "region_normalized") WHERE ("asset_class_broad" IS NOT NULL);

CREATE INDEX "i_funds_benchmark_code" ON "public"."investissement_funds" USING "btree" ("benchmark_code") WHERE ("benchmark_code" IS NOT NULL);

CREATE INDEX "i_funds_labels" ON "public"."investissement_funds" USING "gin" ("labels");

CREATE INDEX "i_funds_mgmt_norm" ON "public"."investissement_funds" USING "btree" ("management_company_normalized") WHERE ("management_company_normalized" IS NOT NULL);

CREATE INDEX "i_funds_pea_complete" ON "public"."investissement_funds" USING "btree" ("pea_eligible", "data_completeness" DESC) WHERE ("pea_eligible" IS TRUE);

CREATE INDEX "i_funds_region_normalized" ON "public"."investissement_funds" USING "btree" ("region_normalized");

CREATE INDEX "i_funds_screener_default" ON "public"."investissement_funds" USING "btree" ("data_completeness" DESC NULLS LAST) INCLUDE ("isin") WHERE (("data_completeness" >= 50) AND ("product_type" <> ALL (ARRAY['action'::"text", 'crypto'::"text", 'fps'::"text"])));

CREATE INDEX "i_funds_screener_primary" ON "public"."investissement_funds" USING "btree" ("data_completeness" DESC NULLS LAST) INCLUDE ("isin") WHERE ("is_primary_share_class" AND ("data_completeness" >= 50) AND ("product_type" <> ALL (ARRAY['action'::"text", 'crypto'::"text", 'fps'::"text"])));

CREATE INDEX "i_funds_screener_primary_aum" ON "public"."investissement_funds" USING "btree" ("aum_eur" DESC NULLS LAST) INCLUDE ("isin") WHERE ("is_primary_share_class" AND ("data_completeness" >= 50) AND ("product_type" <> ALL (ARRAY['action'::"text", 'crypto'::"text", 'fps'::"text"])));

CREATE INDEX "i_funds_sector" ON "public"."investissement_funds" USING "btree" ("sector");

CREATE INDEX "i_funds_sri_perf" ON "public"."investissement_funds" USING "btree" ("sri", "performance_1y" DESC) WHERE ("sri" IS NOT NULL);

CREATE INDEX "i_funds_type_completeness" ON "public"."investissement_funds" USING "btree" ("product_type", "data_completeness" DESC);

CREATE INDEX "i_holdings_attempts_source_time" ON "public"."investissement_fund_holdings_attempts" USING "btree" ("source", "attempted_at");

CREATE UNIQUE INDEX "i_insurers_list_mv_company" ON "public"."investissement_insurers_list_mv" USING "btree" ("company");

CREATE INDEX "i_struct_prod_echeance" ON "public"."investissement_structured_products" USING "btree" ("date_echeance");

CREATE INDEX "i_struct_prod_statut" ON "public"."investissement_structured_products" USING "btree" ("statut");

CREATE INDEX "idx_funds_asset_class" ON "public"."investissement_funds" USING "btree" ("asset_class");

CREATE INDEX "idx_funds_asset_class_completeness" ON "public"."investissement_funds" USING "btree" ("asset_class", "data_completeness");

CREATE INDEX "idx_funds_aum" ON "public"."investissement_funds" USING "btree" ("aum_eur" DESC NULLS LAST) WHERE ("aum_eur" IS NOT NULL);

CREATE INDEX "idx_funds_av_fr_eligible" ON "public"."investissement_funds" USING "btree" ("av_fr_eligible") WHERE ("av_fr_eligible" IS NOT NULL);

CREATE INDEX "idx_funds_av_lux" ON "public"."investissement_funds" USING "btree" ("av_lux_eligible");

CREATE INDEX "idx_funds_av_lux_type" ON "public"."investissement_funds" USING "btree" ("av_lux_eligible", "product_type") WHERE ("av_lux_eligible" = true);

CREATE INDEX "idx_funds_avg_perf" ON "public"."investissement_funds" USING "btree" ("average_performance" DESC NULLS LAST) WHERE ("average_performance" IS NOT NULL);

CREATE INDEX "idx_funds_category_normalized" ON "public"."investissement_funds" USING "btree" ("category_normalized") WHERE ("category_normalized" IS NOT NULL);

CREATE INDEX "idx_funds_completeness" ON "public"."investissement_funds" USING "btree" ("data_completeness");

CREATE INDEX "idx_funds_cto_eligible" ON "public"."investissement_funds" USING "btree" ("cto_eligible") WHERE ("cto_eligible" IS NOT NULL);

CREATE INDEX "idx_funds_entry_fee_max" ON "public"."investissement_funds" USING "btree" ("entry_fee_max") WHERE ("entry_fee_max" IS NOT NULL);

CREATE INDEX "idx_funds_kid_url" ON "public"."investissement_funds" USING "btree" ("kid_url") WHERE ("kid_url" IS NOT NULL);

CREATE INDEX "idx_funds_mc_normalized" ON "public"."investissement_funds" USING "btree" ("management_company_normalized");

CREATE INDEX "idx_funds_name_trgm" ON "public"."investissement_funds" USING "gin" ("name" "gin_trgm_ops");

CREATE INDEX "idx_funds_pea" ON "public"."investissement_funds" USING "btree" ("pea_eligible");

CREATE INDEX "idx_funds_pea_pme_eligible" ON "public"."investissement_funds" USING "btree" ("pea_pme_eligible") WHERE ("pea_pme_eligible" IS NOT NULL);

CREATE INDEX "idx_funds_pea_type" ON "public"."investissement_funds" USING "btree" ("pea_eligible", "product_type") WHERE ("pea_eligible" = true);

CREATE INDEX "idx_funds_per" ON "public"."investissement_funds" USING "btree" ("per_eligible");

CREATE INDEX "idx_funds_perf3y" ON "public"."investissement_funds" USING "btree" ("performance_3y" DESC NULLS LAST) WHERE ("performance_3y" IS NOT NULL);

CREATE INDEX "idx_funds_performance_fee" ON "public"."investissement_funds" USING "btree" ("performance_fee") WHERE ("performance_fee" IS NOT NULL);

CREATE INDEX "idx_funds_region_asset_class" ON "public"."investissement_funds" USING "btree" ("region_normalized", "asset_class");

CREATE INDEX "idx_funds_region_category" ON "public"."investissement_funds" USING "btree" ("region_normalized", "category_normalized") WHERE ("region_normalized" IS NOT NULL);

CREATE INDEX "idx_funds_retrocession_cgp" ON "public"."investissement_funds" USING "btree" ("retrocession_cgp") WHERE ("retrocession_cgp" IS NOT NULL);

CREATE INDEX "idx_funds_screener_ready" ON "public"."investissement_funds" USING "btree" ("product_type", "asset_class", "performance_3y" DESC NULLS LAST) WHERE ("data_completeness" >= 60);

CREATE INDEX "idx_funds_screener_ter_perf" ON "public"."investissement_funds" USING "btree" ("product_type", "sfdr_article", "ter_pct", "performance_3y" DESC NULLS LAST) WHERE ("data_completeness" >= 60);

CREATE INDEX "idx_funds_search_combined" ON "public"."investissement_funds" USING "gin" ("to_tsvector"('"simple"'::"regconfig", ((((COALESCE("name", ''::"text") || ' '::"text") || COALESCE("management_company_normalized", ''::"text")) || ' '::"text") || COALESCE("isin", ''::"text"))));

COMMENT ON INDEX "public"."idx_funds_search_combined" IS 'Index GIN full-text combiné (simple) : name + management_company_normalized + isin. Utilisé par search_funds() et la route /api/screener/search.';

CREATE INDEX "idx_funds_sector" ON "public"."investissement_funds" USING "btree" ("sector") WHERE ("sector" IS NOT NULL);

CREATE INDEX "idx_funds_sfdr" ON "public"."investissement_funds" USING "btree" ("sfdr_article");

CREATE INDEX "idx_funds_sfdr_type" ON "public"."investissement_funds" USING "btree" ("sfdr_article", "product_type") WHERE ("sfdr_article" IS NOT NULL);

CREATE INDEX "idx_funds_sri" ON "public"."investissement_funds" USING "btree" ("sri");

CREATE INDEX "idx_funds_ter" ON "public"."investissement_funds" USING "btree" ("ongoing_charges");

CREATE INDEX "idx_funds_ter_pct" ON "public"."investissement_funds" USING "btree" ("ter_pct") WHERE ("ter_pct" IS NOT NULL);

CREATE INDEX "idx_funds_trgm_management" ON "public"."investissement_funds" USING "gin" ("management_company_normalized" "gin_trgm_ops");

CREATE INDEX "idx_funds_type_aum" ON "public"."investissement_funds" USING "btree" ("product_type", "aum_eur" DESC NULLS LAST);

CREATE INDEX "idx_funds_type_perf3y" ON "public"."investissement_funds" USING "btree" ("product_type", "performance_3y" DESC NULLS LAST);

CREATE INDEX "idx_funds_type_sfdr" ON "public"."investissement_funds" USING "btree" ("product_type", "sfdr_article");

CREATE INDEX "idx_funds_type_sri" ON "public"."investissement_funds" USING "btree" ("product_type", "sri");

CREATE INDEX "idx_funds_type_ter" ON "public"."investissement_funds" USING "btree" ("product_type", "ongoing_charges");

CREATE INDEX "idx_geos_isin" ON "public"."investissement_fund_geos" USING "btree" ("isin");

CREATE INDEX "idx_holdings_isin" ON "public"."investissement_fund_holdings" USING "btree" ("isin");

CREATE INDEX "idx_inv_price_coverage_last_date" ON "public"."investissement_fund_price_coverage" USING "btree" ("last_price_date");

CREATE INDEX "idx_mgmt_companies_normname" ON "public"."investissement_management_companies" USING "btree" ("name_normalized");

CREATE INDEX "idx_mgmt_companies_siren" ON "public"."investissement_management_companies" USING "btree" ("siren") WHERE ("siren" IS NOT NULL);

CREATE INDEX "idx_mgmt_companies_target" ON "public"."investissement_management_companies" USING "btree" ("is_target", "segment");

CREATE INDEX "idx_sectors_isin" ON "public"."investissement_fund_sectors" USING "btree" ("isin");

CREATE INDEX "investissement_av_lux_eligibility_company_idx" ON "public"."investissement_av_lux_eligibility" USING "btree" ("company_name");

CREATE INDEX "investissement_av_lux_eligibility_contract_idx" ON "public"."investissement_av_lux_eligibility" USING "btree" ("contract_name");

CREATE INDEX "investissement_av_lux_eligibility_isin_idx" ON "public"."investissement_av_lux_eligibility" USING "btree" ("isin");

CREATE INDEX "investissement_av_lux_eligibility_scraped_at_idx" ON "public"."investissement_av_lux_eligibility" USING "btree" ("scraped_at" DESC);

CREATE INDEX "investissement_funds_field_sources_gin" ON "public"."investissement_funds" USING "gin" ("field_sources");

CREATE INDEX "investissement_funds_share_class_group_idx" ON "public"."investissement_funds" USING "btree" ("share_class_group_id") WHERE ("share_class_group_id" IS NOT NULL);

CREATE OR REPLACE TRIGGER "trg_inv_garde_encours_implausible" BEFORE INSERT OR UPDATE ON "public"."investissement_funds" FOR EACH ROW EXECUTE FUNCTION "public"."inv_garde_encours_implausible"();

CREATE OR REPLACE TRIGGER "trg_inv_garde_frais_implausibles" BEFORE INSERT OR UPDATE ON "public"."investissement_funds" FOR EACH ROW EXECUTE FUNCTION "public"."inv_garde_frais_implausibles"();

CREATE OR REPLACE TRIGGER "trg_inv_garde_product_type" BEFORE UPDATE ON "public"."investissement_funds" FOR EACH ROW EXECUTE FUNCTION "public"."inv_garde_product_type"();

CREATE OR REPLACE TRIGGER "trg_inv_garde_sfdr_hors_champ" BEFORE INSERT OR UPDATE ON "public"."investissement_funds" FOR EACH ROW EXECUTE FUNCTION "public"."inv_sfdr_hors_champ"();

CREATE OR REPLACE TRIGGER "trg_inv_stamp_field_observed_at" BEFORE INSERT OR UPDATE ON "public"."investissement_funds" FOR EACH ROW EXECUTE FUNCTION "public"."inv_stamp_field_observed_at"();

CREATE OR REPLACE TRIGGER "trg_inv_zz_completeness_v2" BEFORE INSERT OR UPDATE ON "public"."investissement_funds" FOR EACH ROW EXECUTE FUNCTION "public"."inv_completeness_v2"();

ALTER TABLE ONLY "public"."investissement_benchmark_rules"
    ADD CONSTRAINT "investissement_benchmark_rules_index_code_fkey" FOREIGN KEY ("index_code") REFERENCES "public"."investissement_index_catalog"("index_code");

ALTER TABLE ONLY "public"."investissement_fund_geos"
    ADD CONSTRAINT "investissement_fund_geos_isin_fkey" FOREIGN KEY ("isin") REFERENCES "public"."investissement_funds"("isin") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."investissement_fund_holdings"
    ADD CONSTRAINT "investissement_fund_holdings_isin_fkey" FOREIGN KEY ("isin") REFERENCES "public"."investissement_funds"("isin") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."investissement_fund_prices"
    ADD CONSTRAINT "investissement_fund_prices_isin_fkey" FOREIGN KEY ("isin") REFERENCES "public"."investissement_funds"("isin") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."investissement_fund_prices"
    ADD CONSTRAINT "investissement_fund_prices_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "public"."investissement_fund_price_sources"("id");

ALTER TABLE ONLY "public"."investissement_fund_sectors"
    ADD CONSTRAINT "investissement_fund_sectors_isin_fkey" FOREIGN KEY ("isin") REFERENCES "public"."investissement_funds"("isin") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."investissement_index_composites"
    ADD CONSTRAINT "investissement_index_composites_component_code_fkey" FOREIGN KEY ("component_code") REFERENCES "public"."investissement_index_catalog"("index_code");

ALTER TABLE ONLY "public"."investissement_scpi_metrics"
    ADD CONSTRAINT "investissement_scpi_metrics_isin_fkey" FOREIGN KEY ("isin") REFERENCES "public"."investissement_funds"("isin") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."investissement_scpi_price_history"
    ADD CONSTRAINT "investissement_scpi_price_history_isin_fkey" FOREIGN KEY ("isin") REFERENCES "public"."investissement_funds"("isin") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."investissement_structured_products"
    ADD CONSTRAINT "investissement_structured_products_isin_fkey" FOREIGN KEY ("isin") REFERENCES "public"."investissement_funds"("isin") ON DELETE CASCADE;
