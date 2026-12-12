import { describe, expect, it } from "vitest"
import { EditorState, TextSelection } from "prosemirror-state"
import { abrirPar } from "../nucleo/par"
import { chaveLinks, linkEm, montarBusca, pluginLinksAutomaticos } from "./links-automaticos"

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
})
