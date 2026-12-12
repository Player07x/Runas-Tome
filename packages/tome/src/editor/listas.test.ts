import { describe, expect, it } from "vitest"
import { EditorState, TextSelection, type Command } from "prosemirror-state"
import { history, undo } from "prosemirror-history"
import { abrirPar, salvarPar } from "../nucleo/par"
import { escreverTom, lerTom } from "../nucleo/tom"
import { DocumentoDaVista } from "./documento"
import {
  alternarTarefa, aplicarLista, configurarMarcador, configurarNumeracao, diminuirRecuoLista, enterLista,
  listaDoCursor, recuarLista,
} from "./listas"

function abrir(md: string) {
  const par = abrirPar(md), vista = new DocumentoDaVista()
  const estado = EditorState.create({ doc: vista.abrir(par.doc), plugins: [history()] })
  return { par, vista, estado }
}

function selecionar(estado: EditorState, de: string, ate = de, noFim = false) {
  const pontos = new Map<string, { de: number; ate: number }>()
  estado.doc.descendants((no, pos) => { if (no.isTextblock) pontos.set(no.textContent, { de: pos + 1, ate: pos + 1 + no.content.size }) })
  const a = pontos.get(de)!, b = pontos.get(ate)!
  return estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, noFim ? a.ate : a.de, de === ate ? noFim ? a.ate : a.de : b.ate)))
}

function fazer(estado: EditorState, comando: Command) {
  let novo = estado
  expect(comando(estado, tr => { novo = estado.apply(tr) })).toBe(true)
  expect(() => novo.doc.check()).not.toThrow()
  return novo
}

describe("listas editáveis", () => {
  it("cria tarefas, conclui o item e continua com outra tarefa desmarcada", () => {
    const { estado, vista, par } = abrir("Marcar reunião.\n\nConferir roteiro.")
    let e = selecionar(estado, "Marcar reunião.", "Conferir roteiro.")
    e = fazer(e, aplicarLista("tarefas"))
    e = selecionar(e, "Marcar reunião.", undefined, true)
    e = fazer(e, alternarTarefa)
    e = fazer(e, enterLista)
    expect(listaDoCursor(e)?.item?.attrs.tarefa).toBe(false)
    e = e.apply(e.tr.insertText("Comprar papel."))
    const salvo = salvarPar(vista.projetar(e.doc).doc, par.fonte, par.aux)
    expect(salvo.md).toContain("- [x] Marcar reunião.")
    expect(salvo.md).toContain("- [ ] Comprar papel.")
    expect(abrirPar(salvo.md, salvo.aux).doc.firstChild?.childCount).toBe(3)
  })

  it("recua itens juntos e desfaz o recuo preservando seleção e texto", () => {
    const { estado, vista } = abrir("- Arroz\n- Feijão\n- Farinha\n- Sal")
    let e = selecionar(estado, "Feijão", "Farinha")
    const selecao = e.doc.textBetween(e.selection.from, e.selection.to, "|")
    e = fazer(e, recuarLista)
    const aninhada = vista.projetar(e.doc).doc.firstChild?.firstChild?.lastChild
    expect(aninhada?.type.name).toBe("lista")
    expect(aninhada?.childCount).toBe(2)
    expect(e.doc.textBetween(e.selection.from, e.selection.to, "|")).toBe(selecao)
    e = fazer(e, diminuirRecuoLista)
    expect(vista.projetar(e.doc).doc.firstChild?.childCount).toBe(4)
    expect(e.doc.textBetween(e.selection.from, e.selection.to, "|")).toBe(selecao)
  })

  it("sai da lista com Enter no item vazio e mantém a numeração da continuação", () => {
    const { estado, vista, par } = abrir("7) Sétimo\n8) Oitavo")
    let e = fazer(selecionar(estado, "Sétimo", undefined, true), enterLista)
    expect(e.selection.$from.parent.textContent).toBe("")
    e = fazer(e, enterLista)
    const doc = vista.projetar(e.doc).doc
    expect(doc.child(1).type.name).toBe("paragrafo")
    expect(doc.child(2).attrs.inicio).toBe(9)
    const salvo = salvarPar(doc, par.fonte, par.aux)
    expect(salvo.md).toMatch(/9[.)] Oitavo/)
    expect(abrirPar(salvo.md, salvo.aux).doc.lastChild?.attrs).toMatchObject({ inicio: 9, separadorVisual: ")" })
  })

  it("troca número e separador sem perder os itens", () => {
    const { estado, vista, par } = abrir("1. Um\n2. Dois")
    const e = fazer(selecionar(estado, "Um"), configurarNumeracao(0, ")"))
    const salvo = salvarPar(vista.projetar(e.doc).doc, par.fonte, par.aux)
    const relido = abrirPar(salvo.md, salvo.aux).doc.firstChild
    expect(relido?.attrs).toMatchObject({ inicio: 0, separador: ")" })
    expect(relido?.textContent).toBe("UmDois")
  })

  it("mantém marcadores visuais diferentes em listas aninhadas no auxiliar e no .tom", () => {
    const md = "- Principal\n  - Interno\n- Final\n"
    const { estado, vista, par } = abrir(md)
    let e = fazer(selecionar(estado, "Principal"), configurarMarcador("▪"))
    e = fazer(selecionar(e, "Interno"), configurarMarcador("◦"))
    const salvo = salvarPar(vista.projetar(e.doc).doc, par.fonte, par.aux)
    expect(salvo.md).toBe(md)
    const livro = lerTom(escreverTom({ livro: {}, capitulos: [{ id: "lista", nome: "lista", md, aux: salvo.aux }],
      imagens: new Map(), fontes: new Map(), outros: new Map() }))
    const doc = abrirPar(livro.capitulos[0].md, livro.capitulos[0].aux).doc
    expect(doc.firstChild?.attrs.marcadorVisual).toBe("▪")
    expect(doc.firstChild?.firstChild?.lastChild?.attrs.marcadorVisual).toBe("◦")
  })

  it("envolve parágrafos em grupos diferentes e desfaz em uma operação", () => {
    const { estado, vista } = abrir(Array.from({ length: 35 }, (_, i) => "Linha " + i).join("\n\n"))
    const e = fazer(selecionar(estado, "Linha 31", "Linha 32"), aplicarLista("marcadores"))
    expect(vista.projetar(e.doc).doc.child(31).childCount).toBe(2)
    expect(fazer(e, undo).doc.eq(estado.doc)).toBe(true)
  })
})
