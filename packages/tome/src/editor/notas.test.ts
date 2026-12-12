import { describe, expect, it } from "vitest"
import { EditorState, TextSelection, type Command } from "prosemirror-state"
import { history, undo } from "prosemirror-history"
import { abrirPar, salvarPar } from "../nucleo/par"
import { ConversorDocumento } from "../paginas/documento"
import type { BlocoTexto } from "../paginas/modelo"
import { DocumentoDaVista } from "./documento"
import { alternarNota, estadoNota, inserirNota, pluginNotas } from "./notas"

const medidor = { largura: (t: string) => t.length, metricas: () => ({ ascendente: 7, descendente: 3 }) }

function abrir(md: string) {
  const par = abrirPar(md), vista = new DocumentoDaVista()
  const estado = EditorState.create({ doc: vista.abrir(par.doc), plugins: [history(), pluginNotas()] })
  return { par, vista, estado }
}

/** Cursor logo depois do texto `depois` (no primeiro bloco que o contém). */
function cursor(estado: EditorState, depois: string) {
  let alvo = -1
  estado.doc.descendants((no, pos) => {
    if (alvo >= 0 || !no.isText) return alvo < 0
    const i = no.text!.indexOf(depois)
    if (i >= 0) alvo = pos + i + depois.length
    return false
  })
  return estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, alvo)))
}

function fazer(estado: EditorState, comando: Command) {
  let novo = estado
  expect(comando(estado, tr => { novo = estado.applyTransaction(tr).state })).toBe(true)
  expect(() => novo.doc.check()).not.toThrow()
  return novo
}

const salvar = (e: EditorState, ctx: ReturnType<typeof abrir>) => salvarPar(ctx.vista.projetar(e.doc).doc, ctx.par.fonte, ctx.par.aux).md

describe("notas de rodapé editáveis", () => {
  it("insere a chamada com rótulo novo, a definição no fim e leva o cursor para ela", () => {
    const md = "Primeiro[^1] parágrafo.\n\nSegundo parágrafo.\n\n[^1]: Uma nota."
    const ctx = abrir(md)
    let e = fazer(cursor(ctx.estado, "Segundo"), inserirNota)
    expect(estadoNota(e).naNota).toBe(true)
    e = e.apply(e.tr.insertText("Nota nova."))
    expect(salvar(e, ctx)).toBe("Primeiro[^1] parágrafo.\n\nSegundo[^2] parágrafo.\n\n[^1]: Uma nota.\n\n[^2]: Nota nova.")
    // E de volta à chamada.
    e = fazer(e, alternarNota)
    expect(e.selection.$from.nodeBefore?.type.name).toBe("nota_ref")
    expect(estadoNota(e)).toMatchObject({ naNota: false, podeAlternar: true })
    e = fazer(e, alternarNota)
    expect(e.selection.$from.parent.textContent).toBe("Nota nova.")
    // Dentro da nota não se insere outra.
    expect(inserirNota(e)).toBe(false)
  })

  it("apaga a definição com a última chamada; desfazer devolve as duas", () => {
    const md = "Um[^a] e dois[^a] e três[^b].\n\n[^a]: Nota A.\n\n[^b]: Nota B."
    const ctx = abrir(md)
    let e = cursor(ctx.estado, "três")
    e = e.applyTransaction(e.tr.delete(e.selection.from, e.selection.from + 1)).state
    expect(salvar(e, ctx)).toBe("Um[^a] e dois[^a] e três.\n\n[^a]: Nota A.")
    e = cursor(e, "Um")
    e = e.applyTransaction(e.tr.delete(e.selection.from, e.selection.from + 1)).state
    // Ainda há uma chamada para a nota A.
    expect(salvar(e, ctx)).toBe("Um e dois[^a] e três.\n\n[^a]: Nota A.")
    e = fazer(e, undo)
    e = fazer(e, undo)
    expect(salvar(e, ctx)).toBe(md)
  })

  it("não apaga a definição ao recortar a chamada (ela vai ser colada)", () => {
    const ctx = abrir("Um[^1].\n\n[^1]: Nota.")
    let e = cursor(ctx.estado, "Um")
    e = e.applyTransaction(e.tr.delete(e.selection.from, e.selection.from + 1).setMeta("uiEvent", "cut")).state
    expect(salvar(e, ctx)).toBe("Um.\n\n[^1]: Nota.")
  })

  it("numera na ordem das chamadas, contando as notas escritas na linha", () => {
    const { par } = abrir("A[^z] b^[Na linha.] c[^a] d[^z].\n\n[^a]: Nota A.\n\n[^z]: Nota Z.")
    const blocos = new ConversorDocumento(medidor).blocos(par.doc)
    const p = blocos[0] as BlocoTexto
    const notas = [...new Set(p.notas!.values())]
    expect(notas.map(n => n.rotulo)).toEqual(["1", "2", "3"])
    expect(notas.map(n => n.blocos[0].texto)).toEqual(["Nota Z.", "Na linha.", "Nota A."])
    expect(notas[1].naLinha).toBe(true)
    expect(notas[0].blocos[0].marcador?.texto).toBe("1")
    expect(p.trechos.filter(t => t.rotulo !== undefined).map(t => t.rotulo)).toEqual(["1", "2", "3", "1"])
  })
})
