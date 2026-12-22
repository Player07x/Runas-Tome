import { describe, expect, it } from "vitest"
import { EditorState, TextSelection, type Command } from "prosemirror-state"
import { abrirPar, salvarPar } from "../nucleo/par"
import { DocumentoDaVista } from "./documento"
import { estadoFormatacao, limparFormatacao } from "./formatacao"
import { inserirQuebraDe } from "./quebras"

function aplicar(estado: EditorState, comando: Command) {
  let atualizado = estado
  expect(comando(estado, tr => { atualizado = estado.apply(tr) })).toBe(true)
  return atualizado
}
const abrir = (md: string) => {
  const d = new DocumentoDaVista()
  return { d, estado: EditorState.create({ doc: d.abrir(abrirPar(md).doc) }) }
}

describe("quebras e limpar formatação", () => {
  it("no meio do parágrafo, divide e a parte de baixo começa na página seguinte", () => {
    let { d, estado } = abrir("Primeira parte. Segunda parte.\n")
    const meio = 1 + 1 + "Primeira parte. ".length
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, meio)))
    estado = aplicar(estado, inserirQuebraDe("pagina"))
    const doc = d.projetar(estado.doc).doc
    expect(doc.childCount).toBe(2)
    expect(doc.child(0).textContent).toBe("Primeira parte. ")
    expect(doc.child(1).textContent).toBe("Segunda parte.")
    expect(doc.child(1).attrs).toMatchObject({ quebraAntes: "pagina", id: null })
    expect(estadoFormatacao(estado).quebra).toBe("pagina")
    estado = aplicar(estado, inserirQuebraDe(null))
    expect(d.projetar(estado.doc).doc.child(1).attrs.quebraAntes).toBeNull()
  })

  it("no fim do parágrafo, a quebra vai para o parágrafo seguinte e continua lá depois de salvar e reabrir", () => {
    let { d, estado } = abrir("Um.\n\nDois.\n")
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, 1 + 1 + "Um.".length)))
    estado = aplicar(estado, inserirQuebraDe("pagina"))
    const doc = d.projetar(estado.doc).doc
    // Sem parágrafo vazio: ele não fica no .md e levaria a quebra embora ao salvar.
    expect(doc.childCount).toBe(2)
    expect(doc.child(1).attrs.quebraAntes).toBe("pagina")
    expect(estado.selection.$from.parent.textContent).toBe("Dois.")
    const salvo = salvarPar(doc)
    expect(abrirPar(salvo.md, salvo.aux).doc.child(1).attrs.quebraAntes).toBe("pagina")
  })

  it("no fim do último parágrafo de um grupo, a quebra vai para o primeiro do grupo seguinte", () => {
    let { d, estado } = abrir(Array.from({ length: 80 }, (_v, i) => "Bloco " + i + ".").join("\n\n") + "\n")
    expect(estado.doc.childCount).toBeGreaterThan(1)
    const grupo = estado.doc.child(0)
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, grupo.content.size)))
    expect(estado.selection.$from.parent.textContent).toBe(grupo.lastChild!.textContent)
    estado = aplicar(estado, inserirQuebraDe("pagina"))
    const doc = d.projetar(estado.doc).doc
    expect(doc.childCount).toBe(80)
    expect(doc.child(grupo.childCount).attrs.quebraAntes).toBe("pagina")
    expect(estado.selection.$from.parent.textContent).toBe("Bloco " + grupo.childCount + ".")
  })

  it("no começo do parágrafo, põe a quebra antes dele; numa lista não cabe", () => {
    let { d, estado } = abrir("Um.\n\nDois.\n\n- item\n")
    const pontos: number[] = []
    estado.doc.descendants((no, p) => { if (no.isTextblock) pontos.push(p + 1) })
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, pontos[1])))
    estado = aplicar(estado, inserirQuebraDe("coluna"))
    expect(d.projetar(estado.doc).doc.child(1).attrs.quebraAntes).toBe("coluna")
    const naLista = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, pontos[2])))
    expect(estadoFormatacao(naLista).quebra).toBeUndefined()
    expect(inserirQuebraDe("pagina")(naLista)).toBe(false)
  })

  it("limpar formatação tira as marcas da seleção", () => {
    let { estado } = abrir("Texto **forte** e *leve*.\n")
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, 2, estado.doc.content.size - 2)))
    estado = aplicar(estado, limparFormatacao)
    let marcas = 0
    estado.doc.descendants(no => { if (no.isText) marcas += no.marks.length })
    expect(marcas).toBe(0)
  })
})
