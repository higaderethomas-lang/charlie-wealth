-- Source des valeurs liquidatives importées par le CGP (fichier d'historique).
INSERT INTO investissement_fund_price_sources (id, code) VALUES (10, 'import') ON CONFLICT DO NOTHING;
