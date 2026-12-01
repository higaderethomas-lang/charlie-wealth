import { redirect } from "next/navigation";

// La racine ouvre directement le premier onglet : trouver le bon support.
export default function RootPage() {
  redirect("/recherche");
}
