import { describe, expect, it } from "vitest"

/**
 * As pastas do pacote têm fronteiras (AGENTS.md, regra 1). O núcleo é TypeScript puro: roda no Node, no navegador e
 * na sincronização do Codex. As páginas usam o DOM, mas não o React. O editor é o único que usa o React.
 */
const arquivos = import.meta.glob<string>(["./**/*.ts", "./**/*.tsx", "!./**/*.test.ts", "!./**/*.test.tsx"], { query: "?raw", import: "default", eager: true })

const REGRAS: { pasta: string; proibido: RegExp[]; motivo: string }[] = [
  { pasta: "./nucleo/", proibido: [/from "react/, /from "prosemirror-view"/, /from "\.\.\/(paginas|editor|exportar)/, /\b(document|window|navigator)\./], motivo: "o núcleo é TypeScript puro, sem DOM e sem React" },
  { pasta: "./paginas/", proibido: [/from "react/, /from "\.\.\/(editor|exportar)/], motivo: "as páginas não usam o React nem o editor" },
  { pasta: "./exportar/", proibido: [/from "react/, /from "\.\.\/editor/], motivo: "exportar trabalha sobre as páginas compostas, sem o editor" },
]

describe("fronteiras entre as pastas", () => {
  for (const regra of REGRAS) {
    it(`${regra.pasta}: ${regra.motivo}`, () => {
      const erros = Object.entries(arquivos)
        .filter(([caminho]) => caminho.startsWith(regra.pasta))
        .flatMap(([caminho, codigo]) => regra.proibido.filter(re => re.test(codigo)).map(re => `${caminho}: ${re}`))
      expect(erros).toEqual([])
    })
  }
})
