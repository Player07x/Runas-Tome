/**
 * O capítulo no cofre é um par: o `.md` (o texto, em Markdown básico, que o Obsidian lê) e o auxiliar (a formatação
 * que o Markdown não tem). O frontmatter do `.md` diz qual é o auxiliar (`tome: <id>`); o arquivo fica em
 * `.runas/tome/<id>.json`, e quem lê e grava os arquivos é o Codex (aqui só entra e sai texto).
 *
 * O texto vem sempre do `.md`. Se ele mudou fora do Tome (no Obsidian, no Codex, num merge do git), o auxiliar é
 * reancorado e o que não se achou volta em `perdas`, para o Tome avisar.
 */
import { Fragment, type Node } from "prosemirror-model"
import {
  aplicarAuxiliar,
  blocoAux,
  formatacoes,
  FORMATO,
  reancorar,
  type Auxiliar,
  type BlocoAux,
  type Perda,
} from "./auxiliar"
import { lerEstilos } from "./estilos"
import { grade, mesclarTabelas } from "./tabelas"
import { escreverMarkdown } from "./markdown/escrever"
import { lerMarkdown, separarFrontmatter, type Fonte } from "./markdown/ler"
import { blocosDeTexto, hash, textoDoBloco } from "./texto"

export type Par = {
  /** O documento, com o `id` de cada bloco de texto. */
  doc: Node
  /** O `.md` como foi lido: ao salvar, os blocos que não mudaram voltam iguais. */
  fonte: Fonte
  aux: Auxiliar
  /** A formatação que não se achou porque o `.md` mudou fora do Tome. */
  perdas: Perda[]
  /** O `.md` mudou fora do Tome desde o último auxiliar. */
  reancorado: boolean
}

export type Salvo = { md: string; aux: string; doc: Node; fonte: Fonte }

/** Lê o texto de um auxiliar. Devolve null se não for um auxiliar desta versão (o par abre só com o `.md`). */
export function lerAuxiliar(texto: string): Auxiliar | null {
  try {
    const a = JSON.parse(texto) as Auxiliar
    if (a?.formato !== FORMATO || typeof a.md !== "string" || !Array.isArray(a.blocos)) return null
    if (!a.blocos.every(b => b && typeof b.id === "string" && typeof b.hash === "string" && typeof b.n === "number" && typeof b.palavras === "string")) return null
    return a
  } catch {
    return null
  }
}

/**
 * Escreve o auxiliar com um bloco por linha: o arquivo fica legível e um diff do git mostra só os blocos que mudaram.
 * As chaves saem sempre na mesma ordem, então o mesmo auxiliar dá sempre o mesmo texto.
 */
export function escreverAuxiliar(aux: Auxiliar): string {
  const { formato, md, blocos, ...extra } = aux
  const linhas = [`"formato": ${JSON.stringify(formato)}`, `"md": ${JSON.stringify(md)}`]
  for (const k of Object.keys(extra).sort()) linhas.push(`${JSON.stringify(k)}: ${JSON.stringify(extra[k])}`)
  const bs = blocos.map(b => "  " + JSON.stringify(b))
  linhas.push(`"blocos": [${bs.length ? "\n" + bs.join(",\n") + "\n" : ""}]`)
  return `{\n${linhas.join(",\n")}\n}\n`
}

/** Dá `id` aos blocos de texto sem um, ou com o mesmo de outro (ao dividir um parágrafo, a segunda parte ganha um novo). */
export function garantirIds(doc: Node): Node {
  const ids = blocosDeTexto(doc).map(b => b.attrs.id as string | null)
  let n = Math.max(0, ...ids.map(id => (id && /^b\d+$/.test(id) ? Number(id.slice(1)) : 0)))
  const vistos = new Set<string>()
  let mudou = false
  const andar = (no: Node): Node => {
    if (no.isTextblock) {
      let id = no.attrs.id as string | null
      if (id && !vistos.has(id)) { vistos.add(id); return no }
      id = `b${++n}`
      vistos.add(id)
      mudou = true
      return no.type.create({ ...no.attrs, id }, no.content, no.marks)
    }
    if (no.isLeaf) return no
    const filhos: Node[] = []
    let algum = false
    no.forEach(f => { const g = andar(f); if (g !== f) algum = true; filhos.push(g) })
    return algum ? no.copy(Fragment.fromArray(filhos)) : no
  }
  const novo = andar(doc)
  return mudou ? novo : doc
}

function aplicarEstilos(doc: Node, aux: Auxiliar): Node {
  if (!aux.tomeEstilos) return doc
  return doc.type.create({ ...doc.attrs, tomeEstilos: lerEstilos(aux.tomeEstilos) }, doc.content)
}

/** Abre um capítulo: o `.md` e, se houver, o texto do auxiliar. */
export function abrirPar(md: string, auxTexto?: string | null): Par {
  const { doc, fonte } = lerMarkdown(md)
  const anterior = auxTexto ? lerAuxiliar(auxTexto) : null
  const textos = blocosDeTexto(doc)
  if (!anterior) {
    // sem auxiliar: cada bloco ganha um id, e a formatação que veio do HTML do Codex vai para o auxiliar
    const comIds = garantirIds(doc)
    const aux: Auxiliar = { formato: FORMATO, md: hash(md), blocos: formatacoes(comIds).map(({ bloco, contem }) => blocoAux(bloco.attrs.id, bloco, contem)) }
    return { doc: comIds, fonte, aux, perdas: [], reancorado: false }
  }
  if (anterior.md === hash(md) && anterior.blocos.length === textos.length && anterior.blocos.every((b, i) => b.hash === hash(textoDoBloco(textos[i])))) {
    return { doc: aplicarEstilos(mesclarTabelas(aplicarAuxiliar(doc, anterior.blocos)), anterior), fonte, aux: anterior, perdas: [], reancorado: false }
  }
  const r = reancorar(anterior, doc)
  const aux = { ...r.aux, md: hash(md) }
  return { doc: aplicarEstilos(mesclarTabelas(aplicarAuxiliar(doc, aux.blocos)), aux), fonte, aux, perdas: r.perdas, reancorado: true }
}

/** Maior subsequência comum entre dois textos de blocos. */
function parear(a: string[], b: string[]): Map<number, number> {
  const n = a.length, m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out = new Map<number, number>()
  let i = 0, j = 0
  const ancoras: [number, number][] = []
  while (i < n && j < m) {
    if (a[i] === b[j]) { ancoras.push([i, j]); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++
    else j++
  }
  // entre dois blocos iguais, se sobrou o mesmo número de cada lado, eles são o mesmo bloco escrito diferente
  let pi = -1, pj = -1
  for (const [ai, aj] of [...ancoras, [n, m] as [number, number]]) {
    if (ai - pi === aj - pj) for (let k = 1; pi + k < ai; k++) out.set(pi + k, pj + k)
    if (ai < n) out.set(ai, aj)
    pi = ai; pj = aj
  }
  return out
}

/**
 * Salva o capítulo: o `.md` (com os blocos que não mudaram iguais ao original) e o texto do auxiliar. `anterior` é o
 * auxiliar aberto, para manter o que esta versão não conhece. Quem salva compara com os arquivos e só grava o que
 * mudou.
 */
export function salvarPar(doc: Node, fonte?: Fonte, anterior?: Auxiliar): Salvo {
  const comIds = garantirIds(doc)
  const md = escreverMarkdown(comIds, fonte)
  // O auxiliar segue os blocos de texto do `.md` salvo, lido de novo: o parágrafo vazio, que o Markdown não guarda,
  // fica de fora, e cada bloco guarda o texto como o `.md` o devolve.
  const relido = lerMarkdown(md)
  const salvos = blocosDeTexto(relido.doc).map(textoDoBloco)
  const meus = formatacoes(comIds)
  // As células vazias que o `.md` ganha no lugar das mescladas não são blocos do documento: ficam fora do pareamento,
  // senão uma célula vazia de verdade poderia trocar de lugar com uma delas.
  const enchimento = celulasDeEnchimento(comIds, relido.doc)
  const uteis = salvos.flatMap((_t, j) => enchimento.has(j) ? [] : [j])
  const par = parear(meus.map(f => textoDoBloco(f.bloco)), uteis.map(j => salvos[j]))
  const porSalvo = new Map<number, number>()
  for (const [i, j] of par) porSalvo.set(uteis[j], i)
  let n = Math.max(0, ...meus.map(f => Number(String(f.bloco.attrs.id).slice(1)) || 0))
  const blocos: BlocoAux[] = salvos.map((texto, j) => {
    const i = porSalvo.get(j)
    if (i === undefined) return blocoAux(`b${++n}`, relido.doc.type.schema.nodes.paragrafo.create(), [], texto)
    return blocoAux(meus[i].bloco.attrs.id, meus[i].bloco, meus[i].contem, texto)
  })
  const { formato: _f, md: _m, blocos: _b, ...extra } = anterior ?? ({} as Partial<Auxiliar>)
  const aux: Auxiliar = { ...extra, formato: FORMATO, md: hash(md), blocos }
  // Sem estilos no documento (por exemplo, depois de desfazer), os do auxiliar anterior não podem voltar.
  if (doc.attrs.tomeEstilos) aux.tomeEstilos = lerEstilos(doc.attrs.tomeEstilos)
  else delete aux.tomeEstilos
  return { md, aux: escreverAuxiliar(aux), doc: aplicarEstilos(mesclarTabelas(aplicarAuxiliar(relido.doc, blocos)), aux), fonte: relido.fonte }
}

/**
 * Os índices, entre os blocos de texto do `.md` relido, das células que só preenchem posições cobertas por uma
 * mesclada. As tabelas dos dois documentos estão na mesma ordem, e cada linha relida tem uma célula por coluna.
 */
function celulasDeEnchimento(doc: Node, relido: Node): Set<number> {
  const tabelas: Node[] = []
  doc.descendants(no => { if (no.type.name === "tabela") { tabelas.push(no); return false } return true })
  const fora = new Set<number>()
  if (!tabelas.every(t => grade(t).cobertas.size === 0)) {
    let indice = 0, t = 0
    relido.descendants(no => {
      if (no.type.name === "tabela") {
        const cobertas = tabelas[t++] ? grade(tabelas[t - 1]).cobertas : new Set<string>()
        no.forEach((linha, _o, r) => linha.forEach((celula, _p, c) => {
          celula.forEach(() => { if (cobertas.has(r + ":" + c)) fora.add(indice); indice++ })
        }))
        return false
      }
      if (no.isTextblock) { indice++; return false }
      return true
    })
  }
  return fora
}

// ---------- o vínculo no frontmatter ----------

const PROPRIEDADE = /^tome:[ \t]*["']?([A-Za-z0-9_-]+)["']?[ \t]*$/m

/** O id do auxiliar, pela propriedade `tome` do frontmatter. */
export function idDoAuxiliar(md: string): string | null {
  const { frontmatter } = separarFrontmatter(md.replace(/^﻿/, ""))
  return PROPRIEDADE.exec(frontmatter)?.[1] ?? null
}

/** Põe (ou troca) a propriedade `tome` no frontmatter, mexendo só nessa linha. Cria o frontmatter se não houver. */
export function vincularAuxiliar(md: string, id: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`id de auxiliar inválido: ${id}`)
  const bom = md.startsWith("﻿") ? "﻿" : ""
  const corpo = bom ? md.slice(1) : md
  const eol = /\r\n/.test(corpo) && !/(^|[^\r])\n/.test(corpo) ? "\r\n" : "\n"
  const { frontmatter, corpo: resto } = separarFrontmatter(eol === "\r\n" ? corpo.replace(/\r\n/g, "\n") : corpo)
  const linha = `tome: ${id}`
  let fm: string
  if (!frontmatter) fm = `---\n${linha}\n---\n`
  else if (PROPRIEDADE.test(frontmatter)) fm = frontmatter.replace(PROPRIEDADE, linha)
  else fm = frontmatter.replace(/\n---[ \t]*(\n?)$/, `\n${linha}\n---$1`)
  const texto = fm + resto
  return bom + (eol === "\r\n" ? texto.replace(/\n/g, "\r\n") : texto)
}
