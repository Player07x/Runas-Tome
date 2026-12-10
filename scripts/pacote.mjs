// Empacota @runas/tome para a Release do GitHub: o .tgz (o mesmo formato do npm), o SHA-256 ao lado e as notas da
// versão com o endereço e o hash que o Runas-Codex põe no package-lock.json. Roda depois do build (npm run pacote).
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"

const raiz = new URL("../", import.meta.url)
const pacote = JSON.parse(await readFile(new URL("packages/tome/package.json", raiz), "utf8"))
const versao = pacote.version

// Quem instala o Tome não roda script nenhum (regra 6 do AGENTS.md).
const proibidos = ["preinstall", "install", "postinstall", "prepare", "prepack", "postpack"].filter(s => pacote.scripts?.[s])
if (proibidos.length) throw new Error(`O pacote não pode ter scripts de instalação: ${proibidos.join(", ")}`)

const saida = new URL("pacote/", raiz)
await rm(saida, { recursive: true, force: true })
await mkdir(saida, { recursive: true })
const npm = process.platform === "win32" ? "npm.cmd" : "npm"
const [info] = JSON.parse(execFileSync(npm, ["pack", "-w", "@runas/tome", "--pack-destination", "pacote", "--json"], { cwd: raiz, encoding: "utf8" }))

// Só o que o app precisa: o código pronto, os tipos, o CSS, a licença e o README.
const fora = info.files.map(f => f.path).filter(p => !/^(dist\/|package\.json$|README\.md$|LICENSE$)/.test(p))
if (fora.length) throw new Error(`Arquivos que não deviam estar no pacote: ${fora.join(", ")}`)
if (!info.files.some(f => f.path === "dist/tome.js") || !info.files.some(f => f.path === "dist/tome.css")) throw new Error("Falta o build em dist/")

const bytes = await readFile(new URL(info.filename, saida))
const sha256 = createHash("sha256").update(bytes).digest("hex")
const integridade = "sha512-" + createHash("sha512").update(bytes).digest("base64")
const endereco = `https://github.com/Player07x/Runas-Tome/releases/download/v${versao}/${info.filename}`
await writeFile(new URL(`${info.filename}.sha256`, saida), `${sha256}  ${info.filename}\n`)

const notas = await readFile(new URL(`docs/versoes/${versao}.md`, raiz), "utf8").catch(() => {
  throw new Error(`Escreva as notas da versão em docs/versoes/${versao}.md antes de empacotar`)
})
await writeFile(new URL("notas.md", saida), `${notas.trim()}

## Instalar no Runas-Codex

Em \`app/package.json\` do Codex:

\`\`\`json
"@runas/tome": "${endereco}"
\`\`\`

O \`npm install\` guarda no \`package-lock.json\` o hash abaixo; se o arquivo da Release mudar, a instalação falha.

- SHA-256: \`${sha256}\`
- Integridade (npm): \`${integridade}\`
`)
console.log(JSON.stringify({ arquivo: `pacote/${info.filename}`, bytes: bytes.length, arquivos: info.files.length, sha256, integridade, endereco }, null, 1))
