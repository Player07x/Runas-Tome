/**
 * Lê o `.md` de um capítulo e monta o documento do Tome. Guarda também, para cada bloco do `.md`, o texto-fonte
 * exato: ao salvar, os blocos que não mudaram voltam byte a byte (o Codex não regrava o que não mudou, e o Obsidian
 * não vê o Tome reformatar o que ele escreveu).
 *
 * O HTML do dialeto do Codex (`<u>`, `<span style>`, `<p align>`, `<div class="quebra-pagina">`…) vira formatação
 * do documento. O bloco que tinha esse HTML fica marcado como `convertido`: ao salvar, ele sai em Markdown básico e a
 * formatação vai para o auxiliar. HTML que o Tome não entende fica guardado como está.
 */
import { lerCampos, tipoDaFicha } from "../fichas"
import type { SyntaxNode } from "@lezer/common"
import { Fragment, type Mark, type Node } from "prosemirror-model"
import { esquema, marcaAux } from "../esquema"
import { leitor } from "./sintaxe"

/** Um bloco do `.md`: o texto-fonte, o que vinha antes dele (linhas em branco) e os nós que ele virou. */
export type BlocoFonte = { fonte: string; separador: string; nos: Node[]; convertido: boolean }

/** Tudo o que é preciso para escrever o `.md` de volta sem mexer no que não mudou. */
export type Fonte = { bom: boolean; crlf: boolean; frontmatter: string; blocos: BlocoFonte[]; final: string }

export type Lido = { doc: Node; fonte: Fonte }

const FRONTMATTER = /^---[ \t]*\n(?:[\s\S]*?\n)?---[ \t]*(?:\n|$)/
export const POSICOES = new Set(["esquerda", "centro", "direita", "largo"])
const IMAGEM = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i
const TAMANHO = /^(\d+)(?:x(\d+))?$/

/** Separa o frontmatter (com as cercas e a quebra de linha) do resto do texto. */
export function separarFrontmatter(md: string): { frontmatter: string; corpo: string } {
  const m = FRONTMATTER.exec(md)
  return m ? { frontmatter: m[0], corpo: md.slice(m[0].length) } : { frontmatter: "", corpo: md }
}

const ENTIDADES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™", hellip: "…",
  mdash: "—", ndash: "–", laquo: "«", raquo: "»", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", middot: "·",
  times: "×", deg: "°", sect: "§", para: "¶", shy: "­", ensp: " ", emsp: " ", thinsp: " ",
}

function entidade(s: string): string {
  const num = /^&#(x[0-9a-f]+|\d+);$/i.exec(s)
  if (num) {
    const n = num[1][0].toLowerCase() === "x" ? parseInt(num[1].slice(1), 16) : parseInt(num[1], 10)
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "�"
  }
  return ENTIDADES[s.slice(1, -1)] ?? s
}

/** Divide o texto depois de `![[` ou do `![…]` em alvo, texto alternativo, posição e tamanho (ADR 0012 do Codex). */
export function partesImagem(partes: string[]): { alt: string; posicao: string | null; largura: number | null; altura: number | null } {
  const resto = [...partes]
  let largura: number | null = null, altura: number | null = null, posicao: string | null = null
  const t = TAMANHO.exec(resto[resto.length - 1] ?? "")
  if (t && resto.length) { resto.pop(); largura = Number(t[1]); altura = t[2] ? Number(t[2]) : null }
  if (resto.length && POSICOES.has(resto[resto.length - 1])) posicao = resto.pop()!
  return { alt: resto.join("|"), posicao, largura, altura }
}

/** O estilo de um `<span style>` do Codex, ou null se tiver algo que o Tome não sabe guardar. */
function estiloDoSpan(style: string): Record<string, string | boolean> | null {
  const out: Record<string, string | boolean> = {}
  for (const decl of style.split(";")) {
    if (!decl.trim()) continue
    const [k, ...v] = decl.split(":")
    const valor = v.join(":").trim()
    switch (k.trim().toLowerCase()) {
      case "color": out.cor = valor; break
      case "font-size": out.tamanho = valor; break
      case "font-family": out.fonte = valor.replace(/^['"]|['"]$/g, ""); break
      case "font-variant": if (valor === "small-caps") out.versalete = true; else return null; break
      default: return null
    }
  }
  return Object.keys(out).length ? out : null
}

/** Espaço e tabulação que vieram de entidade, enquanto a linha é montada. */
const ESPACO = "\uE001", TAB = "\uE002", CIRC = "\uE003", NBSP = "\uE004"
/** Texto que não perde os espaços das pontas (código, texto de link do cofre, entidades). */
const literal = (t: string) => t.replace(/[ \t\u00a0]/g, x => (x === " " ? ESPACO : x === "\t" ? TAB : NBSP))

type Pilha = { tag: string; marca: Mark | null; convertida: boolean }

/** Elementos do HTML que não têm fechamento. */
const VAZIOS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"])

class Leitor {
  convertido = false
  private pilha: Pilha[] = []
  private capitular = false
  private inicioLinha = true
  private saida: Node[] = []

  constructor(private md: string) {}

  /**
   * Dentro de uma célula de tabela, `\|` é a barra (até dentro de código e de links do cofre, como no Obsidian:
   * `[[Runas\|apelido]]`). Fora dela o texto vai como está.
   */
  emTabela = false
  private fatia(de: number, ate?: number) {
    const t = this.md.slice(de, ate)
    return this.emTabela ? t.replace(/\\\|/g, "|") : t
  }
  private s(no: { from: number; to: number }) { return this.fatia(no.from, no.to) }

  // ---------- linha ----------

  /** As marcas do HTML aberto. Spans de estilo aninhados (cor por fora, tamanho por dentro) viram uma marca só. */
  private marcasHtml(): Mark[] {
    const out: Mark[] = []
    let estilo: Record<string, unknown> | null = null
    for (const p of this.pilha) {
      if (!p.marca) continue
      if (p.marca.type !== esquema.marks.estilo_texto) { out.push(p.marca); continue }
      for (const [k, v] of Object.entries(p.marca.attrs)) if (v !== null && v !== false) (estilo ??= {})[k] = v
    }
    if (estilo) out.push(esquema.marks.estilo_texto.create(estilo))
    return out
  }

  private texto(t: string, marcas: readonly Mark[]) {
    if (!t) return
    const todas = [...marcas, ...this.marcasHtml()]
    const linhas = t.split("\n")
    linhas.forEach((linha, i) => {
      if (i > 0) {
        this.aparaFim()
        this.saida.push(esquema.nodes.quebra.create({ suave: true, forma: "" }))
        this.inicioLinha = true
      }
      if (this.inicioLinha) linha = linha.replace(/^[ \t]+/, "")
      if (linha) { this.saida.push(esquema.text(linha, Mark_sort(todas))); this.inicioLinha = false }
    })
  }

  private atomo(no: Node) { this.saida.push(no); this.inicioLinha = false }

  /** Tira os espaços do fim do último texto (antes de uma quebra ou no fim do bloco). */
  private aparaFim() {
    const ult = this.saida[this.saida.length - 1]
    if (!ult?.isText) return
    const t = ult.text!.replace(/[ \t]+$/, "")
    if (t) this.saida[this.saida.length - 1] = esquema.text(t, ult.marks)
    else this.saida.pop()
  }

  private html(tag: string) {
    const atomo = () => this.atomo(esquema.nodes.html.create({ md: tag }))
    const fecha = /^<\/([a-z][a-z0-9]*)\s*>$/i.exec(tag)
    if (fecha) {
      const i = this.pilha.map(p => p.tag).lastIndexOf(fecha[1].toLowerCase())
      const p = i >= 0 ? this.pilha.splice(i, 1)[0] : null
      if (!p?.convertida) atomo()
      return
    }
    const abre = /^<([a-z][a-z0-9]*)((?:\s+[^>]*?)?)\s*(\/?)>$/i.exec(tag)
    if (!abre) { atomo(); return }
    const nome = abre[1].toLowerCase(), attrs = abre[2].trim(), sozinho = abre[3] === "/" || VAZIOS.has(nome)
    // <br> não é fim de linha: o espaço depois dele é texto
    if (nome === "br") { this.atomo(esquema.nodes.quebra.create({ suave: false, forma: tag })); return }
    const m = esquema.marks
    const simples: Record<string, Mark> = {
      u: m.sublinhado.create(), ins: m.sublinhado.create(), sup: m.sobrescrito.create(), sub: m.subscrito.create(),
      s: m.tachado.create(), del: m.tachado.create(), strike: m.tachado.create(), b: m.negrito.create(),
      strong: m.negrito.create(), i: m.italico.create(), em: m.italico.create(), mark: m.destaque.create(),
    }
    if (!sozinho && !attrs && simples[nome]) {
      this.pilha.push({ tag: nome, marca: simples[nome], convertida: true })
      // só o que vai para o auxiliar faz o bloco migrar; <strong> e <em> são do Markdown e podem ficar
      if (marcaAux(simples[nome].type.name)) this.convertido = true
      return
    }
    if (!sozinho && nome === "span") {
      if (/^class\s*=\s*"capitular"$/i.test(attrs)) {
        this.capitular = true
        this.pilha.push({ tag: "span", marca: null, convertida: true })
        this.convertido = true
        return
      }
      const st = /^style\s*=\s*"([^"]*)"$/i.exec(attrs)
      const estilo = st ? estiloDoSpan(st[1]) : null
      if (estilo) { this.pilha.push({ tag: "span", marca: m.estilo_texto.create(estilo), convertida: true }); this.convertido = true; return }
    }
    // HTML que o Tome não entende fica como está, e o fechamento correspondente também
    if (!sozinho) this.pilha.push({ tag: nome, marca: null, convertida: false })
    atomo()
  }

  /** Converte os filhos de `no` entre `de` e `ate`. O texto entre os filhos é texto do documento. */
  private linha(no: SyntaxNode, de: number, ate: number, marcas: readonly Mark[]) {
    let pos = de
    for (let c = no.firstChild; c; c = c.nextSibling) {
      if (c.to <= de || c.from >= ate) continue
      if (c.from > pos) this.texto(this.fatia(pos, c.from), marcas)
      this.elemento(c, marcas)
      pos = Math.max(pos, c.to)
    }
    if (ate > pos) this.texto(this.fatia(pos, ate), marcas)
  }

  private elemento(c: SyntaxNode, marcas: readonly Mark[]) {
    const m = esquema.marks, n = esquema.nodes
    const com = (mk: Mark) => [...marcas, mk]
    switch (c.name) {
      case "QuoteMark": this.inicioLinha = true; return
      case "HeaderMark": case "ListMark": case "TaskMarker": case "EmphasisMark": case "CodeMark": case "LinkMark":
      case "StrikethroughMark": case "DestaqueMarca": case "LinkCofreMarca": case "TableDelimiter":
        return
      case "Emphasis": this.linha(c, c.from, c.to, com(m.italico.create())); return
      case "StrongEmphasis": this.linha(c, c.from, c.to, com(m.negrito.create())); return
      case "Strikethrough": this.linha(c, c.from, c.to, com(m.tachado.create())); return
      case "Destaque": this.linha(c, c.from, c.to, com(m.destaque.create())); return
      case "InlineCode": {
        const marcasC = c.getChildren("CodeMark")
        let t = this.fatia(marcasC[0]?.to ?? c.from, marcasC[1]?.from ?? c.to).replace(/\n/g, " ")
        if (/^ .*[^ ].* $/.test(t)) t = t.slice(1, -1)
        if (t) { this.saida.push(esquema.text(literal(t), Mark_sort([...marcas, ...this.marcasHtml(), m.codigo.create()]))); this.inicioLinha = false }
        return
      }
      case "Link": {
        const url = c.getChild("URL"), lm = c.getChildren("LinkMark")
        if (!url) {
          if (c.getChild("LinkLabel")) { this.atomo(n.html.create({ md: this.s(c) })); return }
          // [texto] sem endereço: o Markdown mostra os colchetes como texto
          this.texto("[", marcas)
          this.linha(c, lm[0].to, lm[1]?.from ?? c.to, marcas)
          this.texto(this.fatia(lm[1]?.from ?? c.to, c.to), marcas)
          return
        }
        let href = this.s(url)
        if (href.startsWith("<") && href.endsWith(">")) href = href.slice(1, -1)
        const tit = c.getChild("LinkTitle")
        const titulo = tit ? this.s(tit).slice(1, -1) : null
        this.linha(c, lm[0].to, lm[1].from, com(m.link.create({ href: desescapar(href), titulo })))
        return
      }
      case "Image": {
        const url = c.getChild("URL"), lm = c.getChildren("LinkMark")
        if (!url) { this.atomo(n.html.create({ md: this.s(c) })); return }
        const alt = this.fatia(lm[0].to, lm[1].from)
        let src = this.s(url)
        if (src.startsWith("<") && src.endsWith(">")) src = src.slice(1, -1)
        this.atomo(n.imagem.create({ src: desescapar(src), wiki: false, ...partesImagem(alt ? alt.split("|") : []) }))
        return
      }
      case "Inclusao": {
        const dentro = this.fatia(c.from + 3, c.to - 2)
        const [alvo, ...partes] = dentro.split("|")
        if (IMAGEM.test(alvo.trim())) this.atomo(n.imagem.create({ src: alvo.trim(), wiki: true, ...partesImagem(partes) }))
        else this.atomo(n.inclusao.create({ alvo: dentro }))
        return
      }
      case "LinkCofre": {
        const dentro = this.fatia(c.from + 2, c.to - 2)
        const barra = dentro.indexOf("|")
        const alvo = barra < 0 ? dentro : dentro.slice(0, barra)
        const mostrado = barra < 0 ? dentro : dentro.slice(barra + 1)
        // Sem apelido e para o próprio capítulo, é uma referência cruzada (o Tome escreve o texto dela).
        if (barra < 0 && /^#\^?[^#\s^]/.test(alvo)) { this.atomo(n.referencia.create({ alvo })); return }
        if (mostrado) { this.saida.push(esquema.text(literal(mostrado), Mark_sort([...marcas, ...this.marcasHtml(), m.link_cofre.create({ alvo })]))); this.inicioLinha = false }
        else this.atomo(n.html.create({ md: this.s(c) }))
        return
      }
      case "NotaRef": this.atomo(n.nota_ref.create({ rotulo: this.fatia(c.from + 2, c.to - 1) })); return
      case "NotaInline": this.atomo(n.nota_ref.create({ rotulo: null, texto: this.fatia(c.from + 2, c.to - 1) })); return
      case "Comentario": {
        const t = this.s(c)
        this.atomo(n.comentario.create({ texto: t.endsWith("%%") && t.length >= 4 ? t.slice(2, -2) : t.slice(2) }))
        return
      }
      case "Matematica": {
        const t = this.s(c), d = t.startsWith("$$") ? 2 : 1
        this.atomo(n.matematica.create({ tex: t.slice(d, -d) }))
        return
      }
      case "Escape": { const t = this.fatia(c.from + 1, c.to); this.texto(t === "^" ? CIRC : t, marcas); return }
      // espaço vindo de entidade (&#32;) é texto: não some na ponta da linha como o espaço solto
      case "Entity": this.texto(literal(entidade(this.s(c))), marcas); return
      case "HardBreak": {
        const t = this.s(c)
        this.aparaFim()
        this.atomo(n.quebra.create({ suave: false, forma: t.startsWith("\\") ? "\\" : t.replace(/\n$/, "") }))
        this.inicioLinha = true
        return
      }
      case "HTMLTag": this.html(this.s(c)); return
      case "URL": {
        const t = this.s(c)
        this.saida.push(esquema.text(t, Mark_sort([...marcas, ...this.marcasHtml(), m.link.create({ href: /^www\./i.test(t) ? `http://${t}` : t, auto: "nu" })])))
        this.inicioLinha = false
        return
      }
      case "Autolink": {
        const url = c.getChild("URL")
        const t = url ? this.s(url) : this.fatia(c.from + 1, c.to - 1)
        const href = /^[^@\s]+@[^@\s]+$/.test(t) && !/^[a-z][a-z0-9+.-]*:/i.test(t) ? `mailto:${t}` : t
        this.saida.push(esquema.text(t, Mark_sort([...marcas, ...this.marcasHtml(), m.link.create({ href, auto: "<>" })])))
        this.inicioLinha = false
        return
      }
      default:
        this.atomo(n.html.create({ md: this.s(c) }))
    }
  }

  /** Monta um bloco de texto (parágrafo, título…) com o conteúdo de `no` entre `de` e `ate`. */
  textual(tipo: string, attrs: Record<string, unknown>, no: SyntaxNode | null, de: number, ate: number): Node {
    this.pilha = []
    this.capitular = false
    this.inicioLinha = true
    this.saida = []
    if (no && ate > de) this.linha(no, de, ate, [])
    this.aparaFim()
    this.saida = juntar(this.saida)
    // ^id do Obsidian no fim do bloco (o `\^` escapado não conta: ele está como CIRC até o fim)
    let ancora: string | null = null
    const ult = this.saida[this.saida.length - 1]
    let mAncora = ult?.isText && ult.marks.length === 0 ? /(?:^|\s)\^([A-Za-z0-9-]+)$/.exec(ult.text!) : null
    // `^id` sem espaço antes só vale no começo de uma linha (depois de uma quebra ou no começo do bloco)
    const antes = this.saida[this.saida.length - 2]
    if (mAncora && mAncora.index === 0 && !/^\s/.test(mAncora[0]) && antes && antes.type.name !== "quebra") mAncora = null
    if (mAncora && tipo !== "bloco_codigo") {
      ancora = mAncora[1]
      const resto = ult!.text!.slice(0, mAncora.index).replace(/[ \t]+$/, "")
      if (resto) this.saida[this.saida.length - 1] = esquema.text(resto, ult!.marks)
      else this.saida.pop()
    }
    const extra: Record<string, unknown> = {}
    if (ancora) extra.ancora = ancora
    if (this.capitular && tipo === "paragrafo") extra.capitular = true
    const filhos = this.saida.map(f => (f.isText && /[\uE001-\uE004]/.test(f.text!) ? esquema.text(f.text!.replace(/\uE001/g, " ").replace(/\uE002/g, "\t").replace(/\uE003/g, "^").replace(/\uE004/g, "\u00a0"), f.marks) : f))
    return esquema.nodes[tipo].create({ ...attrs, ...extra }, Fragment.fromArray(filhos))
  }
}

/** A ordem das marcas segue o esquema (o ProseMirror exige). */
function Mark_sort(marcas: readonly Mark[]): readonly Mark[] {
  let out: readonly Mark[] = []
  for (const mk of marcas) out = mk.addToSet(out)
  return out
}

/** Junta textos vizinhos com as mesmas marcas. */
function juntar(nos: Node[]): Node[] {
  const out: Node[] = []
  for (const no of nos) {
    const ant = out[out.length - 1]
    if (ant?.isText && no.isText && ant.sameMarkup(no)) out[out.length - 1] = esquema.text(ant.text! + no.text!, ant.marks)
    else out.push(no)
  }
  return out
}

/** Tira as barras de escape de um endereço (`\(` vira `(`). */
const desescapar = (s: string) => s.replace(/\\([!-/:-@[-`{-~])/g, "$1")

const LINHA_EM_BRANCO = /\n[ \t>]*\n/

/** Marcas de bloco que aparecem como filhos (o `>` de cada linha, o `-` do item…) e não são conteúdo. */
const MARCADORES = new Set(["QuoteMark", "ListMark", "NotaDefMarca"])

class Blocos {
  private quebra: string | null = null
  constructor(private md: string, private lt: Leitor) {}

  private s(no: { from: number; to: number }) { return this.md.slice(no.from, no.to) }

  filhos(pai: SyntaxNode): Node[] {
    const out: Node[] = []
    for (let c = pai.firstChild; c; c = c.nextSibling) if (!MARCADORES.has(c.name)) out.push(...this.bloco(c))
    return out
  }

  /** Põe a quebra de página pendente no primeiro bloco de texto. */
  private comQuebra(nos: Node[]): Node[] {
    if (!this.quebra || !nos.length) return nos
    const [primeiro, ...resto] = nos
    if (primeiro.type.name !== "paragrafo" && primeiro.type.name !== "titulo") return nos
    const q = this.quebra
    this.quebra = null
    return [primeiro.type.create({ ...primeiro.attrs, quebraAntes: q }, primeiro.content), ...resto]
  }

  bloco(no: SyntaxNode): Node[] { return this.comQuebra(this.bloco0(no)) }

  private bloco0(no: SyntaxNode): Node[] {
    const n = esquema.nodes, lt = this.lt
    const titulo = /^(?:ATXHeading(\d)|SetextHeading(\d))$/.exec(no.name)
    if (titulo) {
      const nivel = Number(titulo[1] ?? titulo[2])
      const marcas = no.getChildren("HeaderMark")
      let de = no.from, ate = no.to
      if (titulo[1]) {
        de = marcas[0] ? marcas[0].to : no.from
        if (marcas.length > 1) ate = marcas[marcas.length - 1].from
      } else if (marcas.length) ate = marcas[marcas.length - 1].from
      return [lt.textual("titulo", { nivel }, no, de, ate)]
    }
    switch (no.name) {
      case "Paragraph": return [lt.textual("paragrafo", {}, no, no.from, no.to)]
      case "Blockquote": return [this.citacao(no)]
      case "BulletList": case "OrderedList": return [this.lista(no)]
      case "FencedCode": case "CodeBlock": {
        const info = no.getChild("CodeInfo")
        const texto = no.getChildren("CodeText").map(c => this.s(c)).join("")
        const linguagem = info ? this.s(info) : ""
        if (no.name === "FencedCode" && (linguagem === "table-of-contents" || linguagem === "toc")) {
          return [n.sumario.create({ linguagem, opcoes: texto })]
        }
        return [n.bloco_codigo.create({ linguagem }, texto ? esquema.text(texto) : undefined)]
      }
      case "HorizontalRule": return [n.regua.create()]
      case "Table": return [this.tabela(no)]
      case "HTMLBlock": return this.htmlBloco(no)
      case "MatematicaBloco": {
        const t = this.s(no).replace(/^\$\$[ \t]*\n?/, "").replace(/\n?[ \t]*\$\$[ \t]*$/, "")
        return [n.matematica_bloco.create({ tex: t })]
      }
      case "NotaDef": {
        const marca = no.getChild("NotaDefMarca")
        const rotulo = marca ? /^\[\^([^\]]+)\]/.exec(this.s(marca))![1] : "1"
        const filhos = this.filhos(no)
        return [n.nota.create({ rotulo }, filhos.length ? filhos : [n.paragrafo.create()])]
      }
      default: return [n.bruto.create({ md: this.s(no) })]
    }
  }

  private citacao(no: SyntaxNode): Node {
    const n = esquema.nodes
    const primeiro = no.getChild("Paragraph")
    const m = primeiro && primeiro.from === firstBlock(no)?.from ? /^\[!([^\]\s]+)\]([+-]?)[ \t]*/.exec(this.md.slice(primeiro.from, primeiro.to)) : null
    if (!primeiro || !m) {
      const filhos = this.filhos(no)
      return n.citacao.create(null, filhos.length ? filhos : [n.paragrafo.create()])
    }
    // Callout: a primeira linha é o título; o resto do parágrafo e os blocos seguintes são o corpo
    const fimLinha = this.md.indexOf("\n", primeiro.from)
    const fimTitulo = fimLinha < 0 || fimLinha > primeiro.to ? primeiro.to : fimLinha
    const titulo = this.lt.textual("caixa_titulo", {}, primeiro, primeiro.from + m[0].length, fimTitulo)
    const corpo: Node[] = []
    // Numa ficha, o resto do primeiro parágrafo (logo abaixo do título) são os campos, se for só `**Rótulo:** valor`.
    const restoMd = fimTitulo < primeiro.to ? this.md.slice(fimTitulo + 1, primeiro.to) : ""
    const linhasCampos = restoMd.split("\n").map(l => l.replace(/^[ \t]*(?:>[ \t]?)*/, "")).join("\n")
    const campos = tipoDaFicha(m[1]) && restoMd ? lerCampos(linhasCampos) : null
    if (campos) corpo.push(n.ficha_campos.create({ campos, md: linhasCampos.trim() }))
    else if (fimTitulo < primeiro.to) corpo.push(this.lt.textual("paragrafo", {}, primeiro, fimTitulo + 1, primeiro.to))
    for (let c = primeiro.nextSibling; c; c = c.nextSibling) if (!MARCADORES.has(c.name)) corpo.push(...this.bloco(c))
    return n.caixa.create({ tipo: m[1], dobra: m[2] || null }, [titulo, ...corpo])
  }

  private lista(no: SyntaxNode): Node {
    const n = esquema.nodes
    const itens = no.getChildren("ListItem")
    const marca = itens[0]?.getChild("ListMark")
    const textoMarca = marca ? this.s(marca) : "-"
    let apertada = true
    for (let i = 1; i < itens.length; i++) if (LINHA_EM_BRANCO.test(this.md.slice(itens[i - 1].to, itens[i].from))) apertada = false
    const nos = itens.map(it => {
      let tarefa: boolean | null = null
      const blocos: Node[] = []
      let anterior: SyntaxNode | null = null
      for (let c = it.firstChild; c; c = c.nextSibling) {
        if (MARCADORES.has(c.name)) continue
        if (anterior && LINHA_EM_BRANCO.test(this.md.slice(anterior.to, c.from))) apertada = false
        anterior = c
        if (c.name === "Task") {
          const tm = c.getChild("TaskMarker")
          tarefa = tm ? /\[[xX]\]/.test(this.s(tm)) : false
          blocos.push(this.lt.textual("paragrafo", {}, c, tm ? tm.to : c.from, c.to))
        } else blocos.push(...this.bloco(c))
      }
      if (!blocos.length || blocos[0].type.name !== "paragrafo") blocos.unshift(n.paragrafo.create())
      return n.item.create({ tarefa }, blocos)
    })
    if (no.name === "OrderedList") {
      const mm = /^(\d+)([.)])$/.exec(textoMarca)
      return n.lista_numerada.create({ apertada, inicio: mm ? Number(mm[1]) : 1, separador: mm ? mm[2] : "." }, nos)
    }
    return n.lista.create({ apertada, marcador: textoMarca }, nos)
  }

  private tabela(no: SyntaxNode): Node {
    const n = esquema.nodes
    const cab = no.getChild("TableHeader")
    // a linha de alinhamento é o TableDelimiter filho direto da tabela
    let alinhamentos: (string | null)[] = []
    for (let c = no.firstChild; c; c = c.nextSibling) {
      if (c.name !== "TableDelimiter") continue
      alinhamentos = this.s(c).trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(x => {
        const t = x.trim()
        return /^:-+:$/.test(t) ? "centro" : /^:-+$/.test(t) ? "esquerda" : /^-+:$/.test(t) ? "direita" : null
      })
    }
    const colunas = alinhamentos.length || (cab ? this.celulas(cab).length : 1)
    const linha = (row: SyntaxNode, tipo: "celula" | "cabecalho") => {
      const cel = this.celulas(row).slice(0, colunas)
      while (cel.length < colunas) cel.push(null)
      return n.linha.create(null, cel.map(c => n[tipo].create(null, c ? this.lt.textual("paragrafo", {}, c, c.from, c.to) : n.paragrafo.create())))
    }
    this.lt.emTabela = true
    const linhas = [cab ? linha(cab, "cabecalho") : null, ...no.getChildren("TableRow").map(r => linha(r, "celula"))].filter((x): x is Node => !!x)
    this.lt.emTabela = false
    return n.tabela.create({ alinhamentos }, linhas)
  }

  /** As células de uma linha da tabela (null para a vazia). A barra antes da primeira célula não abre uma vazia. */
  private celulas(row: SyntaxNode): (SyntaxNode | null)[] {
    const out: (SyntaxNode | null)[] = []
    let celula: SyntaxNode | null = null, inicio = true
    for (let c = row.firstChild; c; c = c.nextSibling) {
      if (c.name === "TableDelimiter") {
        if (!inicio || celula) out.push(celula)
        celula = null
        inicio = false
      } else if (c.name === "TableCell") celula = c
    }
    if (celula) out.push(celula)
    return out
  }

  private htmlBloco(no: SyntaxNode): Node[] {
    const n = esquema.nodes, t = this.s(no).trim()
    // <br> sozinho na linha é um parágrafo só com a quebra
    if (/^<br\s*\/?>$/i.test(t)) return [n.paragrafo.create(null, n.quebra.create({ suave: false, forma: t }))]
    const q = /^<div class="quebra-(pagina|coluna)">\s*<\/div>$/i.exec(t)
    if (q) { this.quebra = q[1].toLowerCase(); this.lt.convertido = true; return [] }
    const p = /^<p align="(left|center|right|justify)">([\s\S]*)<\/p>$/i.exec(t)
    if (p && !/<\/?p[\s>]/i.test(p[2])) {
      const dentro = lerMarkdown(p[2].trim()).doc.firstChild
      if (dentro?.type.name === "paragrafo" && lerMarkdown(p[2].trim()).doc.childCount === 1) {
        this.lt.convertido = true
        const alinhamento = { left: "esquerda", center: "centro", right: "direita", justify: "justificado" }[p[1].toLowerCase()]!
        return [n.paragrafo.create({ ...dentro.attrs, alinhamento }, dentro.content)]
      }
    }
    return [n.bruto.create({ md: this.s(no) })]
  }
}

function firstBlock(no: SyntaxNode): SyntaxNode | null {
  for (let c = no.firstChild; c; c = c.nextSibling) if (!MARCADORES.has(c.name)) return c
  return null
}

/** Lê o `.md` inteiro (com frontmatter) e devolve o documento e a fonte de cada bloco. */
export function lerMarkdown(original: string): Lido {
  const bom = original.startsWith("﻿")
  let md = bom ? original.slice(1) : original
  const crlf = md.includes("\r\n") && !/(^|[^\r])\n/.test(md)
  if (crlf) md = md.replace(/\r\n/g, "\n")
  const { frontmatter, corpo } = separarFrontmatter(md)
  const arvore = leitor.parse(corpo)
  const blocos: BlocoFonte[] = []
  const nos: Node[] = []
  let fim = 0
  const topo = arvore.topNode
  const lt = new Leitor(corpo)
  const bl = new Blocos(corpo, lt)
  for (let c = topo.firstChild; c; c = c.nextSibling) {
    lt.convertido = false
    const feitos = bl.bloco(c)
    blocos.push({ fonte: corpo.slice(c.from, c.to), separador: corpo.slice(fim, c.from), nos: feitos, convertido: lt.convertido })
    nos.push(...feitos)
    fim = c.to
  }
  const doc = esquema.nodes.doc.create(null, nos.length ? nos : [esquema.nodes.paragrafo.create()])
  return { doc, fonte: { bom, crlf, frontmatter, blocos, final: corpo.slice(fim) } }
}
