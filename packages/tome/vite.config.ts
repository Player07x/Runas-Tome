import { defineConfig } from "vite"

// O pacote é uma biblioteca: um arquivo ESM (dist/tome.js) e o CSS à parte (dist/tome.css), sem minificar, para quem
// instala poder ler o que roda. O React vem do app que abre o Tome (Runas-Codex ou o app sozinho), nunca de dentro.
export default defineConfig({
  build: {
    lib: { entry: "src/entrada.ts", formats: ["es"], fileName: () => "tome.js", cssFileName: "tome" },
    rollupOptions: { external: [/^react($|\/)/, /^react-dom($|\/)/] },
    target: "es2023",
    minify: false,
    sourcemap: false,
    emptyOutDir: true,
  },
})
