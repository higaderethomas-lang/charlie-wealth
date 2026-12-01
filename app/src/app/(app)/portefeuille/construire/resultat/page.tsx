import { redirect } from "next/navigation";

// Ancien emplacement du portefeuille construit, conservé en redirection pour les
// liens et signets existants (cf. /portefeuille/construire).
export default function ConstruireResultatPage() {
  redirect("/portefeuille/resultat");
}
