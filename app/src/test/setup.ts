import '@testing-library/jest-dom'
import { beforeEach } from 'vitest'

// Les cookies repartent à zéro entre deux cas, comme le stockage.
//
// 🛑 SANS ÇA, UN TEST EN CONTAMINE UN AUTRE. Depuis que la mémoire de contact voyage
// aussi par cookie (cf. lib/contactCookie), un cas qui remplit le formulaire laisse
// `charlie_contact` derrière lui : le cas suivant croit avoir affaire à un inconnu et
// n'ouvre plus la fenêtre qu'il attendait. Un `localStorage.clear()` dans un `beforeEach`
// ne suffit plus à faire table rase, et l'oubli se manifeste par un échec dans un AUTRE
// fichier que celui qu'on écrit.
beforeEach(() => {
  if (typeof document === "undefined") return
  for (const c of document.cookie.split(";")) {
    const nom = c.split("=")[0]?.trim()
    if (nom) document.cookie = `${nom}=; Max-Age=0; Path=/`
  }
})

// jsdom ne supporte pas scrollIntoView (absent en environnement node, ex. tests PDF)
if (typeof window !== "undefined") {
  window.HTMLElement.prototype.scrollIntoView = () => {}
}

// Sous Node 26, jsdom n'expose plus localStorage : tous les tests qui stockent
// (profil client, cabinet, historique de consultation…) plantaient sur
// « Cannot read properties of undefined ». Petit polyfill mémoire, remis à
// zéro par fichier de test (chaque worker a son propre environnement).
if (typeof window !== "undefined" && typeof window.localStorage === "undefined") {
  const store = new Map<string, string>()
  const localStoragePolyfill: Storage = {
    getItem: (k: string) => store.get(String(k)) ?? null,
    setItem: (k: string, v: string) => { store.set(String(k), String(v)) },
    removeItem: (k: string) => { store.delete(String(k)) },
    clear: () => { store.clear() },
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size },
  }
  Object.defineProperty(window, "localStorage", { value: localStoragePolyfill, configurable: true })
  Object.defineProperty(globalThis, "localStorage", { value: localStoragePolyfill, configurable: true })
}
