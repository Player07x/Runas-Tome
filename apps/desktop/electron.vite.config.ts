import { resolve } from "node:path"
import react from "@vitejs/plugin-react"
import { defineConfig, externalizeDepsPlugin } from "electron-vite"
import type { Plugin } from "vite"

// O app usa o pacote do Tome pelo código-fonte do próprio repositório: o que sai no app é o que está nesta branch.
const fonte = resolve(__dirname, "../../packages/tome/src")
const apelidos = [
  { find: /^@runas\/tome\/estilo\.css$/, replacement: resolve(fonte, "editor/tome.css") },
  { find: /^@runas\/tome$/, replacement: resolve(fonte, "index.ts") },
  { find: /^@tome-fonte\//, replacement: fonte + "/" },
]

/**
 * Política de conteúdo só no build (em desenvolvimento o Vite precisa do websocket): nada de rede, scripts só do app.
 * O estilo em linha é o das peças de linha que o motor posiciona.
 */
const POLITICA = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
function politica(): Plugin {
  return {
    name: "runas-tome-csp",
    apply: "build",
    transformIndexHtml: (html: string) => html.replace("<head>", `<head>\n  <meta http-equiv="Content-Security-Policy" content="${POLITICA}">`),
  }
}

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin({ exclude: ["fflate"] })], resolve: { alias: apelidos } },
  preload: { plugins: [externalizeDepsPlugin()] },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    plugins: [react(), politica()],
    resolve: { alias: apelidos },
    build: { outDir: resolve(__dirname, "out/renderer"), rollupOptions: { input: resolve(__dirname, "src/renderer/index.html") } },
  },
})
