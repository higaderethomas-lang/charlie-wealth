-- Les fonds déposés depuis l'export « CSV Complet » portent désormais la source
-- « charlie ». Les bases installées avant gardaient l'ancien nom de source : on le
-- remplace, dans la colonne de source et dans la provenance champ par champ.
UPDATE investissement_funds
   SET data_source = 'charlie'
 WHERE data_source LIKE 'quant%';

UPDATE investissement_funds
   SET field_sources = regexp_replace(field_sources::text, '"source": ?"quant[a-z]*"', '"source": "charlie"', 'g')::jsonb
 WHERE field_sources::text ~ '"source": ?"quant';

-- Adresses des pages d'où le catalogue a été relevé : le nom du site ne s'affiche
-- nulle part, il est remplacé lui aussi.
UPDATE investissement_av_lux_eligibility
   SET source_url = 'CHARLIE'
 WHERE source_url ~* '^https?://[^/]*quant';

-- Conditions des contrats : la mention de la source dans les textes libres.
DO $$
DECLARE col text;
BEGIN
  FOR col IN
    SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'investissement_av_contract_terms'
       AND data_type IN ('text', 'character varying')
  LOOP
    EXECUTE format(
      'UPDATE investissement_av_contract_terms SET %1$I = regexp_replace(%1$I, %2$L, %3$L, %4$L) WHERE %1$I ~ %2$L',
      col, '\(Quant[a-z]+, comparateurs\)', '(CHARLIE, comparateurs)', 'g');
  END LOOP;
END $$;
