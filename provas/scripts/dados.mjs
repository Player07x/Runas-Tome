// Copia o texto dos livros do cofre para provas/dados/ (fora do git: o texto é privado).
// Uso: COFRE=/caminho/do/cofre npm run dados
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises"
import { join, relative } from "node:path"

const cofre = process.env.COFRE
if (!cofre) {
  console.error("Diga onde está o cofre: COFRE=/caminho/do/cofre npm run dados")
  process.exit(1)
}
const raiz = join(cofre, "Livros")
const saida = new URL("../dados/", import.meta.url)

async function* mds(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue
    const p = join(dir, e.name)
    if (e.isDirectory()) yield* mds(p)
    else if (e.name.endsWith(".md")) yield p
  }
}

const livros = []
for await (const p of mds(raiz)) {
  const rel = relative(raiz, p)
  livros.push({ livro: rel.split("/")[0], arquivo: rel, md: (await readFile(p, "utf8")).normalize("NFC") })
}
livros.sort((a, b) => a.arquivo.localeCompare(b.arquivo, "pt-BR"))
await mkdir(saida, { recursive: true })
await writeFile(new URL("livros.json", saida), JSON.stringify(livros))
console.log(`${livros.length} arquivos de ${new Set(livros.map(l => l.livro)).size} livros em provas/dados/livros.json`)
