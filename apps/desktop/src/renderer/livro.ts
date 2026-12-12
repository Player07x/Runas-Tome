/** O livro aberto na janela: os capítulos do `.tom`, os títulos de cada um e as imagens. Sem React e sem Electron. */
import { abrirPar, caminhoSeguro, novoIdDoAuxiliar, vincularAuxiliar, type CapituloTom, type Tom, type TomeAppProps } from "@runas/tome"

export type Titulo = { texto: string; nivel: number }

const chave = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR")

export function livroNovo(): Tom {
  return { livro: {}, capitulos: [capitulo("Capítulo 1", [])], imagens: new Map(), fontes: new Map(), outros: new Map() }
}

function capitulo(nome: string, outros: CapituloTom[]): CapituloTom {
  const id = novoIdDoAuxiliar(id => outros.some(c => c.id === id))
  return { id, nome, md: vincularAuxiliar(`# ${nome}\n`, id), aux: null }
}

/** Um capítulo novo no fim do livro, com um nome que nenhum outro tem. */
export function novoCapitulo(tom: Tom): CapituloTom {
  const usados = new Set(tom.capitulos.map(c => chave(c.nome)))
  let n = tom.capitulos.length + 1
  while (usados.has(chave(`Capítulo ${n}`))) n++
  return capitulo(`Capítulo ${n}`, tom.capitulos)
}

/** O nome do capítulo vira o nome do arquivo quando o livro volta ao cofre: tem de ser um caminho seguro e único. */
export function problemaNoNome(tom: Tom, nome: string, id: string): string | null {
  const limpo = nome.trim()
  if (!limpo) return "Dê um nome ao capítulo."
  if (!caminhoSeguro(limpo) || /[*?"<>|]/.test(limpo)) return "O nome não pode ter \\ : * ? \" < > | nem começar ou terminar com espaço."
  if (tom.capitulos.some(c => c.id !== id && chave(c.nome) === chave(limpo))) return "Já existe um capítulo com esse nome."
  return null
}

export function mover<T>(lista: readonly T[], de: number, para: number): T[] {
  const nova = [...lista]
  const [item] = nova.splice(de, 1)
  nova.splice(Math.max(0, Math.min(nova.length, para)), 0, item)
  return nova
}

const cacheTitulos = new WeakMap<CapituloTom, Titulo[]>()

/** Os títulos do capítulo, na ordem. Um auxiliar que não abre não impede de listar os títulos do texto. */
export function titulosDoCapitulo(c: CapituloTom): Titulo[] {
  const pronto = cacheTitulos.get(c)
  if (pronto) return pronto
  let doc
  try { doc = abrirPar(c.md, c.aux).doc } catch { doc = abrirPar(c.md).doc }
  const titulos: Titulo[] = []
  doc.descendants(no => {
    if (no.type.name === "titulo") {
      const texto = no.textContent.trim()
      if (texto) titulos.push({ texto, nivel: Number(no.attrs.nivel) || 1 })
      return false
    }
    return !no.isTextblock
  })
  cacheTitulos.set(c, titulos)
  return titulos
}

/** `nome`: o texto que vira link (o título, ou o título sem o artigo do começo). */
export type Destino = { indice: number; titulo: string; nome: string }

const ARTIGO = /^(?:o|a|os|as|um|uma|uns|umas)\s+(?=\S)/iu

/**
 * Para onde cada nome leva. O título vale também sem o artigo do começo ("A Forja de Brokk" liga "na Forja de Brokk").
 * Um nome repetido leva ao título do capítulo aberto, se houver; senão, ao primeiro do livro. O título inteiro ganha
 * de um nome que só é igual sem o artigo.
 */
export function destinosDoLivro(capitulos: readonly CapituloTom[], atual: number): Map<string, Destino> {
  const mapa = new Map<string, Destino>()
  const ordem = [atual, ...capitulos.keys()].filter((i, k, todos) => i >= 0 && i < capitulos.length && todos.indexOf(i) === k)
  const curtos: [string, Destino][] = []
  for (const indice of ordem) {
    for (const t of titulosDoCapitulo(capitulos[indice])) {
      const k = chave(t.texto)
      if (!mapa.has(k)) mapa.set(k, { indice, titulo: t.texto, nome: t.texto })
      const sem = t.texto.replace(ARTIGO, "")
      if (sem !== t.texto && sem.length >= 3) curtos.push([chave(sem), { indice, titulo: t.texto, nome: sem }])
    }
  }
  for (const [k, d] of curtos) if (!mapa.has(k)) mapa.set(k, d)
  return mapa
}

export const chaveDoDestino = chave

const TIPOS: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml",
}

type Resolver = NonNullable<TomeAppProps["resolverImagem"]>

/** As imagens de `imagens/` do `.tom`, em URLs Blob. O caminho do texto pode vir com ou sem `imagens/`, ou só o nome. */
export function resolverImagens(imagens: ReadonlyMap<string, Uint8Array>): { resolver: Resolver; liberar: () => void } {
  const urls = new Map<string, string>()
  const porNome = new Map<string, string>()
  for (const caminho of imagens.keys()) {
    const nome = caminho.split("/").pop()!.toLowerCase()
    if (!porNome.has(nome)) porNome.set(nome, caminho)
  }
  const resolver: Resolver = src => {
    const limpo = decodeURI(src).replace(/^\.?\//, "").replace(/^imagens\//, "")
    const caminho = imagens.has(limpo) ? limpo : porNome.get(limpo.split("/").pop()!.toLowerCase())
    if (!caminho) return undefined
    let url = urls.get(caminho)
    if (!url) {
      const tipo = TIPOS[caminho.split(".").pop()!.toLowerCase()]
      if (!tipo) return undefined
      url = URL.createObjectURL(new Blob([imagens.get(caminho)! as Uint8Array<ArrayBuffer>], { type: tipo }))
      urls.set(caminho, url)
    }
    return { url }
  }
  return { resolver, liberar: () => { for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear() } }
}
