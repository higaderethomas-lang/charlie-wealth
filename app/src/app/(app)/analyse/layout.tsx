import { AnalyseExistantProvider } from "@/components/existant/AnalyseExistantContext";

// Le contexte de l'analyse est partagé par le dépôt des relevés et le résultat :
// il survit au passage de l'un à l'autre (et au rechargement, par sessionStorage).
export default function AnalyseLayout({ children }: { children: React.ReactNode }) {
  return <AnalyseExistantProvider>{children}</AnalyseExistantProvider>;
}
