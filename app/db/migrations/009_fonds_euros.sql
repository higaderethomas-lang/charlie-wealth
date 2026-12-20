-- Les supports en euro des fichiers déposés avant leur reconnaissance portent le type
-- « support en euro » et aucune classe d'actifs : le moteur d'allocation ne les voyait
-- pas, et la part de fonds euros du profil partait en actions et obligations.
UPDATE investissement_funds
   SET product_type = 'fonds_euros',
       asset_class_broad = COALESCE(asset_class_broad, 'fonds_euros'),
       category_normalized = COALESCE(category_normalized, 'Fonds Euros')
 WHERE product_type ~* '^supports? en euros?$';
