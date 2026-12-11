import { baseKeymap } from "prosemirror-commands"
import { history, undo } from "prosemirror-history"
import type { Node } from "prosemirror-model"
import { EditorState, Plugin, Selection, TextSelection, type Transaction } from "prosemirror-state"
import { describe, expect, it } from "vitest"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { dividirGrupos, juntarNaDivisa } from "./comandos"
import { DocumentoDaVista } from "./documento"

const paragrafos = (n: number, de = 0) => Array.from({ length: n }, (_, i) => `Trecho ${de + i} da prova.`).join("\n\n")

function aplicar(estado: EditorState, comando: (s: EditorState, d: (t: Transaction) => void) => boolean) {
  let tr: Transaction | undefined
  const fez = comando(estado, t => { tr = t })
  return { fez, estado: tr ? estado.apply(tr) : estado }
}

// O mesmo comando no documento do núcleo, sem grupos, com o cursor no começo do bloco `indice`.
function noNucleo(md: string, indice: number, tecla: "Backspace" | "Delete") {
  const doc = lerMarkdown(md).doc
  let pos = 0
  for (let i = 0; i < indice; i++) pos += doc.child(i).nodeSize
  const cursor = tecla === "Backspace" ? Selection.findFrom(doc.resolve(pos), 1, true)! : Selection.findFrom(doc.resolve(pos), -1, true)!
  const estado = EditorState.create({ doc, selection: cursor })
  return aplicar(estado, baseKeymap[tecla]).estado.doc
}

function naVista(md: string) {
  const vista = new DocumentoDaVista()
  const doc = vista.abrir(lerMarkdown(md).doc)
  const projetado = (d: Node) => vista.projetar(d).doc
  const divisa = (d: Node, tecla: "Backspace" | "Delete") => tecla === "Backspace" ?
    Selection.findFrom(d.resolve(d.child(0).nodeSize), 1, true)! : Selection.findFrom(d.resolve(d.child(0).nodeSize), -1, true)!
  return { doc, projetado, divisa }
}

describe("divisa entre grupos", () => {
  it.each([
    ["dois parágrafos", paragrafos(40)],
    ["uma lista no começo do segundo grupo", `${paragrafos(32)}\n\n- item um\n- item dois\n\n${paragrafos(8, 40)}`],
    ["uma citação no começo do segundo grupo", `${paragrafos(32)}\n\n> Citação da prova.\n\n${paragrafos(8, 40)}`],
  ])("o Backspace faz o mesmo que no núcleo com %s", (_, md) => {
    const { doc, projetado, divisa } = naVista(md)
    const estado = EditorState.create({ doc, selection: divisa(doc, "Backspace") })
    const r = aplicar(estado, juntarNaDivisa(-1))
    expect(r.fez).toBe(true)
    expect(projetado(r.estado.doc).eq(noNucleo(md, 32, "Backspace"))).toBe(true)
  })

  it.each([
    ["dois parágrafos", paragrafos(40)],
    ["uma lista no fim do primeiro grupo", `${paragrafos(31)}\n\n- item um\n- item dois\n\n${paragrafos(8, 40)}`],
  ])("o Delete faz o mesmo que no núcleo com %s", (_, md) => {
    const { doc, projetado, divisa } = naVista(md)
    const estado = EditorState.create({ doc, selection: divisa(doc, "Delete") })
    const r = aplicar(estado, juntarNaDivisa(1))
    expect(r.fez).toBe(true)
    expect(projetado(r.estado.doc).eq(noNucleo(md, 32, "Delete"))).toBe(true)
  })

  it("fora da divisa, deixa o comando padrão agir", () => {
    const { doc } = naVista(paragrafos(40))
    const meio = TextSelection.create(doc, Selection.findFrom(doc.resolve(doc.child(0).nodeSize), 1, true)!.head + 3)
    expect(aplicar(EditorState.create({ doc, selection: meio }), juntarNaDivisa(-1)).fez).toBe(false)
  })
})

describe("divisão dos grupos", () => {
  const dividir = new Plugin({ appendTransaction: (trs, _, estado) => dividirGrupos(trs, estado) })

  it("divide um grupo que passou de 48 blocos sem mudar o documento", () => {
    const { doc, projetado } = naVista(paragrafos(100))
    const estado = EditorState.create({ doc, plugins: [dividir] })
    const juntou = estado.apply(estado.tr.join(doc.child(0).nodeSize).join(doc.child(0).nodeSize + doc.child(1).nodeSize - 2))
    const tamanhos: number[] = []
    juntou.doc.forEach(g => tamanhos.push(g.childCount))
    expect(tamanhos).toEqual([32, 32, 32, 4])
    expect(projetado(juntou.doc).eq(projetado(doc))).toBe(true)
  })

  it("um Backspace na divisa e a divisão saem juntos num só desfazer", () => {
    const md = paragrafos(70)
    const { doc, projetado, divisa } = naVista(md)
    let estado = EditorState.create({ doc, selection: divisa(doc, "Backspace"), plugins: [history(), dividir] })
    estado = aplicar(estado, juntarNaDivisa(-1)).estado
    const tamanhos: number[] = []
    estado.doc.forEach(g => tamanhos.push(g.childCount))
    expect(tamanhos).toEqual([32, 31, 6])
    expect(projetado(estado.doc).eq(noNucleo(md, 32, "Backspace"))).toBe(true)
    estado = aplicar(estado, undo).estado
    expect(projetado(estado.doc).eq(lerMarkdown(md).doc)).toBe(true)
  })
})
