// Le build NAVIGATEUR de mammoth (importé dynamiquement par profileImport.ts pour
// lire les .docx côté client) n'expose pas de sous-chemin typé — il partage la même
// API que le point d'entrée principal, déjà typé. On réexporte ce type (export =,
// comme le module principal).
declare module "mammoth/mammoth.browser" {
  import mammoth = require("mammoth");
  export = mammoth;
}
