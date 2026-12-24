import { describe, expect, it } from "vitest"
import { EditorState, TextSelection } from "prosemirror-state"
import { abrirPar, salvarPar } from "../nucleo/par"
import { trocarLinkDigitado } from "./links-digitados"

// Texto inventado para o teste.
function digitar(md: string, texto: string) {
  const par = abrirPar(md)
  let estado = EditorState.create({ doc: par.doc })
  estado = estado.apply(estado.tr.setSelection(TextSelection.atEnd(estado.doc)))
  for (const letra of texto) {
    const { from, to } = estado.selection
    const tr = trocarLinkDigitado(estado, from, to, letra) ?? estado.tr.insertText(letra, from, to)
    estado = estado.apply(tr)
  }
  return salvarPar(estado.doc, par.fonte, par.aux).md
}

describe("Links digitados como no Obsidian", () => {
  it("![[Nota]] vira inclusão e volta igual ao .md", () => {
    const md = digitar("Antes.\n\nX", "![[Tabela da forja#Preço]]")
    expect(md).toBe("Antes.\n\nX![[Tabela da forja#Preço]]")
    expect(abrirPar(md).doc.lastChild!.lastChild!.type.name).toBe("inclusao")
  })

  it("[[Nota]] e [[Nota|texto]] viram link do cofre", () => {
    expect(digitar("A", " [[Lia]] e [[Lia Cartógrafa|a cartógrafa]].")).toBe("A [[Lia]] e [[Lia Cartógrafa|a cartógrafa]].")
    const doc = abrirPar(digitar("A", " [[Lia]]")).doc
    expect(doc.firstChild!.lastChild!.marks.map(m => m.type.name)).toEqual(["link_cofre"])
  })

  it("[[#Título]] vira referência cruzada", () => {
    const doc = abrirPar(digitar("## Forja\n\nVer", " [[#Forja]]")).doc
    expect(doc.lastChild!.lastChild!.type.name).toBe("referencia")
  })

  it("sem os dois colchetes de abertura, ou vazio, fica o texto", () => {
    expect(trocarLinkDigitado(EditorState.create({ doc: abrirPar("[Lia]").doc }), 6, 6, "]")).toBeNull()
    expect(trocarLinkDigitado(EditorState.create({ doc: abrirPar("[[ ]").doc }), 5, 5, "]")).toBeNull()
  })
})

describe("Links digitados de uma vez", () => {
  it("o trecho inteiro, como no teclado virtual, também vira inclusão", () => {
    const par = abrirPar("A\n\nB")
    const estado = EditorState.create({ doc: par.doc })
    const fim = estado.doc.content.size - 1
    const tr = trocarLinkDigitado(estado, fim, fim, "![[Lia]]")!
    expect(salvarPar(estado.apply(tr).doc, par.fonte, par.aux).md).toBe("A\n\nB![[Lia]]")
  })
})
