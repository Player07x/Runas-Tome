/**
 * Links automáticos: os nomes que o anfitrião conhece (no app sozinho, os títulos do próprio livro) ficam sublinhados
 * de leve no texto, sem mudar o documento. Ctrl + clique ou Alt+Enter abre o nome.
 *
 * O sublinhado é um realce do CSS (`::highlight`), não uma decoração do ProseMirror: uma decoração partiria as peças de
 * linha que o motor de páginas posiciona, e a parte de depois do nome sairia do lugar.
 */
import { Plugin, PluginKey, type EditorState, type Transaction } from "prosemirror-state"
import type { Node } from "prosemirror-model"
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view"

export type LinksAutomaticos = {
  /** Os nomes que viram link. Nomes com menos de 3 letras, ou que não começam e terminam em letra ou número, ficam fora. */
  nomes: readonly string[]
  /** Abre o nome (no app sozinho: o capítulo e o título com esse nome). */
  abrir: (nome: string) => void
}

export type Ocorrencia = { de: number; ate: number; nome: string }

type Busca = { re: RegExp; porChave: Map<string, string> }
type Estado = { busca: Busca | null; achados: DecorationSet }

/** Título e bloco de código não ganham link; links que já existem e código no meio do texto também não. */
const SEM_LINK_BLOCO = new Set(["titulo", "bloco_codigo"])
const SEM_LINK_MARCA = new Set(["link", "link_cofre", "codigo"])
const BORDA = /^[\p{L}\p{N}].*[\p{L}\p{N}]$/su
const NOME_DO_REALCE = "tome-link-auto"

export const chaveLinks = new PluginKey<Estado>("tome-links-automaticos")

/** Mesma comparação do Localizar: sem diferença de maiúsculas e com os espaços juntados. */
export function chaveDoNome(nome: string): string {
  return nome.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR")
}

export function montarBusca(nomes: readonly string[]): Busca | null {
  const porChave = new Map<string, string>()
  for (const bruto of nomes) {
    const nome = bruto.normalize("NFC").replace(/\s+/g, " ").trim()
    if (nome.length < 3 || !BORDA.test(nome)) continue
    const chave = chaveDoNome(nome)
    if (!porChave.has(chave)) porChave.set(chave, nome)
  }
  if (!porChave.size) return null
  // Os mais longos primeiro: "Forja de Brokk" ganha de "Brokk" no mesmo lugar.
  const partes = [...porChave.values()].sort((a, b) => b.length - a.length)
    .map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"))
  return { re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${partes.join("|")})(?![\\p{L}\\p{N}])`, "giu"), porChave }
}

/**
 * Os nomes dentro de um bloco de texto. Cada nó em linha ocupa no texto o mesmo tanto que no documento; átomos e
 * trechos que não ganham link viram um caractere que nenhum nome atravessa.
 */
export function acharNoBloco(bloco: Node, inicio: number, busca: Busca): Ocorrencia[] {
  let texto = ""
  bloco.forEach(filho => {
    texto += filho.isText && !filho.marks.some(m => SEM_LINK_MARCA.has(m.type.name)) ? filho.text! : "\uFFFC".repeat(filho.nodeSize)
  })
  const achados: Ocorrencia[] = []
  busca.re.lastIndex = 0
  for (const m of texto.matchAll(busca.re)) {
    const nome = busca.porChave.get(chaveDoNome(m[0]))
    if (nome) achados.push({ de: inicio + 1 + m.index, ate: inicio + 1 + m.index + m[0].length, nome })
  }
  return achados
}

function decoracoes(achados: Ocorrencia[]): Decoration[] {
  return achados.map(a => Decoration.inline(a.de, a.ate, {}, { nome: a.nome }))
}

function blocoComLink(no: Node, pai: Node | null): boolean {
  return no.isTextblock && !SEM_LINK_BLOCO.has(no.type.name) && !(pai && SEM_LINK_BLOCO.has(pai.type.name))
}

export function acharNoDocumento(doc: Node, busca: Busca | null): DecorationSet {
  if (!busca) return DecorationSet.empty
  const todas: Decoration[] = []
  doc.descendants((no, pos, pai) => {
    if (!no.isTextblock) return true
    if (blocoComLink(no, pai)) todas.push(...decoracoes(acharNoBloco(no, pos, busca)))
    return false
  })
  return DecorationSet.create(doc, todas)
}

/** Só os blocos que a transação tocou são procurados de novo; o resto só muda de posição. */
function atualizar(estado: Estado, tr: Transaction): Estado {
  let achados = estado.achados.map(tr.mapping, tr.doc)
  if (!estado.busca) return { ...estado, achados }
  const faixas: [number, number][] = []
  tr.mapping.maps.forEach((mapa, i) => {
    const resto = tr.mapping.slice(i + 1)
    mapa.forEach((_a, _b, de, ate) => faixas.push([resto.map(de, -1), resto.map(ate, 1)]))
  })
  const vistos = new Set<number>()
  const remover: Decoration[] = [], acrescentar: Decoration[] = []
  for (const [de, ate] of faixas) {
    tr.doc.nodesBetween(Math.max(0, de), Math.min(tr.doc.content.size, ate), (no, pos, pai) => {
      if (!no.isTextblock) return true
      if (vistos.has(pos)) return false
      vistos.add(pos)
      remover.push(...achados.find(pos, pos + no.nodeSize))
      if (blocoComLink(no, pai)) acrescentar.push(...decoracoes(acharNoBloco(no, pos, estado.busca!)))
      return false
    })
  }
  if (remover.length) achados = achados.remove(remover)
  if (acrescentar.length) achados = achados.add(tr.doc, acrescentar)
  return { ...estado, achados }
}

/** O nome sob a posição (do começo ao fim do nome, os dois inclusive). */
export function linkEm(estado: EditorState, pos: number): Ocorrencia | null {
  const s = chaveLinks.getState(estado)
  const d = s?.achados.find(pos, pos).find(d => d.from <= pos && pos <= d.to)
  return d ? { de: d.from, ate: d.to, nome: String(d.spec.nome) } : null
}

/** Um link do texto: um `[[link]]` do cofre (`automatico` falso, com o alvo como está no Markdown) ou um nome. */
export type LinkNoTexto = { de: number; ate: number; alvo: string; automatico: boolean }

/** O `[[link]]` sob a posição: o trecho seguido com a mesma marca `link_cofre`. */
export function linkCofreEm(estado: EditorState, pos: number): LinkNoTexto | null {
  const $p = estado.doc.resolve(pos)
  const bloco = $p.parent
  if (!bloco.isTextblock) return null
  const marcaEm = (no: Node | null | undefined) => no?.marks.find(m => m.type.name === "link_cofre") ?? null
  const antes = $p.parent.childBefore($p.parentOffset), depois = $p.parent.childAfter($p.parentOffset)
  const marca = marcaEm(depois.node) ?? marcaEm(antes.node)
  if (!marca) return null
  // Os pedaços seguidos com o mesmo alvo (o texto mostrado pode ter negrito no meio, que parte o nó).
  const inicio = $p.start()
  const pecas: { de: number; ate: number; mesma: boolean }[] = []
  bloco.forEach((filho, offset) => {
    const m = marcaEm(filho)
    pecas.push({ de: inicio + offset, ate: inicio + offset + filho.nodeSize, mesma: Boolean(m && m.attrs.alvo === marca.attrs.alvo) })
  })
  const i = pecas.findIndex(p => p.mesma && p.de <= pos && pos <= p.ate)
  if (i < 0) return null
  let a = i, b = i
  while (a > 0 && pecas[a - 1]!.mesma && pecas[a - 1]!.ate === pecas[a]!.de) a--
  while (b < pecas.length - 1 && pecas[b + 1]!.mesma && pecas[b + 1]!.de === pecas[b]!.ate) b++
  return { de: pecas[a]!.de, ate: pecas[b]!.ate, alvo: String(marca.attrs.alvo), automatico: false }
}

/** O link sob a posição: primeiro um `[[link]]` (quando o anfitrião abre links do cofre), depois um nome. */
export function linkNoTextoEm(estado: EditorState, pos: number, comCofre: boolean): LinkNoTexto | null {
  const cofre = comCofre ? linkCofreEm(estado, pos) : null
  if (cofre) return cofre
  const nome = linkEm(estado, pos)
  return nome ? { de: nome.de, ate: nome.ate, alvo: nome.nome, automatico: true } : null
}

/** Troca os nomes sem abrir o editor de novo. */
export function definirNomes(view: EditorView, nomes: readonly string[]): void {
  view.dispatch(view.state.tr.setMeta(chaveLinks, { nomes }))
}

type CSSComRealces = { highlights?: Map<string, unknown> }
type Realce = new (...ranges: AbstractRange[]) => unknown

/** Pinta o sublinhado pelo CSS Custom Highlight. Sem a API (jsdom, navegadores antigos), os links funcionam sem ele. */
class Pintor {
  private quadro = 0
  private espera = 0
  private ultimo: { estado: EditorState | null } = { estado: null }
  private realces = (globalThis.CSS as unknown as CSSComRealces | undefined)?.highlights
  private Highlight = (globalThis as unknown as { Highlight?: Realce }).Highlight

  constructor(private view: EditorView, private aoMudarAtual?: (nome: string | null) => void, private comCofre: () => boolean = () => false) {
    view.dom.ownerDocument.defaultView?.addEventListener("scroll", this.rolou, { capture: true, passive: true })
    this.agendar()
    this.avisar()
  }

  private atual: string | null = null

  update(view: EditorView) {
    this.view = view
    if (this.ultimo.estado !== view.state) this.agendar()
    this.avisar()
  }

  private avisar() {
    const { selection } = this.view.state
    const nome = selection.empty ? linkNoTextoEm(this.view.state, selection.from, this.comCofre())?.alvo ?? null : null
    if (nome !== this.atual) { this.atual = nome; this.aoMudarAtual?.(nome) }
  }

  // A pintura troca os nós de texto das linhas ao rolar; o realce é refeito quando a rolagem para.
  private rolou = () => {
    clearTimeout(this.espera)
    this.espera = window.setTimeout(() => this.agendar(), 120)
  }

  private agendar() {
    if (!this.realces || !this.Highlight || this.quadro) return
    this.quadro = requestAnimationFrame(() => { this.quadro = 0; this.pintar() })
  }

  private pintar() {
    const { view } = this
    this.ultimo.estado = view.state
    const doc = view.dom.ownerDocument
    const intervalos: Range[] = []
    for (const d of chaveLinks.getState(view.state)?.achados.find() ?? []) {
      try {
        const a = view.domAtPos(d.from, 1), b = view.domAtPos(d.to, -1)
        const r = doc.createRange()
        r.setStart(a.node, a.offset)
        r.setEnd(b.node, b.offset)
        if (!r.collapsed) intervalos.push(r)
      } catch { /* o bloco ainda não está no DOM */ }
    }
    this.realces!.set(NOME_DO_REALCE, new this.Highlight!(...intervalos))
  }

  destroy() {
    cancelAnimationFrame(this.quadro)
    clearTimeout(this.espera)
    this.view.dom.ownerDocument.defaultView?.removeEventListener("scroll", this.rolou, { capture: true })
    this.realces?.delete(NOME_DO_REALCE)
  }
}

/** Onde o link está na tela, em px da janela. */
export type Retangulo = { left: number; top: number; right: number; bottom: number }

/** O link sob o mouse, para o anfitrião mostrar a prévia. */
export type LinkApontado = { alvo: string; automatico: boolean; retangulo: Retangulo }

export type OpcoesLinks = {
  nomes: () => readonly string[]
  abrir: (nome: string) => void
  /** Abre um `[[link]]` do cofre; sem ela, Ctrl + clique num `[[link]]` só põe o cursor. */
  abrirCofre?: () => ((alvo: string) => void) | undefined
  /** O mouse parou sobre um link (ou saiu dele: null). */
  aoApontar?: () => ((link: LinkApontado | null) => void) | undefined
  /** O link sob o cursor mudou: o editor avisa como abrir. */
  aoMudarAtual?: (nome: string | null) => void
}

/** O retângulo da primeira linha do link e se o ponto (x, y) está dentro dele, com 2 px de folga. */
function retanguloDoLink(view: EditorView, link: LinkNoTexto, x: number, y: number): Retangulo | null {
  try {
    const a = view.coordsAtPos(link.de, 1), b = view.coordsAtPos(link.ate, -1)
    // Link partido entre linhas: vale o pedaço da linha em que o mouse está.
    const mesmaLinha = Math.abs(a.top - b.top) < 2
    const r: Retangulo = mesmaLinha ? { left: a.left, top: a.top, right: b.right, bottom: a.bottom } : (y < a.bottom + 2 ? { left: a.left, top: a.top, right: x + 1, bottom: a.bottom } : { left: x - 1, top: b.top, right: b.right, bottom: b.bottom })
    return x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2 ? r : null
  } catch { return null }
}

export function pluginLinksAutomaticos(opcoes: OpcoesLinks): Plugin<Estado> {
  const abrirCofre = () => opcoes.abrirCofre?.()
  const abrirEm = (view: EditorView, pos: number) => {
    const cofre = abrirCofre()
    const link = linkNoTextoEm(view.state, pos, Boolean(cofre))
    if (!link) return false
    if (link.automatico) opcoes.abrir(link.alvo)
    else cofre!(link.alvo)
    return true
  }
  // O link sob o mouse, avisado só quando muda.
  let apontado: { de: number; ate: number; alvo: string } | null = null
  const apontar = (link: LinkApontado | null, chave: { de: number; ate: number; alvo: string } | null) => {
    if (apontado?.de === chave?.de && apontado?.ate === chave?.ate && apontado?.alvo === chave?.alvo) return
    apontado = chave
    opcoes.aoApontar?.()?.(link)
  }
  return new Plugin<Estado>({
    key: chaveLinks,
    state: {
      init: (_, s) => {
        const busca = montarBusca(opcoes.nomes())
        return { busca, achados: acharNoDocumento(s.doc, busca) }
      },
      apply: (tr, estado) => {
        const meta = tr.getMeta(chaveLinks) as { nomes: readonly string[] } | undefined
        if (meta) {
          const busca = montarBusca(meta.nomes)
          return { busca, achados: acharNoDocumento(tr.doc, busca) }
        }
        return tr.docChanged ? atualizar(estado, tr) : estado
      },
    },
    props: {
      handleKeyDown: (view, e) => {
        if (e.key !== "Enter" || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || view.composing) return false
        return view.state.selection.empty && abrirEm(view, view.state.selection.from)
      },
      handleDOMEvents: {
        // Antes do clique do motor de páginas, que só põe o cursor: com Ctrl (ou Cmd), o nome abre.
        click: (view, e) => {
          if (e.detail !== 1 || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false
          const pos = view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos
          if (pos === undefined || !abrirEm(view, pos)) return false
          e.preventDefault()
          apontar(null, null)
          return true
        },
        mousemove: (view, e) => {
          if (!opcoes.aoApontar?.() || e.buttons) return false
          const pos = view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos
          const link = pos === undefined ? null : linkNoTextoEm(view.state, pos, Boolean(abrirCofre()))
          const retangulo = link && retanguloDoLink(view, link, e.clientX, e.clientY)
          if (!link || !retangulo) apontar(null, null)
          else apontar({ alvo: link.alvo, automatico: link.automatico, retangulo }, link)
          return false
        },
        mouseleave: () => { apontar(null, null); return false },
        keydown: () => { apontar(null, null); return false },
      },
    },
    view: view => new Pintor(view, opcoes.aoMudarAtual, () => Boolean(abrirCofre())),
  })
}
