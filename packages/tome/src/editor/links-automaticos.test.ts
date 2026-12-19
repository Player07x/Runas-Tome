import { describe, expect, it } from "vitest"
import { EditorState, TextSelection } from "prosemirror-state"
import { abrirPar } from "../nucleo/par"
import { chaveLinks, linkCofreEm, linkEm, linkNoTextoEm, montarBusca, pluginLinksAutomaticos, type LinkApontado } from "./links-automaticos"

function estado(md: string, nomes: string[], abertos: string[] = []) {
  const plugin = pluginLinksAutomaticos({ nomes: () => nomes, abrir: n => abertos.push(n) })
  return EditorState.create({ doc: abrirPar(md).doc, plugins: [plugin] })
}

const achados = (s: EditorState) => chaveLinks.getState(s)!.achados.find().map(d => s.doc.textBetween(d.from, d.to))

describe("links automáticos", () => {
  it("acha os nomes no texto, sem diferença de maiúsculas, e o mais longo ganha", () => {
    const s = estado("# A Forja\n\nNa forja de brokk, a Forja trabalha.\n", ["A Forja", "Forja de Brokk", "Forja"])
    expect(achados(s)).toEqual(["forja de brokk", "a Forja"])
  })

  it("não liga dentro de títulos, de código e de links que já existem", () => {
    const s = estado("# Runas\n\nAs `Runas` e [[Runas]] e Runas.\n\n```\nRunas\n```\n", ["Runas"])
    expect(achados(s)).toEqual(["Runas"])
  })

  it("só liga a palavra inteira e ignora nomes curtos demais", () => {
    const s = estado("Runasgard e Runas e Eu.\n", ["Runas", "Eu", "-x-"])
    expect(achados(s)).toEqual(["Runas"])
    expect(montarBusca(["Eu", " "])).toBeNull()
  })

  it("procura de novo só o bloco editado e acompanha as posições", () => {
    let s = estado("Primeiro Loki.\n\nSegundo Loki.\n", ["Loki"])
    const fim = s.doc.firstChild!.nodeSize
    s = s.apply(s.tr.insertText("Antes ", 1))
    expect(achados(s)).toEqual(["Loki", "Loki"])
    s = s.apply(s.tr.insertText("Loki ", fim + "Antes ".length + 1))
    expect(achados(s)).toEqual(["Loki", "Loki", "Loki"])
    const p = s.doc.textContent.indexOf("Loki")
    s = s.apply(s.tr.delete(1, 1 + p + 2))
    expect(achados(s)).toEqual(["Loki", "Loki"])
  })

  it("troca os nomes por meta e diz qual nome está sob o cursor", () => {
    let s = estado("Brokk e Eitri.\n", ["Brokk"])
    expect(linkEm(s, 1)?.nome).toBe("Brokk")
    expect(linkEm(s, 6)?.nome).toBe("Brokk")
    expect(linkEm(s, 8)).toBeNull()
    s = s.apply(s.tr.setMeta(chaveLinks, { nomes: ["Eitri"] }))
    expect(achados(s)).toEqual(["Eitri"])
    expect(linkEm(s, 1)).toBeNull()
  })

  it("Alt+Enter abre o nome sob o cursor", () => {
    const abertos: string[] = []
    let s = estado("Fala com Eitri.\n", ["Eitri"], abertos)
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 12)))
    const plugin = s.plugins[0]
    const evento = (alt: boolean) => ({ key: "Enter", altKey: alt, ctrlKey: false, metaKey: false, shiftKey: false }) as KeyboardEvent
    const view = { state: s, composing: false } as unknown as Parameters<NonNullable<typeof plugin.props.handleKeyDown>>[0]
    expect(plugin.props.handleKeyDown!.call(plugin, view, evento(false))).toBe(false)
    expect(plugin.props.handleKeyDown!.call(plugin, view, evento(true))).toBe(true)
    expect(abertos).toEqual(["Eitri"])
  })

  it("acha o [[link]] do cofre inteiro sob a posição, com o alvo sem o apelido", () => {
    const s = estado("Fala com [[Pessoas/Eitri|o ferreiro Eitri]] e [[Loki]].\n", ["Loki"])
    const texto = s.doc.textContent
    const p = texto.indexOf("ferreiro") + 1
    const link = linkCofreEm(s, p + 2)!
    expect(link).toMatchObject({ alvo: "Pessoas/Eitri", automatico: false })
    expect(s.doc.textBetween(link.de, link.ate)).toBe("o ferreiro Eitri")
    expect(linkCofreEm(s, 3)).toBeNull()
    // Sem quem abra links do cofre, o [[Loki]] não vira nome automático (links que já existem ficam fora).
    const loki = texto.lastIndexOf("Loki") + 2
    expect(linkNoTextoEm(s, loki, false)).toBeNull()
    expect(linkNoTextoEm(s, loki, true)).toMatchObject({ alvo: "Loki", automatico: false })
  })

  it("Ctrl + clique e Alt+Enter abrem o [[link]] pelo anfitrião; o nome automático continua abrindo", () => {
    const nomes: string[] = [], alvos: string[] = []
    const plugin = pluginLinksAutomaticos({ nomes: () => ["Brokk"], abrir: n => nomes.push(n), abrirCofre: () => a => alvos.push(a) })
    let s = EditorState.create({ doc: abrirPar("Vai a [[Forja#Salões|forja]] de Brokk.\n").doc, plugins: [plugin] })
    const evento = { key: "Enter", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false } as KeyboardEvent
    const enter = (pos: number) => {
      s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, pos)))
      const view = { state: s, composing: false } as unknown as Parameters<NonNullable<typeof plugin.props.handleKeyDown>>[0]
      return plugin.props.handleKeyDown!.call(plugin, view, evento)
    }
    expect(enter(s.doc.textContent.indexOf("forja") + 3)).toBe(true)
    expect(enter(s.doc.textContent.indexOf("Brokk") + 3)).toBe(true)
    expect(enter(2)).toBe(false)
    expect(alvos).toEqual(["Forja#Salões"])
    expect(nomes).toEqual(["Brokk"])
  })

  it("avisa o anfitrião quando o mouse entra e sai de um link", () => {
    const apontados: (LinkApontado | null)[] = []
    const plugin = pluginLinksAutomaticos({ nomes: () => [], abrir: () => {}, abrirCofre: () => () => {}, aoApontar: () => l => apontados.push(l) })
    const s = EditorState.create({ doc: abrirPar("Vai a [[Forja]] hoje.\n").doc, plugins: [plugin] })
    const dentro = s.doc.textContent.indexOf("Forja") + 3
    // Cada posição do texto ocupa 10 px numa linha só, de y 0 a 20.
    const view = {
      state: s,
      posAtCoords: ({ left }: { left: number }) => ({ pos: Math.round(left / 10) }),
      coordsAtPos: (pos: number) => ({ left: pos * 10, right: pos * 10, top: 0, bottom: 20 }),
    } as unknown as Parameters<NonNullable<NonNullable<typeof plugin.props.handleDOMEvents>["mousemove"]>>[0]
    const mover = (x: number, y = 10) => plugin.props.handleDOMEvents!.mousemove!.call(plugin, view, { clientX: x, clientY: y, buttons: 0 } as MouseEvent)
    mover(dentro * 10)
    mover(dentro * 10 + 3)
    mover(15)
    mover(dentro * 10, 60)
    expect(apontados).toEqual([{ alvo: "Forja", automatico: false, retangulo: { left: 70, top: 0, right: 120, bottom: 20 } }, null])
  })
})
