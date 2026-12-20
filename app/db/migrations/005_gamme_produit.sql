-- Gamme produit : les contrats que le cabinet distribue et, pour chacun, la liste
-- d'UC remise par l'assureur. Une liste déposée REMPLACE celle du catalogue public
-- pour son contrat ; le catalogue (investissement_av_lux_eligibility) n'est jamais
-- modifié. Tout ce qui lisait le catalogue lit désormais `investissement_eligibilite_effective`.

CREATE TABLE IF NOT EXISTS gamme_contrats (
  cle           text PRIMARY KEY,
  assureur      text NOT NULL CHECK (length(btrim(assureur)) > 0),
  contrat       text NOT NULL CHECK (length(btrim(contrat)) > 0),
  origine       text NOT NULL CHECK (origine IN ('catalogue', 'referentiel', 'manuel')),
  -- Nom du fichier déposé ; NULL : la liste du catalogue fait foi.
  liste_fichier text,
  liste_le      timestamptz,
  ajoute_le     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gamme_supports (
  cle  text NOT NULL REFERENCES gamme_contrats (cle) ON DELETE CASCADE,
  isin text NOT NULL,
  PRIMARY KEY (cle, isin)
);
CREATE INDEX IF NOT EXISTS i_gamme_supports_isin ON gamme_supports (isin);

-- Référentiel de contrats (assureur + contrat, sans ISIN), rempli par la migration 006.
CREATE TABLE IF NOT EXISTS gamme_referentiel_contrats (
  contrat   text NOT NULL,
  assureur  text,
  confiance text,
  source    text,
  note      text
);

CREATE OR REPLACE VIEW "public"."investissement_eligibilite_effective" AS
  SELECT e.isin, e.company_name, e.contract_name
    FROM investissement_av_lux_eligibility e
   WHERE NOT EXISTS (
     SELECT 1 FROM gamme_contrats g
      WHERE g.liste_fichier IS NOT NULL
        AND g.cle = e.company_name || '::' || e.contract_name)
  UNION ALL
  SELECT s.isin, g.assureur AS company_name, g.contrat AS contract_name
    FROM gamme_supports s
    JOIN gamme_contrats g ON g.cle = s.cle
   WHERE g.liste_fichier IS NOT NULL;

-- Rebranche sur la vue effective tout ce qui lisait le catalogue. Les définitions sont
-- relues dans la base (pg_get_viewdef) plutôt que recopiées : elles ont pu évoluer
-- (migration 002) et une copie à la main les figerait dans un état ancien.
DO $$
DECLARE
  cat   constant text := 'investissement_av_lux_eligibility';
  eff   constant text := 'investissement_eligibilite_effective';
  racine oid := 'public.investissement_fund_insurers_mv'::regclass;
  defs  record;
  saved jsonb := '[]'::jsonb;
  item  jsonb;
  idx   text;
  def_racine text;
  idx_racine text[];
  com   text;
  f     record;
BEGIN
  -- 1. Dépendants (récursifs) de la vue matérialisée racine, dans l'ordre de création.
  FOR defs IN
    WITH RECURSIVE d(oid) AS (
      SELECT racine
      UNION
      SELECT DISTINCT r.ev_class
        FROM pg_depend dp
        JOIN pg_rewrite r ON r.oid = dp.objid
        JOIN d ON dp.refobjid = d.oid
       WHERE r.ev_class <> d.oid
    )
    SELECT c.oid, c.relname, c.relkind
      FROM d JOIN pg_class c ON c.oid = d.oid
     WHERE c.oid <> racine
     ORDER BY c.oid
  LOOP
    saved := saved || jsonb_build_array(jsonb_build_object(
      'nom', defs.relname,
      'kind', defs.relkind::text,
      'def', pg_get_viewdef(defs.oid),
      'com', obj_description(defs.oid, 'pg_class'),
      'idx', COALESCE((SELECT jsonb_agg(indexdef) FROM pg_indexes
                        WHERE schemaname = 'public' AND tablename = defs.relname), '[]'::jsonb)));
  END LOOP;

  def_racine := replace(pg_get_viewdef(racine), cat, eff);
  SELECT array_agg(indexdef) INTO idx_racine FROM pg_indexes
   WHERE schemaname = 'public' AND tablename = 'investissement_fund_insurers_mv';
  com := obj_description(racine, 'pg_class');

  -- 2. Recréation : racine puis dépendants, vides (refreshDerived les remplit).
  EXECUTE 'DROP MATERIALIZED VIEW public.investissement_fund_insurers_mv CASCADE';
  EXECUTE format('CREATE MATERIALIZED VIEW public.investissement_fund_insurers_mv AS %s WITH NO DATA',
                 rtrim(def_racine, '; '));
  IF idx_racine IS NOT NULL THEN
    FOREACH idx IN ARRAY idx_racine LOOP EXECUTE idx; END LOOP;
  END IF;
  IF com IS NOT NULL THEN
    EXECUTE format('COMMENT ON MATERIALIZED VIEW public.investissement_fund_insurers_mv IS %L', com);
  END IF;

  FOR item IN SELECT * FROM jsonb_array_elements(saved) LOOP
    IF item->>'kind' = 'm' THEN
      EXECUTE format('CREATE MATERIALIZED VIEW public.%I AS %s WITH NO DATA',
                     item->>'nom', rtrim(replace(item->>'def', cat, eff), '; '));
      IF item->>'com' IS NOT NULL THEN
        EXECUTE format('COMMENT ON MATERIALIZED VIEW public.%I IS %L', item->>'nom', item->>'com');
      END IF;
    ELSE
      EXECUTE format('CREATE VIEW public.%I AS %s', item->>'nom', rtrim(replace(item->>'def', cat, eff), '; '));
      IF item->>'com' IS NOT NULL THEN
        EXECUTE format('COMMENT ON VIEW public.%I IS %L', item->>'nom', item->>'com');
      END IF;
    END IF;
    FOR idx IN SELECT jsonb_array_elements_text(item->'idx') LOOP EXECUTE idx; END LOOP;
  END LOOP;

  -- 3. La vue de fraîcheur lit directement le catalogue : même colonnes, autre source.
  EXECUTE format('CREATE OR REPLACE VIEW public.investissement_fund_freshness AS %s',
                 rtrim(replace(pg_get_viewdef('public.investissement_fund_freshness'::regclass), cat, eff), '; '));

  -- 4. Fonctions qui lisent le catalogue pour en déduire le référencement. Celles qui
  --    l'ENTRETIENNENT (purge des lignes périmées) gardent la table.
  FOR f IN
    SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname IN ('inv_refresh_per_refute')
  LOOP
    EXECUTE replace(pg_get_functiondef(f.oid), cat, eff);
  END LOOP;
END $$;
