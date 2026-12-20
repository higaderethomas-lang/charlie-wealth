-- La vue d'éligibilité effective prend le préfixe `investissement_` de toutes les
-- tables du projet. Une base qui a joué une version antérieure de la migration 005
-- porte encore l'ancien nom : on la renomme (les vues qui en dépendent la suivent),
-- et la fonction qui la lit par son nom est réécrite. Sans effet sur une base neuve.
DO $$
DECLARE
  def text;
BEGIN
  IF to_regclass('public.eligibilite_effective') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.eligibilite_effective RENAME TO investissement_eligibilite_effective';
    SELECT pg_get_functiondef('public.inv_refresh_per_refute'::regproc) INTO def;
    IF def !~ 'investissement_eligibilite_effective' THEN
      EXECUTE replace(def, 'eligibilite_effective', 'investissement_eligibilite_effective');
    END IF;
  END IF;
END $$;
