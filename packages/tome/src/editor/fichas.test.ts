import { describe, expect, it } from "vitest"
import { EditorState, NodeSelection, TextSelection, type Command } from "prosemirror-state"
import { abrirPar, salvarPar } from "../nucleo/par"
import { DocumentoDaVista } from "./documento"
import { converterSelecaoEmFicha, definirCampos, estadoFicha, inserirFicha, mudarTipoDaFicha } from "./fichas"

function abrir(md: string) {
  const par = abrirPar(md), vista = new DocumentoDaVista()
  return { par, vista, estado: EditorState.create({ doc: vista.abrir(par.doc) }) }
}
function fazer(estado: EditorState, comando: Command) {
  let novo = estado
  expect(comando(estado, tr => { novo = estado.apply(tr) })).toBe(true)
  expect(() => novo.doc.check()).not.toThrow()
  return novo
}
const salvar = (estado: EditorState, ctx: ReturnType<typeof abrir>) => salvarPar(ctx.vista.projetar(estado.doc).doc, ctx.par.fonte, ctx.par.aux).md

describe("fichas no editor", () => {
  it("insere uma ficha de magia com os campos de exemplo e o nome selecionado", () => {
    const ctx = abrir("Texto antes.\n")
    let e = ctx.estado.apply(ctx.estado.tr.setSelection(TextSelection.create(ctx.estado.doc, 3)))
    e = fazer(e, inserirFicha("magia"))
    expect(e.doc.textBetween(e.selection.from, e.selection.to)).toBe("Nome da Magia")
    expect(estadoFicha(e)?.tipo).toBe("magia")
    expect(salvar(e, ctx)).toBe("Texto antes.\n\n> [!magia] Nome da Magia\n> **Custo:** 2 PM · **Tipo:** Feitiço · **Alcance:** Toque\n> **Duração:** Instantânea\n>\n> O que a magia faz.\n")
  })

  it("edita os campos e troca o tipo pelo inspetor", () => {
    const ctx = abrir("> [!magia] Lança de Gelo\n> **Custo:** 3 PM\n>\n> Texto da magia.\n")
    let e = ctx.estado
    let campos = 0
    e.doc.descendants((n, p) => { if (n.type.name === "ficha_campos") campos = p })
    e = e.apply(e.tr.setSelection(NodeSelection.create(e.doc, campos)))
    expect(estadoFicha(e)?.campos).toEqual([{ rotulo: "Custo", valor: "3 PM" }])
    e = fazer(e, definirCampos([{ rotulo: "Custo", valor: "4 PM" }, { rotulo: "Duração", valor: "1 cena" }, { rotulo: " ", valor: "sem rótulo" }]))
    e = fazer(e, mudarTipoDaFicha("runa"))
    expect(salvar(e, ctx)).toBe("> [!runa] Lança de Gelo\n> **Custo:** 4 PM\n> **Duração:** 1 cena\n>\n> Texto da magia.\n")
  })

  it("converte a magia no formato antigo selecionada", () => {
    const ctx = abrir("**LANÇA DE GELO**\\\n3 PM · Feitiço\n\nUma lança atinge o alvo.\n")
    let e = ctx.estado
    e = e.apply(e.tr.setSelection(TextSelection.create(e.doc, 2, e.doc.content.size - 2)))
    e = fazer(e, converterSelecaoEmFicha())
    expect(salvar(e, ctx)).toBe("> [!magia] Lança de Gelo\n> **Custo:** 3 PM · **Tipo:** Feitiço\n>\n> Uma lança atinge o alvo.\n")
  })

  it("fora de uma ficha não há estado de ficha", () => {
    expect(estadoFicha(abrir("> [!nota] Aviso\n> texto\n").estado)).toBeUndefined()
  })
})
