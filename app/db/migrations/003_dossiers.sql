-- Dossiers clients : le travail d'un client (profil, cahier des charges,
-- portefeuille, analyse de l'existant), enregistré sous son nom pour être rouvert.
-- `contenu` est un instantané opaque des clés de travail de l'écran
-- ({ local: {clé: valeur}, session: {clé: valeur} }), cf. lib/dossierTravail.
CREATE TABLE IF NOT EXISTS dossiers (
  id         text PRIMARY KEY,
  nom        text NOT NULL CHECK (length(btrim(nom)) > 0),
  contenu    jsonb NOT NULL DEFAULT '{}'::jsonb,
  cree_le    timestamptz NOT NULL DEFAULT now(),
  modifie_le timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS i_dossiers_modifie ON dossiers (modifie_le DESC);
