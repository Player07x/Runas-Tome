import { Fragment, type Node, type NodeRange } from "prosemirror-model"
import { EditorState, TextSelection, type Command, type Transaction } from "prosemirror-state"
import { canSplit, Mapping } from "prosemirror-transform"

export type TipoLista = "marcadores" | "numerada" | "tarefas"
export const MARCADORES_LISTA = ["•", "◦", "▪", "–"] as const

const lista = (no: Node) => no.type.name === "lista" || no.type.name === "lista_numerada"
const filhos = (no: Node) => {
  const nos: Node[] = []
  no.forEach(f => nos.push(f))
  return nos
}

export function listaDoCursor(estado: EditorState) {
  const { $head } = estado.selection
  for (let d = $head.depth; d > 0; d--) {
    const no = $head.node(d)
    if (!lista(no)) continue
    const item = no.maybeChild($head.index(d))
    return { no, pos: $head.before(d), item, posItem: item && $head.depth > d ? $head.before(d + 1) : null }
  }
}

function faixa(estado: EditorState): NodeRange | null {
  const { $from, $to } = estado.selection
  const f = $from.blockRange($to, lista)
  return f && f.startIndex < f.endIndex ? f : null
}

function trechoLista(no: Node, de: number, ate: number): Node | null {
  if (de >= ate) return null
  const attrs = no.type.name === "lista_numerada" && de > 0 ? {
    ...no.attrs, inicio: no.attrs.inicio + de, separadorVisual: no.attrs.separadorVisual ?? no.attrs.separador,
  } : no.attrs
  return no.type.create(attrs, filhos(no).slice(de, ate))
}

/** O mapeamento do ReplaceStep colapsa a antiga faixa. Recoloca a seleção dentro dos itens que mudaram de lugar. */
function selecionarDepois(tr: Transaction, estado: EditorState, pos: (p: number) => number) {
  const resolver = (p: number) => tr.doc.resolve(Math.max(0, Math.min(tr.doc.content.size, pos(p))))
  return tr.setSelection(TextSelection.between(resolver(estado.selection.anchor), resolver(estado.selection.head))).scrollIntoView()
}

export const recuarLista: Command = (estado, dispatch) => {
  const f = faixa(estado)
  if (!f || !f.startIndex) return false
  const anterior = f.parent.child(f.startIndex - 1)
  const ult = anterior.lastChild
  const itens = filhos(f.parent).slice(f.startIndex, f.endIndex)
  const posAnterior = f.start - anterior.nodeSize
  const continucao = ult?.type === f.parent.type && ult.attrs.marcador === f.parent.attrs.marcador &&
    ult.attrs.marcadorVisual === f.parent.attrs.marcadorVisual && ult.attrs.separador === f.parent.attrs.separador
  const sublista = continucao ? ult!.copy(ult!.content.append(Fragment.fromArray(itens))) :
    f.parent.type.create({ ...f.parent.attrs, ...(f.parent.type.name === "lista_numerada" ? { inicio: 1 } : {}) }, itens)
  const novoAnterior = anterior.copy(continucao ? anterior.content.replaceChild(anterior.childCount - 1, sublista) :
    anterior.content.append(Fragment.from(sublista)))
  const inicio = posAnterior + 1 + anterior.content.size + (continucao ? -1 : 1)
  const tr = estado.tr.replaceWith(posAnterior, f.end, novoAnterior)
  dispatch?.(selecionarDepois(tr, estado, p => inicio + p - f.start))
  return true
}

export const diminuirRecuoLista: Command = (estado, dispatch) => {
  const f = faixa(estado)
  if (!f || f.depth < 1) return false
  const itens = filhos(f.parent).slice(f.startIndex, f.endIndex)
  const posLista = f.$from.before(f.depth)
  const antes = trechoLista(f.parent, 0, f.startIndex)
  const depois = trechoLista(f.parent, f.endIndex, f.parent.childCount)
  const pai = f.$from.node(f.depth - 1)
  if (pai.type.name === "item" && f.depth >= 2 && lista(f.$from.node(f.depth - 2))) {
    const posPai = f.$from.before(f.depth - 1)
    const inicioDaSublista = posLista - posPai - 1
    const anterior = pai.copy(pai.content.cut(0, inicioDaSublista).append(antes ? Fragment.from(antes) : Fragment.empty))
    const ultimo = itens[itens.length - 1]
    const sobra = pai.content.cut(inicioDaSublista + f.parent.nodeSize)
    itens[itens.length - 1] = ultimo.copy(ultimo.content.append(depois ? Fragment.from(depois) : Fragment.empty).append(sobra))
    const tr = estado.tr.replaceWith(posPai, posPai + pai.nodeSize, [anterior, ...itens])
    dispatch?.(selecionarDepois(tr, estado, p => posPai + anterior.nodeSize + p - f.start))
    return true
  }
  const blocos = itens.flatMap(filhos)
  const novos = Fragment.fromArray([...(antes ? [antes] : []), ...blocos, ...(depois ? [depois] : [])])
  const indice = f.$from.index(f.depth - 1)
  if (!pai.canReplace(indice, indice + 1, novos)) return false
  const tr = estado.tr.replaceWith(posLista, posLista + f.parent.nodeSize, novos)
  const antigo = f.start, novo = posLista + (antes?.nodeSize ?? 0)
  const origem: { de: number; ate: number; destino: number }[] = []
  let a = antigo, n = novo
  for (const item of itens) {
    origem.push({ de: a + 1, ate: a + item.nodeSize - 1, destino: n })
    a += item.nodeSize
    n += item.content.size
  }
  dispatch?.(selecionarDepois(tr, estado, p => {
    const i = origem.find(o => p >= o.de && p <= o.ate)
    return i ? i.destino + p - i.de : p <= antigo ? novo : n
  }))
  return true
}

export const enterLista: Command = (estado, dispatch) => {
  const { $from, $to, empty } = estado.selection
  if (!$from.sameParent($to) || $from.depth < 3 || $from.parent.type.name !== "paragrafo") return false
  const item = $from.node(-1), pai = $from.node(-2)
  if (item.type.name !== "item" || !lista(pai)) return false
  if (empty && item.childCount === 1 && !$from.parent.content.size) return diminuirRecuoLista(estado, dispatch)
  const tr = estado.tr.deleteSelection(), ponto = tr.selection.from
  const tipos = [
    { type: item.type, attrs: { ...item.attrs, tarefa: item.attrs.tarefa === null ? null : false } },
    { type: $from.parent.type, attrs: { ...$from.parent.attrs, id: null, ancora: null } },
  ]
  if (!canSplit(tr.doc, ponto, 2, tipos)) return false
  dispatch?.(tr.split(ponto, 2, tipos).scrollIntoView())
  return true
}

/** Aplica o comando estrutural uma vez, mesmo quando a seleção cruza a divisão interna da vista. */
function semDivisas(comando: Command): Command {
  return (estado, dispatch) => {
    const { $from, $to } = estado.selection
    const i = $from.index(0), j = $to.index(0)
    if (i === j || estado.doc.child(i).type.name !== "grupo") return comando(estado, dispatch)
    const tr = estado.tr
    const cortes: number[] = []
    estado.doc.forEach((_no, p, k) => { if (k > i && k <= j) cortes.push(p) })
    for (const p of cortes.reverse()) tr.join(p)
    const junto = EditorState.create({ doc: tr.doc, selection: tr.selection })
    let feito: Transaction | undefined
    if (!comando(junto, t => { feito = t }) || !feito) return false
    for (const passo of feito.steps) tr.step(passo)
    dispatch?.(tr.setSelection(feito.selection.map(tr.doc, new Mapping())).scrollIntoView())
    return true
  }
}

export function aplicarLista(tipo: TipoLista): Command {
  return semDivisas((estado, dispatch) => {
    const { schema, selection: { $from, $to } } = estado
    const { lista: marcadores, lista_numerada: numerada, item, paragrafo } = schema.nodes
    const tipoLista = tipo === "numerada" ? numerada : marcadores
    const ativa = faixa(estado)
    if (ativa) {
      const tarefa = tipo === "tarefas"
      const existentes = filhos(ativa.parent)
      if (ativa.parent.type === tipoLista && existentes.every(n => (n.attrs.tarefa !== null) === tarefa)) {
        return diminuirRecuoLista(estado, dispatch)
      }
      const partes = [
        trechoLista(ativa.parent, 0, ativa.startIndex),
        tipoLista.create(ativa.parent.type === tipoLista ? { ...ativa.parent.attrs, ...(tipo === "numerada" ? { inicio: ativa.parent.attrs.inicio + ativa.startIndex } : {}) } : null,
          existentes.slice(ativa.startIndex, ativa.endIndex).map(n => item.create({ tarefa: tarefa ? n.attrs.tarefa ?? false : null }, n.content))),
        trechoLista(ativa.parent, ativa.endIndex, ativa.parent.childCount),
      ]
      const inicio = ativa.$from.before(ativa.depth)
      const tr = estado.tr.replaceWith(inicio, inicio + ativa.parent.nodeSize, partes.filter((n): n is Node => n !== null))
      const novo = inicio + (partes[0]?.nodeSize ?? 0) + 1
      dispatch?.(selecionarDepois(tr, estado, p => novo + p - ativa.start))
      return true
    }
    const f = $from.blockRange($to)
    if (!f) return false
    const blocos = filhos(f.parent).slice(f.startIndex, f.endIndex)
    if (!blocos.length || blocos.some(n => n.type !== paragrafo && n.type.name !== "titulo")) return false
    const novo = tipoLista.create(tipo === "numerada" ? { separadorVisual: "." } : null, blocos.map(n => item.create({ tarefa: tipo === "tarefas" ? false : null },
      n.type === paragrafo ? n : paragrafo.create(n.attrs, n.content))))
    if (!f.parent.canReplaceWith(f.startIndex, f.endIndex, tipoLista)) return false
    const tr = estado.tr.replaceWith(f.start, f.end, novo)
    const inicioNovo = (p: number) => {
      let offset = f.start, i = 0
      while (i < blocos.length - 1 && offset + blocos[i].nodeSize <= p) offset += blocos[i++].nodeSize
      return p + 2 + 2 * i
    }
    dispatch?.(selecionarDepois(tr, estado, inicioNovo))
    return true
  })
}

export function configurarMarcador(valor: string | null): Command {
  return (estado, dispatch) => {
    const f = listaDoCursor(estado)
    if (f?.no.type.name !== "lista" || valor !== null && !MARCADORES_LISTA.some(m => m === valor)) return false
    if (f.no.attrs.marcadorVisual !== valor) dispatch?.(estado.tr.setNodeAttribute(f.pos, "marcadorVisual", valor))
    return true
  }
}

export const alternarTarefa: Command = (estado, dispatch) => {
  const f = listaDoCursor(estado)
  if (!f?.item || f.posItem === null || typeof f.item.attrs.tarefa !== "boolean") return false
  dispatch?.(estado.tr.setNodeAttribute(f.posItem, "tarefa", !f.item.attrs.tarefa))
  return true
}

export function configurarNumeracao(inicio: number, separador: string): Command {
  return (estado, dispatch) => {
    const f = listaDoCursor(estado)
    if (f?.no.type.name !== "lista_numerada" || !Number.isSafeInteger(inicio) || inicio < 0 ||
      inicio + f.no.childCount - 1 > 999_999_999 || (separador !== "." && separador !== ")")) return false
    const tr = estado.tr
    if (f.no.attrs.inicio !== inicio) tr.setNodeAttribute(f.pos, "inicio", inicio)
    if (f.no.attrs.separador !== separador || (f.no.attrs.separadorVisual ?? f.no.attrs.separador) !== separador) {
      tr.setNodeAttribute(f.pos, "separador", separador).setNodeAttribute(f.pos, "separadorVisual", separador)
    }
    if (tr.docChanged) dispatch?.(tr)
    return true
  }
}
