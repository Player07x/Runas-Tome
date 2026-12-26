import type { Mark, Node } from "prosemirror-model"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { abrirPar } from "../nucleo/par"
import { catalogoEstilos, comTemaDoLivro, lerEstilos, type EstiloDoLivro, type EstiloNomeado, type TemaDocumento, type TextoDoLivro } from "../nucleo/estilos"
import { tipoDaFicha, type CampoFicha } from "../nucleo/fichas"
import type { CapituloParaExportar, ImagemParaExportar } from "./docx"

/**
 * HTML e EPUB (fase 6): o livro como texto que se ajusta à tela, para ler no navegador ou num leitor de livros. As
 * páginas do Tome não vão: a folha, as colunas, o cabeçalho e o rodapé são da impressão. Vão o texto, os títulos, as
 * listas, as tabelas, as caixas e as fichas, as notas (no fim de cada capítulo), as imagens, o sumário e as fontes e as
 * cores do tema. As fontes não vão dentro do arquivo: quem abre usa a instalada com o mesmo nome, ou uma parecida.
 */

export type OpcoesPublicar = {
  /** O Estilo do livro, por baixo do tema de cada capítulo (como no editor). */
  livro?: EstiloDoLivro
  /** O título do livro (o título da página e do EPUB). */
  titulo?: string
  autor?: string
  /** Os bytes de uma imagem (`src` como no `.md`); sem ela, sai o texto alternativo. */
  imagem?: (src: string) => ImagemParaExportar | null | undefined
  /** O Markdown de uma nota incluída (`![[Nota]]` sozinho na linha). */
  inclusao?: (alvo: string) => string | null | undefined
}

/** Um arquivo que o capítulo usa (no EPUB, as imagens vão à parte). */
export type ArquivoPublicado = { caminho: string; tipo: string; dados: Uint8Array }
/** Um título do livro, para o sumário e a navegação do EPUB. */
export type TituloPublicado = { nivel: number; texto: string; id: string; capitulo: number }
export type CapituloPublicado = { titulo: string; corpo: string; titulos: TituloPublicado[] }

const PROFUNDIDADE_INCLUSAO = 3
const LARGOS = new Set(["largo", "livro-largo", "largura-toda"])
const IMAGEM = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i
const MIME: Record<ImagemParaExportar["tipo"], string> = { png: "image/png", jpeg: "image/jpeg", gif: "image/gif" }
const ALINHAR: Record<string, string> = { esquerda: "left", centro: "center", direita: "right", justificado: "justify" }

/** Texto para o XHTML: só os caracteres que o XML aceita, com as entidades (serve no HTML e no EPUB). */
export function esc(s: string): string {
  return s.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}
const hex = (cor: unknown): string | null => typeof cor === "string" && /^#[\da-f]{3}([\da-f]{3})?$/i.test(cor) ? cor : null
const numero = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) ? v : null
const normal = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR")
/** A família no CSS: entre aspas, sem o que fecharia a declaração. */
const familiaCss = (f: string) => `"${f.replace(/^["']|["']$/g, "").replace(/["\\;{}<>]/g, "")}"`
const SERIFA = "Georgia, \"Times New Roman\", serif"
/** O nome de uma classe ou de um id: letras sem acento, números e hífens, sempre começando por letra. */
function nomeSeguro(s: string, prefixo: string): string {
  const limpo = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48)
  return prefixo + (limpo || "x")
}

function base64(dados: Uint8Array): string {
  let s = ""
  for (let i = 0; i < dados.length; i += 0x8000) s += String.fromCharCode(...dados.subarray(i, i + 0x8000))
  return btoa(s)
}

type Contexto = { capitulo: number; destinos: Map<string, { id: string; texto: string }> }
type Nota = { numero: number; corpo: string }

/** O que é igual no HTML e no EPUB: o livro aberto, os títulos com os ids e o CSS. */
class Publicador {
  readonly titulos: TituloPublicado[] = []
  readonly arquivos: ArquivoPublicado[] = []
  private ids = new Set<string>()
  private imagens = new Map<string, string | null>()
  private estilosPar = new Map<string, EstiloNomeado>()
  private estilosChar = new Map<string, EstiloNomeado>()
  private docs: { doc: Node; titulo: string; destinos: Map<string, { id: string; texto: string }>; ordem: string[] }[] = []
  private profundidade = 0
  private dentroDeNota = false
  private ordem: string[] = []
  private notas: Nota[] = []
  private definicoes = new Map<string, Node>()
  private ctx: Contexto = { capitulo: 0, destinos: new Map() }
  tema: TemaDocumento = {}

  constructor(private opcoes: OpcoesPublicar, private modo: "html" | "epub", capitulos: readonly CapituloParaExportar[]) {
    capitulos.forEach((cap, i) => {
      const { doc } = abrirPar(cap.md, cap.aux)
      const config = lerEstilos(comTemaDoLivro(doc.attrs.tomeEstilos, opcoes.livro?.tema))
      if (i === 0) this.tema = config.tema
      for (const e of catalogoEstilos(config, "paragrafo")) this.estilosPar.set(e.id, e)
      for (const e of catalogoEstilos(config, "caractere")) this.estilosChar.set(e.id, e)
      const primeiro = doc.content.content.find(b => b.type.name === "titulo")?.textContent
      const titulo = cap.titulo || primeiro || `Capítulo ${i + 1}`
      const ordem: string[] = []
      this.docs.push({ doc, titulo, destinos: this.marcarDestinos(doc, i, ordem), ordem })
    })
  }

  /** Os títulos ganham um id único no livro, e os blocos com `^id`, um id do capítulo (as referências cruzadas). */
  private marcarDestinos(doc: Node, capitulo: number, ordem: string[]): Map<string, { id: string; texto: string }> {
    const destinos = new Map<string, { id: string; texto: string }>()
    let ultimo = ""
    doc.descendants(no => {
      if (no.type.name === "nota") return false
      if (no.type.name === "titulo") {
        ultimo = no.textContent
        const id = this.idNovo(nomeSeguro(no.textContent, "t-"))
        if (!destinos.has("#" + normal(no.textContent))) destinos.set("#" + normal(no.textContent), { id, texto: no.textContent })
        ordem.push(id)
        this.titulos.push({ nivel: Math.min(6, Math.max(1, Number(no.attrs.nivel) || 1)), texto: no.textContent, id, capitulo })
      }
      if (typeof no.attrs.ancora === "string" && no.attrs.ancora) {
        const texto = no.type.name === "titulo" ? no.textContent : ultimo || no.attrs.ancora
        destinos.set("#^" + no.attrs.ancora, { id: this.idNovo(nomeSeguro(no.attrs.ancora, `c${capitulo + 1}-a-`)), texto })
      }
      return no.isBlock
    })
    return destinos
  }

  private idNovo(base: string): string {
    let id = base, n = 2
    while (this.ids.has(id)) id = `${base}-${n++}`
    this.ids.add(id)
    return id
  }

  /** O endereço de um id em outro capítulo: no HTML é a mesma página; no EPUB, o arquivo do capítulo. */
  arquivoDoCapitulo(i: number): string { return this.modo === "epub" ? `capitulo-${i + 1}.xhtml` : "" }

  capitulos(): CapituloPublicado[] {
    return this.docs.map((d, i) => {
      this.ctx = { capitulo: i, destinos: d.destinos }
      this.ordem = [...d.ordem]
      this.notas = []
      this.definicoes = new Map()
      d.doc.forEach(b => { if (b.type.name === "nota") this.definicoes.set(String(b.attrs.rotulo), b) })
      let corpo = ""
      d.doc.forEach(b => { corpo += this.bloco(b) })
      corpo += this.notasDoCapitulo()
      return { titulo: d.titulo, corpo, titulos: this.titulos.filter(t => t.capitulo === i) }
    })
  }

  private epub(tipo: string): string { return this.modo === "epub" ? ` epub:type="${tipo}"` : "" }

  // ——— blocos ———

  private bloco(no: Node): string {
    const tipo = no.type.name
    if (tipo === "nota" || tipo === "bruto") return ""
    if (tipo === "paragrafo") {
      const alvo = inclusaoSozinha(no)
      if (alvo !== null) return this.incluir(alvo)
      return `<p${this.atributosDoParagrafo(no)}>${this.inline(no)}</p>`
    }
    if (tipo === "titulo") {
      const n = Math.min(6, Math.max(1, Number(no.attrs.nivel) || 1))
      // Os títulos do capítulo (fora das notas e das inclusões) tomam os ids na ordem em que foram marcados.
      const id = this.profundidade === 0 && !this.dentroDeNota ? this.ordem.shift() ?? null : null
      return `<h${n}${id ? ` id="${id}"` : ""}${this.atributosDoParagrafo(no, false)}>${this.inline(no)}</h${n}>`
    }
    if (tipo === "citacao") return `<blockquote>${this.filhos(no)}</blockquote>`
    if (tipo === "caixa") return this.caixa(no)
    if (tipo === "lista" || tipo === "lista_numerada") return this.lista(no)
    if (tipo === "bloco_codigo") return `<pre><code>${esc(no.textContent)}</code></pre>`
    if (tipo === "regua") return "<hr/>"
    if (tipo === "tabela") return this.tabela(no)
    if (tipo === "matematica_bloco") return `<p class="tex">${esc(String(no.attrs.tex))}</p>`
    if (tipo === "sumario") return this.sumario()
    if (tipo === "ficha_campos") return this.campos(no.attrs.campos as CampoFicha[])
    if (no.isTextblock) return `<p>${this.inline(no)}</p>`
    return this.filhos(no)
  }

  private filhos(no: Node): string {
    let s = ""
    no.forEach(f => { s += this.bloco(f) })
    return s
  }

  private atributosDoParagrafo(no: Node, comEstilo = true): string {
    const a = no.attrs
    const classes: string[] = []
    const estilo: string[] = []
    if (comEstilo && typeof a.estilo === "string" && a.estilo && a.estilo !== "normal") classes.push(nomeSeguro(a.estilo, "e-"))
    if (a.capitular) classes.push("capitular")
    if (typeof a.alinhamento === "string" && ALINHAR[a.alinhamento]) estilo.push(`text-align:${ALINHAR[a.alinhamento]}`)
    const recuo = numero(a.recuo), antes = numero(a.espacoAntes), depois = numero(a.espacoDepois), entrelinha = numero(a.entrelinha)
    if (recuo !== null) estilo.push(`text-indent:${recuo}mm`)
    if (antes !== null) estilo.push(`margin-top:${antes}pt`)
    if (depois !== null) estilo.push(`margin-bottom:${depois}pt`)
    if (entrelinha !== null) estilo.push(`line-height:${entrelinha}`)
    if (a.quebraAntes === "pagina" || a.quebraAntes === "direita") estilo.push("break-before:page")
    let id = ""
    if (typeof a.ancora === "string" && a.ancora && no.type.name !== "titulo" && this.profundidade === 0 && !this.dentroDeNota) {
      const d = this.ctx.destinos.get("#^" + a.ancora)
      if (d) id = ` id="${d.id}"`
    }
    return `${id}${classes.length ? ` class="${classes.join(" ")}"` : ""}${estilo.length ? ` style="${estilo.join(";")}"` : ""}`
  }

  private incluir(alvo: string): string {
    const md = this.profundidade < PROFUNDIDADE_INCLUSAO ? this.opcoes.inclusao?.(alvo) : null
    if (md === null || md === undefined) {
      const aviso = this.opcoes.inclusao ? `Nota incluída não encontrada: ${alvo}` : `Incluído do cofre: ${alvo}`
      return `<p class="aviso">${esc(aviso)}</p>`
    }
    this.profundidade++
    try {
      let s = ""
      lerMarkdown(md).doc.forEach(b => { s += this.bloco(b) })
      return `<div class="inclusao">${s}</div>`
    } finally { this.profundidade-- }
  }

  private caixa(no: Node): string {
    const tipo = String(no.attrs.tipo ?? "nota").toLowerCase()
    if (LARGOS.has(tipo) || tipo === "colunas" || tipo === "quadro") {
      let s = ""
      no.forEach(f => { if (f.type.name !== "caixa_titulo" || f.textContent) s += this.bloco(f) })
      return `<div class="bloco">${s}</div>`
    }
    const ficha = tipoDaFicha(tipo)
    let s = ""
    no.forEach(f => {
      if (f.type.name === "caixa_titulo") { if (f.textContent) s += `<p class="caixa-titulo">${this.inline(f)}</p>` }
      else s += this.bloco(f)
    })
    return `<aside class="${ficha ? "ficha" : "caixa"} ${nomeSeguro(tipo, "tipo-")}">${s}</aside>`
  }

  private campos(campos: CampoFicha[]): string {
    const partes = (Array.isArray(campos) ? campos : []).map(c => `<b>${esc(c.rotulo)}:</b> ${esc(c.valor)}`)
    return partes.length ? `<p class="ficha-campos">${partes.join(" · ")}</p>` : ""
  }

  private lista(no: Node): string {
    const numerada = no.type.name === "lista_numerada"
    const inicio = Number.isSafeInteger(no.attrs.inicio) && no.attrs.inicio >= 0 ? Number(no.attrs.inicio) : 1
    let s = ""
    no.forEach(item => {
      const tarefa = item.attrs.tarefa
      let dentro = ""
      item.forEach((filho, _, k) => {
        if (k === 0 && typeof tarefa === "boolean") {
          dentro += `<p><span class="marca-tarefa" role="img" aria-label="${tarefa ? "Feito" : "A fazer"}">${tarefa ? "☑" : "☐"}</span> ${this.inline(filho)}</p>`
        } else dentro += this.bloco(filho)
      })
      s += `<li${typeof tarefa === "boolean" ? ' class="tarefa"' : ""}>${dentro}</li>`
    })
    return numerada ? `<ol${inicio !== 1 ? ` start="${inicio}"` : ""}>${s}</ol>` : `<ul>${s}</ul>`
  }

  private tabela(no: Node): string {
    const linhas: Node[] = []
    no.forEach(l => linhas.push(l))
    const alinhamentos = Array.isArray(no.attrs.alinhamentos) ? no.attrs.alinhamentos as (string | null)[] : []
    const abertas: number[] = []
    let cabeca = "", corpo = "", noCorpo = false
    for (const linha of linhas) {
      const celulas: Node[] = []
      linha.forEach(cel => celulas.push(cel))
      const cabecalho = celulas.length > 0 && celulas.every(cel => cel.type.name === "cabecalho")
      let col = 0, tr = ""
      for (const cel of celulas) {
        while ((abertas[col] ?? 0) > 0) { abertas[col]!--; col++ }
        const span = Math.max(1, Number(cel.attrs.colspan) || 1), rowspan = Math.max(1, Number(cel.attrs.rowspan) || 1)
        if (rowspan > 1) for (let i = 0; i < span; i++) abertas[col + i] = rowspan - 1
        const estilo: string[] = []
        const jc = ALINHAR[alinhamentos[col] ?? ""]
        if (jc) estilo.push(`text-align:${jc}`)
        const fundo = hex(cel.attrs.fundo)
        if (fundo) estilo.push(`background:${fundo}`)
        if (cel.attrs.vertical === "centro") estilo.push("vertical-align:middle")
        else if (cel.attrs.vertical === "baixo") estilo.push("vertical-align:bottom")
        const tag = cel.type.name === "cabecalho" ? "th" : "td"
        let conteudo = ""
        cel.forEach(p => { conteudo += this.bloco(p) })
        tr += `<${tag}${tag === "th" ? ` scope="${cabecalho ? "col" : "row"}"` : ""}${span > 1 ? ` colspan="${span}"` : ""}${rowspan > 1 ? ` rowspan="${rowspan}"` : ""}`
          + `${estilo.length ? ` style="${estilo.join(";")}"` : ""}>${conteudo}</${tag}>`
        col += span
      }
      for (let c = col; c < abertas.length; c++) if ((abertas[c] ?? 0) > 0) abertas[c]!--
      if (cabecalho && !noCorpo) cabeca += `<tr>${tr}</tr>`
      else { noCorpo = true; corpo += `<tr>${tr}</tr>` }
    }
    return `<table>${cabeca ? `<thead>${cabeca}</thead>` : ""}<tbody>${corpo}</tbody></table>`
  }

  /** O sumário do livro: os títulos de nível 1 a 3 de todos os capítulos, com links. */
  private sumario(): string {
    const itens = this.titulos.filter(t => t.nivel <= 3)
    if (!itens.length) return ""
    const lis = itens.map(t => `<li class="nivel-${t.nivel}"><a href="${this.arquivoDoCapitulo(t.capitulo)}#${t.id}">${esc(t.texto)}</a></li>`).join("")
    return `<nav class="sumario" aria-label="Sumário" role="doc-toc"><ol>${lis}</ol></nav>`
  }

  // ——— texto na linha ———

  private inline(no: Node): string {
    let s = ""
    no.forEach(filho => {
      const tipo = filho.type.name
      if (tipo === "text") s += this.trecho(esc(filho.text ?? ""), filho.marks)
      else if (tipo === "quebra") s += "<br/>"
      else if (tipo === "imagem") s += this.imagem(filho)
      else if (tipo === "inclusao") s += this.trecho(`<em>${esc(String(filho.attrs.alvo).split("|")[0]!)}</em>`, filho.marks)
      else if (tipo === "matematica") s += this.trecho(`<span class="tex">${esc(String(filho.attrs.tex))}</span>`, filho.marks)
      else if (tipo === "referencia") s += this.referencia(filho)
      else if (tipo === "nota_ref") s += this.chamadaDeNota(filho)
      // Comentários e HTML que o Tome não entende não vão para o livro.
    })
    return s
  }

  private trecho(html: string, marcas: readonly Mark[]): string {
    if (!html) return ""
    let s = html
    let link: Mark | undefined
    for (const m of marcas) {
      const n = m.type.name
      if (n === "negrito") s = `<strong>${s}</strong>`
      else if (n === "italico") s = `<em>${s}</em>`
      else if (n === "tachado") s = `<s>${s}</s>`
      else if (n === "sublinhado") s = `<u>${s}</u>`
      else if (n === "destaque") s = `<mark>${s}</mark>`
      else if (n === "codigo") s = `<code>${s}</code>`
      else if (n === "sobrescrito") s = `<sup>${s}</sup>`
      else if (n === "subscrito") s = `<sub>${s}</sub>`
      else if (n === "estilo_nome" && this.estilosChar.has(String(m.attrs.id))) s = `<span class="${nomeSeguro(String(m.attrs.id), "e-")}">${s}</span>`
      else if (n === "estilo_texto") {
        const estilo: string[] = []
        const cor = hex(m.attrs.cor), tamanho = numero(m.attrs.tamanho)
        if (typeof m.attrs.fonte === "string" && m.attrs.fonte) estilo.push(`font-family:${esc(familiaCss(m.attrs.fonte))}`)
        if (cor) estilo.push(`color:${cor}`)
        if (tamanho && tamanho > 0) estilo.push(`font-size:${tamanho}pt`)
        if (m.attrs.versalete) estilo.push("font-variant:small-caps")
        if (estilo.length) s = `<span style="${estilo.join(";")}">${s}</span>`
      } else if (n === "link") link = m
      else if (n === "link_cofre") s = `<span class="link-cofre">${s}</span>`
    }
    const href = link ? String(link.attrs.href) : ""
    if (link && /^(https?:|mailto:)/i.test(href)) return `<a href="${esc(href)}">${s}</a>`
    return s
  }

  private referencia(no: Node): string {
    const alvo = String(no.attrs.alvo)
    const d = alvo.startsWith("#^") ? this.ctx.destinos.get(alvo) : this.ctx.destinos.get("#" + normal(alvo.slice(1).split("#").at(-1) ?? ""))
    const titulo = d?.texto || alvo.replace(/^#\^?/, "")
    return d ? `<a href="#${d.id}">${esc(titulo)}</a>` : esc(titulo)
  }

  private chamadaDeNota(no: Node): string {
    // A chamada dentro de uma nota não abre outra nota (e a nota que chama a si mesma não volta para sempre).
    if (this.dentroDeNota) return `<sup>${esc(String(no.attrs.rotulo))}</sup>`
    const numero = this.notas.length + 1
    const c = this.ctx.capitulo + 1
    const nota: Nota = { numero, corpo: "" }
    this.notas.push(nota)
    const texto = typeof no.attrs.texto === "string" ? no.attrs.texto : null
    if (texto !== null) nota.corpo = `<p>${esc(texto)}</p>`
    else {
      const definicao = this.definicoes.get(String(no.attrs.rotulo))
      this.dentroDeNota = true
      try { definicao?.forEach(b => { nota.corpo += this.bloco(b) }) } finally { this.dentroDeNota = false }
    }
    return `<sup><a href="#c${c}-nota-${numero}" id="c${c}-chamada-${numero}" role="doc-noteref"${this.epub("noteref")}>${numero}</a></sup>`
  }

  private notasDoCapitulo(): string {
    if (!this.notas.length) return ""
    const c = this.ctx.capitulo + 1
    const itens = this.notas.map(n => {
      const volta = `<a href="#c${c}-chamada-${n.numero}" role="doc-backlink" aria-label="Voltar ao texto da nota ${n.numero}">↩</a>`
      const corpo = n.corpo || "<p></p>"
      // O link de volta fica no fim do último parágrafo da nota.
      const fim = corpo.lastIndexOf("</p>")
      return `<li id="c${c}-nota-${n.numero}"${this.epub("endnote")}>${fim >= 0 ? corpo.slice(0, fim) + " " + volta + corpo.slice(fim) : corpo + volta}</li>`
    })
    return `<section class="notas" role="doc-endnotes"${this.epub("endnotes")} aria-label="Notas"><ol>${itens.join("")}</ol></section>`
  }

  private imagem(no: Node): string {
    const src = String(no.attrs.src)
    const alt = String(no.attrs.alt || "")
    const endereco = this.enderecoDaImagem(src)
    if (!endereco) return alt ? `<em>[${esc(alt)}]</em>` : ""
    const largura = numero(no.attrs.largura), altura = numero(no.attrs.altura)
    const estilo: string[] = []
    if (largura) estilo.push(`width:${largura}px`)
    else if (altura) estilo.push(`height:${altura}px`)
    const posicao = typeof no.attrs.posicao === "string" ? no.attrs.posicao : ""
    const classe = posicao === "esquerda" || posicao === "direita" || posicao === "centro" ? ` class="img-${posicao}"` : posicao === "largo" ? ' class="img-largo"' : ""
    return `<img src="${esc(endereco)}" alt="${esc(alt)}"${classe}${estilo.length ? ` style="${estilo.join(";")}"` : ""}/>`
  }

  /** No HTML, a imagem vai dentro do arquivo (data:); no EPUB, num arquivo de `imagens/`. As formas já vêm em SVG. */
  private enderecoDaImagem(src: string): string | null {
    const pronta = this.imagens.get(src)
    if (pronta !== undefined) return pronta
    let endereco: string | null = null
    if (src.startsWith("data:image/svg+xml,")) {
      if (this.modo === "html") endereco = src
      else {
        let svg: string | null = null
        try { svg = decodeURIComponent(src.slice("data:image/svg+xml,".length)) } catch { svg = null }
        if (svg) endereco = this.guardar(new TextEncoder().encode(svg), "svg", "image/svg+xml")
      }
    } else {
      const img = this.opcoes.imagem?.(src) ?? null
      if (img && img.dados.length) {
        endereco = this.modo === "html" ? `data:${MIME[img.tipo]};base64,${base64(img.dados)}` : this.guardar(img.dados, img.tipo === "jpeg" ? "jpg" : img.tipo, MIME[img.tipo])
      }
    }
    this.imagens.set(src, endereco)
    return endereco
  }

  private guardar(dados: Uint8Array, ext: string, tipo: string): string {
    const caminho = `imagens/imagem-${this.arquivos.length + 1}.${ext}`
    this.arquivos.push({ caminho, tipo, dados })
    return caminho
  }

  // ——— o CSS ———

  css(): string {
    const t = textoDoLivro(this.opcoes.livro?.texto)
    const corpo = this.tema.corpo ? `${familiaCss(this.tema.corpo)}, ${SERIFA}` : `"EB Garamond", ${SERIFA}`
    const titulos = this.tema.titulos ? `${familiaCss(this.tema.titulos)}, ${SERIFA}` : `"Cinzel", ${SERIFA}`
    const papel = hex(this.tema.papel) ?? "#FFFDF8", texto = hex(this.tema.texto) ?? "#2B2723"
    const nomeados = [...this.estilosPar.values(), ...this.estilosChar.values()].filter(e => e.id !== "normal").map(e => {
      const d: string[] = []
      if (e.fonte) d.push(`font-family:${familiaCss(e.fonte)}, ${SERIFA}`)
      if (e.tamanho) d.push(`font-size:${e.tamanho}pt`)
      if (hex(e.cor)) d.push(`color:${hex(e.cor)}`)
      if (e.negrito !== undefined) d.push(`font-weight:${e.negrito ? "bold" : "normal"}`)
      if (e.italico !== undefined) d.push(`font-style:${e.italico ? "italic" : "normal"}`)
      if (!d.length) return ""
      const nivel = /^titulo-([1-6])$/.exec(e.id)
      return `${nivel ? `h${nivel[1]}, ` : ""}.${nomeSeguro(e.id, "e-")} { ${d.join("; ")} }`
    }).filter(Boolean)
    return [
      `body { margin: 0 auto; max-width: 40em; padding: 2em 1.25em 4em; font-family: ${corpo}; font-size: ${t.corpoPt}pt; line-height: ${t.entrelinha};`
      + ` color: ${texto}; background: ${papel}; }`,
      `p { margin: 0 0 ${round(t.entrelinha * t.espacamentoLinhas)}em; text-align: ${t.alinhamento === "justificado" ? "justify" : "left"};`
      + ` text-indent: ${t.recuoEm}em;${t.hifenizar ? " hyphens: auto; -webkit-hyphens: auto;" : ""} }`,
      `h1, h2, h3, h4, h5, h6 { font-family: ${titulos}; line-height: 1.2; text-align: left; text-indent: 0; break-after: avoid; page-break-after: avoid; }`,
      "h1 { font-size: 2em; margin: 1.2em 0 .8em; } h2 { font-size: 1.45em; margin: 1.4em 0 .5em; } h3 { font-size: 1.2em; margin: 1.2em 0 .4em; }",
      "h4, h5, h6 { font-size: 1em; margin: 1em 0 .3em; }",
      ".capitulo + .capitulo { break-before: page; page-break-before: always; }",
      "blockquote { margin: 1em 0 1em 1.25em; padding-left: .8em; border-left: 3px solid #C9A86A; font-style: italic; }",
      "aside.caixa, aside.ficha { margin: 1em 0; padding: .6em .9em; break-inside: avoid; }",
      "aside.caixa { background: #F0E5CC; border-left: 4px solid #99814E; }",
      "aside.ficha { background: #F6EFDF; border: 1px solid #C9A86A; border-radius: 3px; }",
      `.caixa-titulo { font-family: ${titulos}; font-weight: bold; text-indent: 0; margin-bottom: .3em; }`,
      ".ficha .caixa-titulo, .ficha-campos b, .link-cofre { color: #7A5A1E; }",
      "aside p, li p, td p, th p, .ficha-campos, .notas p { text-indent: 0; }",
      "li p { margin: 0 0 .2em; } li.tarefa { list-style: none; }",
      "table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: .9em; }",
      "th, td { border: 1px solid #B9AE9C; padding: .25em .45em; text-align: left; vertical-align: top; } th { background: #EFE8DA; }",
      "td p, th p { margin: 0; text-align: inherit; }",
      "img { max-width: 100%; height: auto; } .img-esquerda { float: left; margin: .2em 1em .5em 0; }",
      ".img-direita { float: right; margin: .2em 0 .5em 1em; } .img-centro, .img-largo { display: block; margin: 1em auto; }",
      "pre { white-space: pre-wrap; font-family: \"Courier New\", monospace; font-size: .85em; }",
      "code { font-family: \"Courier New\", monospace; font-size: .9em; } .tex { font-style: italic; }",
      `.capitular::first-letter { float: left; font-family: ${titulos}; font-size: 3.1em; line-height: .85; margin: .06em .08em 0 0; color: #9A7428; }`,
      ".aviso { font-style: italic; color: #8A5A4A; text-indent: 0; }",
      "a { color: #454E9C; } .notas { margin-top: 2em; border-top: 1px solid #B9AE9C; font-size: .85em; } .notas ol { padding-left: 1.5em; }",
      ".sumario ol { list-style: none; padding: 0; } .sumario .nivel-2 { padding-left: 1.2em; } .sumario .nivel-3 { padding-left: 2.4em; }",
      "hr { border: 0; border-top: 1px solid #99814E; margin: 1.5em 20%; }",
      ...nomeados,
    ].join("\n")
  }
}

const round = (n: number) => Math.round(n * 1000) / 1000

/** O texto do livro com os padrões do Tome (os mesmos do DOCX e das páginas). */
export function textoDoLivro(t: TextoDoLivro | undefined): Required<Omit<TextoDoLivro, "tabelaLarguraToda">> {
  const recuoEm = t?.recuoEm ?? 0
  return {
    corpoPt: t?.corpoPt ?? 10.5, entrelinha: t?.entrelinha ?? 1.4, alinhamento: t?.alinhamento ?? "justificado",
    recuoEm, espacamentoLinhas: t?.espacamentoLinhas ?? (recuoEm ? 0 : 0.5),
    hifenizar: t?.hifenizar ?? (t?.alinhamento === undefined || t.alinhamento === "justificado"),
  }
}

/** `![[Nota]]` sozinho no parágrafo (o mesmo do DOCX). */
export function inclusaoSozinha(no: Node): string | null {
  if (no.childCount !== 1 || no.firstChild!.type.name !== "inclusao") return null
  const alvo = String(no.firstChild!.attrs.alvo)
  return IMAGEM.test(alvo.split("|")[0]!.trim()) ? null : alvo
}

/** Os capítulos em XHTML, o CSS e os arquivos que eles usam (para o EPUB). */
export function publicarCapitulos(capitulos: readonly CapituloParaExportar[], opcoes: OpcoesPublicar, modo: "html" | "epub") {
  const p = new Publicador(opcoes, modo, capitulos)
  const feitos = p.capitulos()
  return { capitulos: feitos, css: p.css(), arquivos: p.arquivos, titulos: p.titulos, arquivoDoCapitulo: (i: number) => p.arquivoDoCapitulo(i) }
}

/**
 * O livro numa página HTML só, que abre em qualquer navegador sem internet: o CSS e as imagens vão dentro do arquivo.
 * Cada capítulo é uma `<section>`; as notas ficam no fim do capítulo, com o link de volta.
 */
export function exportarHtml(capitulos: readonly CapituloParaExportar[], opcoes: OpcoesPublicar = {}): string {
  const { capitulos: feitos, css } = publicarCapitulos(capitulos, opcoes, "html")
  const titulo = opcoes.titulo || feitos[0]?.titulo || "Livro"
  const secoes = feitos.map((c, i) => `<section class="capitulo" id="capitulo-${i + 1}" aria-label="${esc(c.titulo)}">\n${c.corpo}\n</section>`).join("\n")
  return "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"utf-8\"/>\n"
    + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"/>\n<meta name=\"generator\" content=\"Runas-Tome\"/>\n"
    + (opcoes.autor ? `<meta name="author" content="${esc(opcoes.autor)}"/>\n` : "")
    + `<title>${esc(titulo)}</title>\n<style>\n${css}\n</style>\n</head>\n<body>\n<main>\n${secoes}\n</main>\n</body>\n</html>\n`
}
