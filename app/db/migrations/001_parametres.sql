-- Réglages locaux du CGP (clé IA, etc.) : une valeur JSON par clé.
CREATE TABLE IF NOT EXISTS parametres (
  cle        text PRIMARY KEY,
  valeur     jsonb NOT NULL,
  modifie_le timestamptz NOT NULL DEFAULT now()
);
