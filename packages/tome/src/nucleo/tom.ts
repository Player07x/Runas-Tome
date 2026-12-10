/**
 * O arquivo `.tom`: o livro inteiro num arquivo compactado (zip, como o `.docx` e o `.epub`), para o app Tome sozinho e
 * para levar um livro para fora do cofre. Dentro vão os mesmos pedaços do cofre:
 *
 *     mimetype              application/vnd.runas.tome, o primeiro e sem compactar, como no EPUB e no ODF
 *     tome.json             o livro: o formato, os capítulos na ordem e o que mais o livro guardar (páginas, estilos)
 *     capitulos/<id>.md     o texto, o mesmo `.md` do cofre
 *     capitulos/<id>.json   o auxiliar do capítulo, se houver
 *     imagens/…, fontes/…   os arquivos que o livro usa
 *
 * Passar do cofre para o `.tom` e de volta não muda nenhum byte do `.md` nem do auxiliar. O mesmo livro dá sempre o
 * mesmo `.tom`, byte a byte (a data dos arquivos é fixa), para o git e a sincronização não verem mudança onde não há.
 *
 * Ler um `.tom` é abrir um arquivo de fora: o tamanho descompactado e o número de arquivos têm limite (um zip pequeno
 * pode se expandir em gigabytes), e nenhum caminho pode sair da pasta do livro.
 */
import { unzipSync, zipSync, type Zippable } from "fflate"

export const MIMETYPE = "application/vnd.runas.tome"
export const FORMATO_TOM = "tome/1"

export type CapituloTom = {
  /** O id do auxiliar (a propriedade `tome` do `.md`): dá o nome dos arquivos dentro do `.tom`. */
  id: string
  /** O caminho do capítulo dentro da pasta do livro, sem o `.md` (`3. A Forja de Brokk`, `Parte I/1. Os Nove Mundos`). */
  nome: string
  md: string
  /** O texto do auxiliar, ou null se o capítulo ainda não tem. */
  aux: string | null
}

export type Tom = {
  /** O resto do `tome.json`: o que o livro guarda além dos capítulos. Chaves desconhecidas voltam como estão. */
  livro: Record<string, unknown>
  capitulos: CapituloTom[]
  /** Caminho dentro de `imagens/` → bytes. */
  imagens: Map<string, Uint8Array>
  /** Caminho dentro de `fontes/` → bytes. */
  fontes: Map<string, Uint8Array>
  /** Arquivos que esta versão não conhece, pelo caminho completo. Voltam como estão. */
  outros: Map<string, Uint8Array>
}

export type Limites = {
  /** Soma dos tamanhos descompactados, em bytes. */
  bytes: number
  arquivos: number
}

/** 512 MB e 20.000 arquivos: um livro com muitas imagens cabe com folga; um zip-bomba, não. */
export const LIMITES: Limites = { bytes: 512 * 1024 * 1024, arquivos: 20_000 }

const ID = /^[A-Za-z0-9_-]+$/
/** A data fixa dos arquivos dentro do zip, no horário local (o zip guarda a data sem fuso). */
const DATA = new Date(1980, 0, 1)
/** Formatos que já vêm compactados: compactar de novo só gasta tempo. */
const JA_COMPACTADO = /\.(png|jpe?g|webp|gif|avif|woff2?)$/i

const codificar = (s: string) => new TextEncoder().encode(s)
/** Sem tirar o BOM (o TextDecoder tira por padrão) e sem aceitar bytes que não são UTF-8. */
const decodificar = (b: Uint8Array, onde: string) => {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b)
  } catch {
    throw new Error(`${onde} não é texto UTF-8`)
  }
}

/**
 * Um caminho relativo que não sai da pasta: partes separadas por `/`, sem `.` nem `..`, sem `\`, sem `:` (letra de
 * unidade do Windows e fluxos do NTFS), sem caracteres de controle e sem parte vazia.
 */
export function caminhoSeguro(caminho: string): boolean {
  // `__proto__` viraria o protótipo do objeto que o fflate devolve, e o arquivo sumiria
  if (!caminho || caminho.length > 1024 || caminho === "__proto__") return false
  return caminho.split("/").every(p => p !== "" && p !== "." && p !== ".." && !/[\\:\u0000-\u001f\u007f]/.test(p) && p.trim() === p)
}

function conferirCapitulos(capitulos: { id: string; nome: string }[]) {
  const ids = new Set<string>(), nomes = new Set<string>()
  for (const c of capitulos) {
    if (!ID.test(c.id)) throw new Error(`id de capítulo inválido: ${JSON.stringify(c.id)}`)
    if (!caminhoSeguro(c.nome)) throw new Error(`nome de capítulo inválido: ${JSON.stringify(c.nome)}`)
    if (ids.has(c.id)) throw new Error(`dois capítulos com o id ${c.id}`)
    if (nomes.has(c.nome)) throw new Error(`dois capítulos com o nome ${JSON.stringify(c.nome)}`)
    ids.add(c.id)
    nomes.add(c.nome)
  }
}

/** Monta o `.tom`. O mesmo livro dá sempre os mesmos bytes. */
export function escreverTom(tom: Tom): Uint8Array {
  conferirCapitulos(tom.capitulos)
  const { formato: _f, capitulos: _c, ...livro } = tom.livro
  const indice = { formato: FORMATO_TOM, capitulos: tom.capitulos.map(c => ({ id: c.id, nome: c.nome })), ...livro }
  const z: Zippable = {}
  const por = (caminho: string, dados: Uint8Array, compactar = !JA_COMPACTADO.test(caminho)) => {
    if (!caminhoSeguro(caminho)) throw new Error(`caminho inválido no .tom: ${JSON.stringify(caminho)}`)
    if (caminho in z) throw new Error(`dois arquivos em ${caminho}`)
    z[caminho] = [dados, { level: compactar ? 6 : 0, mtime: DATA }]
  }
  por("mimetype", codificar(MIMETYPE), false)
  por("tome.json", codificar(JSON.stringify(indice, null, 2) + "\n"))
  for (const c of tom.capitulos) {
    por(`capitulos/${c.id}.md`, codificar(c.md))
    if (c.aux !== null) por(`capitulos/${c.id}.json`, codificar(c.aux))
  }
  const ordenados = (m: Map<string, Uint8Array>) => [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  for (const [nome, dados] of ordenados(tom.imagens)) por(`imagens/${nome}`, dados)
  for (const [nome, dados] of ordenados(tom.fontes)) por(`fontes/${nome}`, dados)
  for (const [nome, dados] of ordenados(tom.outros)) {
    // um capítulo que não está no tome.json pode ficar em outros; imagens e fontes têm o lugar delas
    if (nome === "mimetype" || nome === "tome.json" || /^(imagens|fontes)\//.test(nome)) throw new Error(`${nome} não pode ir em outros`)
    por(nome, dados)
  }
  return zipSync(z)
}

/** Abre um `.tom`. Erra se o arquivo não for um `.tom` desta versão, se passar dos limites ou se um caminho sair da pasta. */
export function lerTom(bytes: Uint8Array, limites: Limites = LIMITES): Tom {
  let total = 0, n = 0
  const vistos = new Set<string>()
  let arquivos: Record<string, Uint8Array>
  try {
    arquivos = unzipSync(bytes, {
      // o filtro vê o tamanho de cada arquivo antes de descompactar: os limites valem antes de gastar memória
      filter: f => {
        total += f.originalSize
        n++
        if (n > limites.arquivos) throw new LimiteTom(`o .tom tem mais de ${limites.arquivos} arquivos`)
        if (total > limites.bytes) throw new LimiteTom(`o .tom descompactado passa de ${Math.round(limites.bytes / 1024 / 1024)} MB`)
        if (f.name.endsWith("/") && f.originalSize === 0) return false // pasta
        if (!caminhoSeguro(f.name)) throw new LimiteTom(`caminho inválido no .tom: ${JSON.stringify(f.name)}`)
        if (vistos.has(f.name)) throw new LimiteTom(`dois arquivos em ${f.name}`)
        vistos.add(f.name)
        return true
      },
    })
  } catch (e) {
    if (e instanceof LimiteTom) throw new Error(e.message)
    throw new Error("o arquivo não é um .tom (não abre como zip)")
  }
  const tirar = (caminho: string) => {
    const dados = arquivos[caminho]
    delete arquivos[caminho]
    return dados
  }
  const mimetype = tirar("mimetype")
  if (!mimetype || decodificar(mimetype, "mimetype").trim() !== MIMETYPE) throw new Error("o arquivo não é um .tom (falta o mimetype)")
  const bruto = tirar("tome.json")
  if (!bruto) throw new Error("o .tom não tem tome.json")
  let indice: unknown
  try {
    indice = JSON.parse(decodificar(bruto, "tome.json"))
  } catch (e) {
    throw new Error(e instanceof Error && e.message.includes("UTF-8") ? e.message : "o tome.json não é JSON")
  }
  if (!indice || typeof indice !== "object" || Array.isArray(indice)) throw new Error("o tome.json não é um objeto")
  const { formato, capitulos: lista, ...livro } = indice as Record<string, unknown>
  if (formato !== FORMATO_TOM) throw new Error(`formato do .tom desconhecido: ${JSON.stringify(formato)} (esta versão lê ${FORMATO_TOM})`)
  if (!Array.isArray(lista) || lista.some(c => !c || typeof c !== "object" || typeof c.id !== "string" || typeof c.nome !== "string")) {
    throw new Error("o tome.json não tem a lista de capítulos")
  }
  const indiceCapitulos = lista as { id: string; nome: string }[]
  conferirCapitulos(indiceCapitulos)
  const capitulos = indiceCapitulos.map(({ id, nome }) => {
    const md = tirar(`capitulos/${id}.md`)
    if (!md) throw new Error(`falta o texto do capítulo ${JSON.stringify(nome)} (capitulos/${id}.md)`)
    const aux = tirar(`capitulos/${id}.json`)
    return { id, nome, md: decodificar(md, `capitulos/${id}.md`), aux: aux ? decodificar(aux, `capitulos/${id}.json`) : null }
  })
  const imagens = new Map<string, Uint8Array>(), fontes = new Map<string, Uint8Array>(), outros = new Map<string, Uint8Array>()
  for (const [caminho, dados] of Object.entries(arquivos)) {
    if (caminho.startsWith("imagens/")) imagens.set(caminho.slice(8), dados)
    else if (caminho.startsWith("fontes/")) fontes.set(caminho.slice(7), dados)
    else outros.set(caminho, dados)
  }
  return { livro, capitulos, imagens, fontes, outros }
}

class LimiteTom extends Error {}
