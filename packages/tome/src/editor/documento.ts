import { Fragment, Schema, type DOMOutputSpec, type MarkSpec, type Node, type NodeSpec } from "prosemirror-model"
import { esquema } from "../nucleo/esquema"

const MARCAS: Record<string, string> = {
  negrito: "strong", italico: "em", tachado: "s", destaque: "mark", codigo: "code",
  sublinhado: "u", sobrescrito: "sup", subscrito: "sub",
}

function atomico(tipo: string, texto: (no: Node) => string, bloco = false): Pick<NodeSpec, "toDOM" | "parseDOM"> {
  const tag = bloco ? "div" : "span"
  return {
    toDOM: no => [tag, {
      "data-tome-atomo": tipo, "data-tome-atributos": JSON.stringify(no.attrs),
      class: bloco ? "tome-bloco" : "tome-atomo",
      ...(tipo === "imagem" ? { role: "img", "aria-label": texto(no) || "Imagem" } : {}),
    }, texto(no)],
    parseDOM: [{ tag: `${tag}[data-tome-atomo="${tipo}"]`, getAttrs: el => {
      try { return JSON.parse(el.dataset.tomeAtributos ?? "{}") as Record<string, unknown> } catch { return false }
    } }],
  }
}

function bloco(tag: string): Pick<NodeSpec, "toDOM" | "parseDOM"> {
  return { toDOM: () => [tag, { class: "tome-bloco" }, 0], parseDOM: [{ tag }] }
}
function invólucro(tag: string): Pick<NodeSpec, "toDOM" | "parseDOM"> {
  return { toDOM: () => [tag, { class: "tome-involucro" }, 0], parseDOM: [{ tag }] }
}
function celula(tag: "td" | "th"): Pick<NodeSpec, "toDOM" | "parseDOM"> {
  return {
    toDOM: no => [tag, { colspan: no.attrs.colspan, rowspan: no.attrs.rowspan }, 0],
    parseDOM: [{ tag, getAttrs: el => ({
      colspan: (el as HTMLTableCellElement).colSpan, rowspan: (el as HTMLTableCellElement).rowSpan,
    }) }],
  }
}

const desenho: Record<string, Pick<NodeSpec, "toDOM" | "parseDOM"> & { tableRole?: string }> = {
  paragrafo: bloco("p"),
  titulo: {
    toDOM: no => [`h${Math.min(6, Math.max(1, Number(no.attrs.nivel) || 1))}`, { class: "tome-bloco" }, 0],
    parseDOM: Array.from({ length: 6 }, (_, i) => ({ tag: `h${i + 1}`, attrs: { nivel: i + 1 } })),
  },
  citacao: invólucro("blockquote"),
  caixa: {
    toDOM: no => ["aside", { class: "tome-involucro", "data-tome-caixa": no.attrs.tipo }, 0],
    parseDOM: [{ tag: "aside[data-tome-caixa]", getAttrs: el => ({ tipo: el.dataset.tomeCaixa }) }],
  },
  caixa_titulo: {
    toDOM: () => ["header", { class: "tome-bloco", "data-tome-titulo-caixa": "" }, 0],
    parseDOM: [{ tag: "header[data-tome-titulo-caixa]" }],
  },
  lista: {
    toDOM: no => ["ul", { class: "tome-involucro", "data-tome-marcador": no.attrs.marcador,
      "data-tome-marcador-visual": no.attrs.marcadorVisual, "data-tome-apertada": no.attrs.apertada ? "sim" : "não" }, 0],
    parseDOM: [{ tag: "ul", getAttrs: el => ({ marcador: el.dataset.tomeMarcador ?? "-",
      marcadorVisual: el.dataset.tomeMarcadorVisual ?? null, apertada: el.dataset.tomeApertada !== "não" }) }],
  },
  lista_numerada: {
    toDOM: no => ["ol", { class: "tome-involucro", start: no.attrs.inicio,
      "data-tome-separador": no.attrs.separador, "data-tome-separador-visual": no.attrs.separadorVisual, "data-tome-apertada": no.attrs.apertada ? "sim" : "não" }, 0],
    parseDOM: [{ tag: "ol", getAttrs: el => ({ inicio: (el as HTMLOListElement).start,
      separador: el.dataset.tomeSeparador === ")" ? ")" : ".", separadorVisual: el.dataset.tomeSeparadorVisual ?? null, apertada: el.dataset.tomeApertada !== "não" }) }],
  },
  item: {
    toDOM: no => ["li", { class: "tome-involucro", ...(no.attrs.tarefa === null ? {} : {
      "data-tome-tarefa": String(no.attrs.tarefa),
      "aria-description": no.attrs.tarefa ? "Tarefa concluída" : "Tarefa pendente",
    }) }, 0],
    parseDOM: [{ tag: "li", getAttrs: el => ({
      tarefa: el.dataset.tomeTarefa === "true" ? true : el.dataset.tomeTarefa === "false" ? false : null,
    }) }],
  },
  bloco_codigo: {
    toDOM: no => ["pre", { class: "tome-bloco", "data-tome-linguagem": no.attrs.linguagem }, 0],
    parseDOM: [{ tag: "pre", preserveWhitespace: "full", getAttrs: el => ({ linguagem: el.dataset.tomeLinguagem ?? "" }) }],
  },
  regua: { toDOM: () => ["hr", { class: "tome-bloco" }], parseDOM: [{ tag: "hr" }] },
  // `tableRole` é o que o prosemirror-tables procura para montar a grade.
  tabela: { tableRole: "table", toDOM: () => ["table", { class: "tome-involucro" }, ["tbody", 0]], parseDOM: [{ tag: "table" }] },
  linha: { tableRole: "row", ...invólucro("tr") },
  celula: { tableRole: "cell", ...celula("td") },
  cabecalho: { tableRole: "header_cell", ...celula("th") },
  quebra: { toDOM: () => ["br"], parseDOM: [{ tag: "br" }] },
  nota: {
    // O número que aparece vem da composição (ordem das chamadas), não do rótulo do Markdown: o rótulo não vai no nome.
    toDOM: no => ["aside", { class: "tome-involucro", "aria-label": "Nota de rodapé", "data-tome-nota": no.attrs.rotulo }, 0],
    parseDOM: [{ tag: "aside[data-tome-nota]", getAttrs: el => ({ rotulo: el.dataset.tomeNota }) }],
  },
  imagem: {
    ...atomico("imagem", no => String(no.attrs.alt || "Imagem")),
    parseDOM: [
      ...atomico("imagem", () => "").parseDOM!,
      { tag: "img[src]", getAttrs: el => ({ src: el.getAttribute("src"), alt: el.getAttribute("alt") ?? "", wiki: false }) },
    ],
  },
  inclusao: atomico("inclusao", no => String(no.attrs.alvo)),
  matematica: atomico("matematica", no => String(no.attrs.tex)),
  matematica_bloco: atomico("matematica_bloco", no => String(no.attrs.tex), true),
  // O sumário é pintado no papel; o bloco é só o lugar dele (para selecionar e apagar).
  sumario: atomico("sumario", () => "", true),
  // Os campos da ficha também são pintados no papel ("3 PM · Feitiço"); editam-se no inspetor.
  ficha_campos: atomico("ficha_campos", () => "", true),
  bruto: atomico("bruto", no => String(no.attrs.md), true),
  html: atomico("html", no => String(no.attrs.md)),
  comentario: atomico("comentario", () => ""),
  nota_ref: atomico("nota_ref", no => String(no.attrs.rotulo ?? "*")),
  referencia: atomico("referencia", no => String(no.attrs.alvo ?? "").replace(/^#\^?/, "")),
}

function marcaDOM(nome: string): Pick<MarkSpec, "toDOM" | "parseDOM"> {
  const tag = MARCAS[nome]
  if (tag) return { toDOM: () => [tag, 0], parseDOM: [{ tag }] }
  const toDOM = (marca: Parameters<NonNullable<MarkSpec["toDOM"]>>[0]): DOMOutputSpec =>
    ["span", { "data-tome-marca": nome, "data-tome-atributos": JSON.stringify(marca.attrs) }, 0]
  return { toDOM, parseDOM: [{ tag: `span[data-tome-marca="${nome}"]`, getAttrs: el => {
    try { return JSON.parse(el.dataset.tomeAtributos ?? "{}") as Record<string, unknown> } catch { return false }
  } }, ...(nome === "link" ? [{ tag: "a[href]", getAttrs: (el: HTMLElement) => ({ href: el.getAttribute("href"), titulo: el.title }) }] : [])] }
}

let nos = esquema.spec.nodes.update("doc", { ...esquema.topNodeType.spec, content: "grupo+" })
for (const [nome, spec] of Object.entries(desenho)) nos = nos.update(nome, { ...nos.get(nome)!, ...spec })
nos = nos.addToEnd("grupo", {
  content: "bloco+", toDOM: () => ["div", { class: "tome-grupo" }, 0],
  parseDOM: [{ tag: "div.tome-grupo" }],
})
let marcas = esquema.spec.marks
esquema.spec.marks.forEach((nome, spec) => { marcas = marcas.update(nome, { ...spec, ...marcaDOM(nome) }) })

export const esquemaDoEditor = new Schema({ nodes: nos, marks: marcas })

type Local = { no: Node; offset: number }
type LocalProjetado = Local & { grupo: Node }
export type GrupoProjetado = { no: Node; conteudo: Node; originais: ReadonlyMap<Node, Local> }
export type IndiceDoDocumento = { doc: Node; localizar: (no: Node) => LocalProjetado | undefined; grupos: GrupoProjetado[] }

export class DocumentoDaVista {
  private origens = new WeakMap<Node, Node>()
  private grupos = new WeakMap<Node, { conteudo: Node; locais: Map<Node, Local> }>()
  private grupoDe = new WeakMap<Node, Node>()
  private indices = new WeakMap<Node, IndiceDoDocumento>()

  private converter(no: Node, destino: Schema): Node {
    if (destino === esquema) {
      const reaproveitado = this.origens.get(no)
      if (reaproveitado) return reaproveitado
    }
    const marcasDoNo = no.marks.map(m => destino.marks[m.type.name].create(m.attrs))
    const filhos: Node[] = []
    no.forEach(n => filhos.push(this.converter(n, destino)))
    const convertido = no.isText ? destino.text(no.text!, marcasDoNo) :
      destino.nodes[no.type.name].create(no.attrs, Fragment.fromArray(filhos), marcasDoNo)
    if (destino === esquema) this.origens.set(no, convertido)
    else this.origens.set(convertido, no)
    return convertido
  }

  abrir(doc: Node): Node {
    const blocos: Node[] = []
    doc.forEach(no => blocos.push(this.converter(no, esquemaDoEditor)))
    const grupos: Node[] = []
    for (let i = 0; i < blocos.length; i += 32) grupos.push(esquemaDoEditor.nodes.grupo.create(null, blocos.slice(i, i + 32)))
    return esquemaDoEditor.topNodeType.create(doc.attrs, grupos)
  }

  private indexarGrupo(grupo: Node) {
    let estado = this.grupos.get(grupo)
    if (estado) return estado
    const blocos: Node[] = [], locais = new Map<Node, Local>()
    grupo.forEach(no => blocos.push(this.converter(no, esquema)))
    grupo.descendants((no, offset) => {
      if (no.isText) return
      const original = this.origens.get(no)!
      locais.set(original, { no, offset })
      this.grupoDe.set(original, grupo)
    })
    estado = { conteudo: esquema.topNodeType.create(null, blocos), locais }
    this.grupos.set(grupo, estado)
    return estado
  }

  projetar(doc: Node): IndiceDoDocumento {
    const cache = this.indices.get(doc)
    if (cache) return cache
    const offsets = new Map<Node, number>(), grupos: GrupoProjetado[] = []
    doc.forEach((grupo, offset) => {
      const dados = this.indexarGrupo(grupo)
      offsets.set(grupo, offset + 1)
      grupos.push({ no: grupo, conteudo: dados.conteudo, originais: dados.locais })
    })
    const localizar = (no: Node): LocalProjetado | undefined => {
      const grupo = this.grupoDe.get(no)
      const base = grupo && offsets.get(grupo)
      if (grupo && base !== undefined) {
        const local = this.grupos.get(grupo)?.locais.get(no)
        if (local) return { no: local.no, offset: base + local.offset, grupo }
      }
      // Um grupo novo pode ter movido o mesmo nó de um documento mantido no histórico.
      for (const [g, topo] of offsets) {
        const local = this.grupos.get(g)?.locais.get(no)
        if (local) return { no: local.no, offset: topo + local.offset, grupo: g }
      }
    }
    let plano: Node | undefined
    const indice: IndiceDoDocumento = {
      get doc() {
        if (!plano) {
          const blocos: Node[] = []
          for (const { conteudo } of grupos) conteudo.forEach(no => blocos.push(no))
          plano = esquema.topNodeType.create(doc.attrs, blocos)
        }
        return plano
      },
      localizar, grupos,
    }
    this.indices.set(doc, indice)
    return indice
  }

  origem(no: Node): Node | undefined { return this.origens.get(no) }
}
