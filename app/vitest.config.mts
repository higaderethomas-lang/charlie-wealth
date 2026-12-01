// Extension `.mts` volontaire : ce fichier est écrit en ESM (`import` / `export
// default`). En `.ts`, Vite le chargeait via son loader CommonJS et prévenait à
// chaque run que `configLoader: 'native'` deviendrait le défaut d'une majeure
// future — le jour de cette montée, la suite de tests n'aurait plus démarré.
// `__dirname` n'existe pas en ESM : l'alias passe par `import.meta.url`.
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
