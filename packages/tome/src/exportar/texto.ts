import type { Node } from "prosemirror-model"
import { Transform } from "prosemirror-transform"
import { esquema } from "../nucleo/esquema"
import { escreverMarkdown } from "../nucleo/markdown/escrever"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { abrirPar } from "../nucleo/par"
import type { CampoFicha } from "../nucleo/fichas"
import type { CapituloParaExportar } from "./docx"
import { inclusaoSozinha } from "./html"

/**
 * Markdown e texto puro (fase 6): o livro inteiro num arquivo só, para levar a outro programa. O Markdown é o básico
 * (CommonMark com tabelas e notas), sem o que só o auxiliar guarda (estilos, cores, a página); o texto puro leva só
 * as palavras, com os títulos sublinhados, as listas e as notas no fim de cada capítulo.
 */

export type OpcoesTexto = {
  /** O Markdown de uma nota incluída (`![[Nota]]` sozinho na linha); sem ele, sai o nome da nota. */
  inclusao?: (alvo: string) => string | null | undefined
}
export type OpcoesMarkdown = OpcoesTexto & {
  /** Os links do cofre (`[[Nota|texto]]`): só o texto, para qualquer programa (o padrão), ou como estão, para o Obsidian. */
  linksDoCofre?: "texto" | "manter"
}

const PROFUNDIDADE_INCLUSAO = 3
const IMAGEM = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i
const normal = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR")

/** Os textos das referências cruzadas: `#Título` dá o título; `#^bloco`, o título de antes do bloco. */
function destinos(doc: Node): Map<string, string> {
  const mapa = new Map<string, string>()
  let ultimo = ""
  doc.descendants(no => {
    if (no.type.name === "titulo") { ultimo = no.textContent; mapa.set("#" + normal(no.textContent), no.textContent) }
    if (typeof no.attrs.ancora === "string" && no.attrs.ancora) mapa.set("#^" + no.attrs.ancora, no.type.name === "titulo" ? no.textContent : ultimo || no.attrs.ancora)
    return no.isBlock
  })
  return mapa
}
function textoDaReferencia(alvo: string, mapa: Map<string, string>): string {
  if (alvo.startsWith("#^")) return mapa.get(alvo) ?? alvo.slice(2)
  const titulo = alvo.slice(alvo.startsWith("#") ? 1 : 0).split("#").at(-1) ?? ""
  return mapa.get("#" + normal(titulo)) ?? titulo
}

type Titulo = { nivel: number; texto: string }

/** Os títulos do livro inteiro, fora das notas (para o sumário). */
function titulosDoLivro(docs: readonly Node[]): Titulo[] {
  const titulos: Titulo[] = []
  for (const doc of docs) doc.descendants(no => {
    if (no.type.name === "nota") return false
    if (no.type.name === "titulo" && no.textContent.trim()) titulos.push({ nivel: Number(no.attrs.nivel) || 1, texto: no.textContent.trim() })
    return no.isBlock
  })
  return titulos
}

/** O sumário como uma lista: os títulos de nível 1 a 3, cada nível dentro do de cima. */
function listaDoSumario(titulos: readonly Titulo[]): Node[] {
  const itens = titulos.filter(t => t.nivel <= 3)
  let i = 0
  const nivel = (n: number): Node | null => {
    const filhos: Node[] = []
    while (i < itens.length && itens[i]!.nivel >= n) {
      if (itens[i]!.nivel > n) { const dentro = nivel(n + 1); if (dentro && filhos.length) filhos[filhos.length - 1] = juntar(filhos[filhos.length - 1]!, dentro); else if (dentro) filhos.push(esquema.nodes.item.create(null, [esquema.nodes.paragrafo.create(), dentro])); continue }
      filhos.push(esquema.nodes.item.create(null, esquema.nodes.paragrafo.create(null, esquema.text(itens[i++]!.texto))))
    }
    return filhos.length ? esquema.nodes.lista.create(null, filhos) : null
  }
  const juntar = (item: Node, lista: Node) => item.copy(item.content.addToEnd(lista))
  const lista = nivel(1)
  return lista ? [lista] : []
}

// ——— Markdown ———

/**
 * O documento pronto para virar Markdown fora do cofre: as notas incluídas no lugar, as referências cruzadas como
 * texto, os rótulos das notas com o capítulo na frente (para não repetir entre capítulos) e, se pedido, os links do
 * cofre só com o texto.
 */
function prepararMarkdown(doc: Node, opcoes: OpcoesMarkdown, prefixo: string, profundidade: number, titulos: Titulo[]): Node {
  const portatil = opcoes.linksDoCofre !== "manter"
  const mapa = destinos(doc)
  const trocas: { de: number; ate: number; por: Node[] | null; rotulo?: string }[] = []
  let incluidas = 0
  doc.descendants((no, pos) => {
    const tipo = no.type.name
    if (tipo === "paragrafo") {
      const alvo = inclusaoSozinha(no)
      if (alvo !== null) {
        const md = profundidade < PROFUNDIDADE_INCLUSAO ? opcoes.inclusao?.(alvo) : null
        const por = md === null || md === undefined
          ? [esquema.nodes.paragrafo.create(null, esquema.text(opcoes.inclusao ? `Nota incluída não encontrada: ${alvo}` : `Incluído do cofre: ${alvo}`, [esquema.marks.italico.create()]))]
          : prepararMarkdown(lerMarkdown(md).doc, opcoes, `${prefixo}i${++incluidas}-`, profundidade + 1, titulos).content.content.slice()
        trocas.push({ de: pos, ate: pos + no.nodeSize, por })
        return false
      }
    }
    if (tipo === "sumario") {
      trocas.push({ de: pos, ate: pos + no.nodeSize, por: listaDoSumario(titulos) })
      return false
    }
    if (tipo === "imagem" && portatil && no.attrs.wiki) {
      // A imagem como no Markdown comum (`![texto](arquivo)`): a posição e o tamanho são do Obsidian e do Tome.
      trocas.push({ de: pos, ate: pos + 1, por: [no.type.create({ ...no.attrs, wiki: false, posicao: null, largura: null, altura: null }, null, no.marks)] })
    } else if (tipo === "inclusao") {
      const alvo = String(no.attrs.alvo).split("|")[0]!
      if (!IMAGEM.test(alvo.trim())) trocas.push({ de: pos, ate: pos + 1, por: alvo ? [esquema.text(alvo, no.marks)] : [] })
    } else if (tipo === "referencia") {
      const texto = textoDaReferencia(String(no.attrs.alvo), mapa)
      trocas.push({ de: pos, ate: pos + 1, por: texto ? [esquema.text(texto, no.marks)] : [] })
    } else if ((tipo === "nota" || (tipo === "nota_ref" && no.attrs.texto == null)) && prefixo) {
      trocas.push({ de: pos, ate: pos + no.nodeSize, por: null, rotulo: prefixo + String(no.attrs.rotulo) })
    }
    return true
  })
  const tr = new Transform(doc)
  for (const t of trocas.sort((a, b) => b.de - a.de)) {
    if (t.por === null) {
      const no = tr.doc.nodeAt(t.de)
      if (no) tr.setNodeMarkup(t.de, undefined, { ...no.attrs, rotulo: t.rotulo })
    } else tr.replaceWith(t.de, t.ate, t.por)
  }
  if (portatil) tr.removeMark(0, tr.doc.content.size, esquema.marks.link_cofre)
  return tr.doc
}

/**
 * O livro num `.md` só, na ordem dos capítulos, sem o frontmatter de cada um. Notas incluídas entram no lugar; as
 * imagens ficam com o caminho que têm no `.md`.
 */
export function exportarMarkdown(capitulos: readonly CapituloParaExportar[], opcoes: OpcoesMarkdown = {}): string {
  const docs = capitulos.map(c => abrirPar(c.md, c.aux).doc)
  const titulos = titulosDoLivro(docs)
  const partes = docs.map((doc, i) => {
    const pronto = prepararMarkdown(doc, opcoes, capitulos.length > 1 ? `c${i + 1}-` : "", 0, titulos)
    return escreverMarkdown(pronto).trim()
  }).filter(Boolean)
  return partes.length ? partes.join("\n\n") + "\n" : ""
}

// ——— texto puro ———

class Texto {
  private notas: string[] = []
  private definicoes = new Map<string, Node>()
  private mapa = new Map<string, string>()
  private profundidade = 0
  private dentroDeNota = false

  constructor(private opcoes: OpcoesTexto, private titulos: Titulo[]) {}

  capitulo(doc: Node): string {
    this.notas = []
    this.definicoes = new Map()
    this.mapa = destinos(doc)
    doc.forEach(b => { if (b.type.name === "nota") this.definicoes.set(String(b.attrs.rotulo), b) })
    const blocos: string[] = []
    doc.forEach(b => blocos.push(...this.bloco(b)))
    if (this.notas.length) blocos.push("Notas", ...this.notas)
    return blocos.join("\n\n")
  }

  /** Os parágrafos do bloco (cada um vira um trecho separado por uma linha em branco). */
  private bloco(no: Node): string[] {
    const tipo = no.type.name
    if (tipo === "nota" || tipo === "bruto") return []
    if (tipo === "paragrafo") {
      const alvo = inclusaoSozinha(no)
      if (alvo !== null) return this.incluir(alvo)
      const t = this.inline(no)
      return t.trim() ? [t] : []
    }
    if (tipo === "titulo") {
      const t = this.inline(no).trim()
      if (!t) return []
      const nivel = Number(no.attrs.nivel) || 1
      const largura = Math.max(3, [...t].length)
      return [nivel === 1 ? `${t}\n${"=".repeat(largura)}` : nivel === 2 ? `${t}\n${"-".repeat(largura)}` : t]
    }
    if (tipo === "citacao") return this.filhos(no).map(p => recuar(p, "    "))
    if (tipo === "caixa") {
      const partes: string[] = []
      no.forEach(f => {
        if (f.type.name === "caixa_titulo") { const t = this.inline(f).trim(); if (t) partes.push(t.toLocaleUpperCase("pt-BR")) }
        else partes.push(...this.bloco(f))
      })
      return partes.length ? [partes.map(p => recuar(p, "│ ")).join("\n│\n")] : []
    }
    if (tipo === "ficha_campos") {
      const campos = (Array.isArray(no.attrs.campos) ? no.attrs.campos as CampoFicha[] : []).map(c => `${c.rotulo}: ${c.valor}`)
      return campos.length ? [campos.join(" · ")] : []
    }
    if (tipo === "lista" || tipo === "lista_numerada") return [this.lista(no)]
    if (tipo === "bloco_codigo") return [recuar(no.textContent, "    ")]
    if (tipo === "regua") return ["* * *"]
    if (tipo === "tabela") return [this.tabela(no)]
    if (tipo === "matematica_bloco") return [String(no.attrs.tex)]
    if (tipo === "sumario") {
      const linhas = this.titulos.filter(t => t.nivel <= 3).map(t => "  ".repeat(t.nivel - 1) + t.texto)
      return linhas.length ? [linhas.join("\n")] : []
    }
    if (no.isTextblock) { const t = this.inline(no); return t.trim() ? [t] : [] }
    return this.filhos(no)
  }

  private filhos(no: Node): string[] {
    const partes: string[] = []
    no.forEach(f => partes.push(...this.bloco(f)))
    return partes
  }

  private incluir(alvo: string): string[] {
    const md = this.profundidade < PROFUNDIDADE_INCLUSAO ? this.opcoes.inclusao?.(alvo) : null
    if (md === null || md === undefined) return [this.opcoes.inclusao ? `[Nota incluída não encontrada: ${alvo}]` : `[Incluído do cofre: ${alvo}]`]
    this.profundidade++
    try { return this.filhos(lerMarkdown(md).doc) } finally { this.profundidade-- }
  }

  private lista(no: Node, nivel = 0): string {
    const numerada = no.type.name === "lista_numerada"
    let n = Number.isSafeInteger(no.attrs.inicio) && no.attrs.inicio >= 0 ? Number(no.attrs.inicio) : 1
    const linhas: string[] = []
    no.forEach(item => {
      const tarefa = item.attrs.tarefa
      const marca = (typeof tarefa === "boolean" ? (tarefa ? "[x] " : "[ ] ") : "") + (numerada ? `${n++}. ` : typeof tarefa === "boolean" ? "" : "• ")
      const recuo = "   ".repeat(nivel)
      item.forEach((filho, _, k) => {
        if (filho.type.name === "lista" || filho.type.name === "lista_numerada") { linhas.push(this.lista(filho, nivel + 1)); return }
        for (const parte of this.bloco(filho)) {
          linhas.push(k === 0 ? recuar(marca + parte, recuo, recuo + " ".repeat(marca.length)) : recuar(parte, recuo + " ".repeat(marca.length)))
        }
      })
    })
    return linhas.join("\n")
  }

  private tabela(no: Node): string {
    const linhas: string[] = []
    no.forEach(linha => {
      const celulas: string[] = []
      let cabecalho = true
      linha.forEach(cel => {
        if (cel.type.name !== "cabecalho") cabecalho = false
        celulas.push(this.filhos(cel).join(" ").replace(/\s*\n\s*/g, " "))
      })
      linhas.push(celulas.join(" | "))
      if (cabecalho && linhas.length === 1) linhas.push(celulas.map(c => "-".repeat(Math.max(3, [...c].length))).join(" | "))
    })
    return linhas.join("\n")
  }

  private inline(no: Node): string {
    let s = ""
    no.forEach(filho => {
      const tipo = filho.type.name
      if (tipo === "text") s += filho.text ?? ""
      else if (tipo === "quebra") s += "\n"
      else if (tipo === "imagem") { const alt = String(filho.attrs.alt || "").trim(); if (alt) s += `[Imagem: ${alt}]` }
      else if (tipo === "inclusao") s += String(filho.attrs.alvo).split("|")[0]
      else if (tipo === "matematica") s += String(filho.attrs.tex)
      else if (tipo === "referencia") s += textoDaReferencia(String(filho.attrs.alvo), this.mapa)
      else if (tipo === "nota_ref") s += this.chamada(filho)
    })
    return s
  }

  private chamada(no: Node): string {
    if (this.dentroDeNota) return `[${no.attrs.rotulo}]`
    const n = this.notas.length + 1
    this.notas.push("")
    let corpo: string
    if (typeof no.attrs.texto === "string") corpo = no.attrs.texto
    else {
      this.dentroDeNota = true
      try { corpo = this.filhos(this.definicoes.get(String(no.attrs.rotulo)) ?? esquema.nodes.doc.createAndFill()!).join("\n\n") } finally { this.dentroDeNota = false }
    }
    this.notas[n - 1] = recuar(`[${n}] ${corpo}`, "", " ".repeat(`[${n}] `.length))
    return `[${n}]`
  }
}

/** Cada linha de `texto` com `primeira` na frente da primeira e `resto` na frente das outras (linhas vazias ficam vazias). */
function recuar(texto: string, primeira: string, resto = primeira): string {
  return texto.split("\n").map((l, i) => l ? (i === 0 ? primeira : resto) + l : "").join("\n")
}

/** O livro em texto puro (UTF-8), na ordem dos capítulos. */
export function exportarTexto(capitulos: readonly CapituloParaExportar[], opcoes: OpcoesTexto = {}): string {
  const docs = capitulos.map(c => abrirPar(c.md, c.aux).doc)
  const escritor = new Texto(opcoes, titulosDoLivro(docs))
  const partes = docs.map(d => escritor.capitulo(d).trim()).filter(Boolean)
  return partes.length ? partes.join("\n\n\n") + "\n" : ""
}
