import { describe, expect, it } from "vitest"
import { EditorState, TextSelection, type Command } from "prosemirror-state"
import { CellSelection, tableEditing } from "prosemirror-tables"
import { history, redo, undo } from "prosemirror-history"
import type { Node } from "prosemirror-model"
import { abrirPar, salvarPar } from "../nucleo/par"
import { DocumentoDaVista } from "./documento"
import {
  alinharColuna, apagarColuna, apagarSelecaoDeTabela, dividirCelula, selecaoSobreTabelas, estadoTabela, inserirColunaEsquerda, inserirTabela, mesclarCelulas,
  proximaCelula, quebraNaCelula, sombrearCelulas, bordasDasCelulas, alinharVertical, ajustarTabela, definirLarguras,
  estiloDeTabela, alternarRepetirCabecalho, apagarColuna as apagarColunaTabela,
} from "./tabelas"

function abrir(md: string) {
  const par = abrirPar(md), vista = new DocumentoDaVista()
  const estado = EditorState.create({ doc: vista.abrir(par.doc), plugins: [tableEditing()] })
  return { par, vista, estado }
}

/** O início do texto de cada célula, por texto. */
function celulas(doc: Node) {
  const pontos = new Map<string, number>()
  doc.descendants((no, pos) => { if (no.type.name === "celula" || no.type.name === "cabecalho") pontos.set(no.textContent, pos) })
  return pontos
}

function cursor(estado: EditorState, texto: string) {
  return estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, celulas(estado.doc).get(texto)! + 2)))
}

function celulasDe(estado: EditorState, de: string, ate: string) {
  const c = celulas(estado.doc)
  return estado.apply(estado.tr.setSelection(CellSelection.create(estado.doc, c.get(de)!, c.get(ate)!)))
}

function fazer(estado: EditorState, comando: Command) {
  let novo = estado
  expect(comando(estado, tr => { novo = estado.apply(tr) })).toBe(true)
  expect(() => novo.doc.check()).not.toThrow()
  return novo
}

function salvar(estado: EditorState, ctx: ReturnType<typeof abrir>) {
  return salvarPar(ctx.vista.projetar(estado.doc).doc, ctx.par.fonte, ctx.par.aux)
}

const md = "| A | B | C |\n| --- | --- | ---: |\n| a1 | b1 | c1 |\n| a2 | b2 | c2 |\n"

describe("tabelas editáveis", () => {
  it("insere uma tabela com cabeçalho no parágrafo vazio e escreve a do Markdown", () => {
    const ctx = abrir("Antes.\n\n\n\nDepois.")
    let e = ctx.estado
    let vazio = 0
    e.doc.descendants((no, pos) => { if (no.type.name === "paragrafo" && !no.content.size && !vazio) vazio = pos + 1 })
    // Sem parágrafo vazio solto, a tabela entra depois do bloco do cursor.
    e = e.apply(e.tr.setSelection(TextSelection.create(e.doc, 2)))
    e = fazer(e, inserirTabela(2, 2))
    expect(e.selection.$from.parent.type.name).toBe("paragrafo")
    expect(e.selection.$from.node(-1).type.name).toBe("cabecalho")
    e = e.apply(e.tr.insertText("Nome"))
    e = fazer(e, proximaCelula(1))
    e = e.apply(e.tr.insertText("Valor"))
    expect(salvar(e, ctx).md).toBe("Antes.\n\n| Nome | Valor |\n| --- | --- |\n|  |  |\n\nDepois.")
    expect(vazio).toBe(0)
  })

  it("cria uma linha com Tab na última célula, e Shift+Tab volta", () => {
    const ctx = abrir(md)
    let e = cursor(ctx.estado, "c2")
    e = fazer(e, proximaCelula(1))
    e = e.apply(e.tr.insertText("a3"))
    e = fazer(e, proximaCelula(-1))
    expect(e.selection.$from.parent.textContent).toBe("c2")
    expect(salvar(e, ctx).md).toBe(md + "| a3 |  |  |\n")
  })

  it("Enter numa célula quebra a linha dentro dela", () => {
    const ctx = abrir(md)
    let e = cursor(ctx.estado, "b1")
    e = e.apply(e.tr.setSelection(TextSelection.create(e.doc, e.selection.from + 2)))
    e = fazer(e, quebraNaCelula)
    e = e.apply(e.tr.insertText("x"))
    expect(salvar(e, ctx).md).toBe("| A | B | C |\n| --- | --- | ---: |\n| a1 | b1<br>x | c1 |\n| a2 | b2 | c2 |\n")
    expect(quebraNaCelula(abrir("Fora.").estado)).toBe(false)
  })

  it("leva o alinhamento junto com a coluna inserida ou apagada", () => {
    const ctx = abrir(md)
    let e = cursor(ctx.estado, "b1")
    e = fazer(e, inserirColunaEsquerda)
    expect(e.doc.firstChild!.firstChild!.attrs.alinhamentos).toEqual([null, null, null, "direita"])
    e = cursor(e, "b1")
    e = fazer(e, alinharColuna("centro"))
    expect(estadoTabela(e)?.alinhamento).toBe("centro")
    e = cursor(e, "a1")
    e = fazer(e, apagarColuna)
    expect(salvar(e, ctx).md).toBe("|  | B | C |\n| --- | :---: | ---: |\n|  | b1 | c1 |\n|  | b2 | c2 |\n")
  })

  it("mescla juntando o texto e guarda a mesclagem no auxiliar; dividir devolve as células", () => {
    const ctx = abrir(md)
    let e = celulasDe(ctx.estado, "a1", "b2")
    expect(estadoTabela(e)).toMatchObject({ podeMesclar: true, podeDividir: false })
    e = fazer(e, mesclarCelulas)
    const tabela = e.doc.firstChild!.firstChild!
    expect(tabela.child(1).firstChild!.attrs).toMatchObject({ colspan: 2, rowspan: 2 })
    expect(tabela.child(2).childCount).toBe(1)
    expect(tabela.child(1).firstChild!.firstChild!.childCount).toBe(7) // a1 ↵ b1 ↵ a2 ↵ b2
    const salvo = salvar(e, ctx)
    expect(salvo.md).toBe("| A | B | C |\n| --- | --- | ---: |\n| a1<br>b1<br>a2<br>b2 |  | c1 |\n|  |  | c2 |\n")
    const reaberto = abrirPar(salvo.md, salvo.aux).doc.firstChild!
    expect(reaberto.child(1).firstChild!.attrs).toMatchObject({ colspan: 2, rowspan: 2 })
    expect(reaberto.child(2).childCount).toBe(1)

    e = cursor(e, "c1")
    e = e.apply(e.tr.setSelection(CellSelection.create(e.doc, celulas(e.doc).get("a1b1a2b2")!)))
    expect(estadoTabela(e)?.podeDividir).toBe(true)
    e = fazer(e, dividirCelula)
    expect(salvar(e, ctx).md).toBe("| A | B | C |\n| --- | --- | ---: |\n| a1<br>b1<br>a2<br>b2 |  | c1 |\n|  |  | c2 |\n")
    expect(e.doc.firstChild!.firstChild!.child(2).childCount).toBe(3)
  })

  it("não mescla quando uma célula mesclada sai da seleção", () => {
    const ctx = abrir(md)
    let e = fazer(celulasDe(ctx.estado, "a1", "a2"), mesclarCelulas)
    // Uma seleção que pega só parte da célula mesclada (A até b1 cobre a linha 1, mas a1a2 desce até a 2).
    const c = celulas(e.doc)
    e = e.apply(e.tr.setSelection(CellSelection.create(e.doc, c.get("A")!, c.get("b1")!)))
    expect(mesclarCelulas(e)).toBe(false)
    expect(estadoTabela(e)?.podeMesclar).toBe(false)
    e = e.apply(e.tr.setSelection(CellSelection.create(e.doc, c.get("a1a2")!, c.get("b1")!)))
    expect(mesclarCelulas(e)).toBe(true)
  })

  it("Backspace com a tabela inteira selecionada apaga a tabela; com parte dela, não", () => {
    const ctx = abrir("Antes.\n\n" + md + "\nDepois.\n")
    const parte = celulasDe(ctx.estado, "a1", "b2")
    expect(apagarSelecaoDeTabela(parte)).toBe(false)
    const toda = celulasDe(ctx.estado, "A", "c2")
    const e = fazer(toda, apagarSelecaoDeTabela)
    let tabelas = 0
    e.doc.descendants(n => { if (n.type.name === "tabela") tabelas++ })
    expect(tabelas).toBe(0)
    expect(e.doc.textContent).toBe("Antes.Depois.")
  })

  it("a seleção que entra numa tabela pega a tabela inteira, e a de célula em célula seleciona as células", () => {
    const ctx = abrir("Antes.\n\n" + md + "\nDepois.\n")
    const doc = ctx.estado.doc, c = celulas(doc)
    let tabela = { de: 0, ate: 0 }
    doc.descendants((n, pos) => { if (n.type.name === "tabela") tabela = { de: pos, ate: pos + n.nodeSize } })
    const s = selecaoSobreTabelas(doc, 3, c.get("b1")! + 2)
    expect(s.from).toBe(3)
    expect(s.to).toBeGreaterThan(tabela.ate)
    const volta = selecaoSobreTabelas(doc, c.get("b1")! + 2, 3)
    expect([volta.from, volta.to]).toEqual([3, s.to])
    expect(selecaoSobreTabelas(doc, c.get("a1")! + 2, c.get("c2")! + 2)).toBeInstanceOf(CellSelection)
    // Apagar a seleção que atravessa a tabela tira a tabela toda.
    const e = ctx.estado.apply(ctx.estado.tr.setSelection(s).deleteSelection())
    let tabelas = 0
    e.doc.descendants(n => { if (n.type.name === "tabela") tabelas++ })
    expect(tabelas).toBe(0)
  })

  it("Backspace com linhas ou colunas inteiras selecionadas apaga essas linhas ou colunas", () => {
    const ctx = abrir(md)
    const linha = fazer(celulasDe(ctx.estado, "a1", "c1"), apagarSelecaoDeTabela)
    expect(salvar(linha, ctx).md).toBe("| A | B | C |\n| --- | --- | ---: |\n| a2 | b2 | c2 |\n")
    const coluna = fazer(celulasDe(ctx.estado, "B", "b2"), apagarSelecaoDeTabela)
    expect(salvar(coluna, ctx).md).toBe("| A | C |\n| --- | ---: |\n| a1 | c1 |\n| a2 | c2 |\n")
  })
})

describe("tabelas do Word", () => {
  const atributos = (e: EditorState, texto: string) => e.doc.nodeAt(celulas(e.doc).get(texto)!)!.attrs
  const tabelaDe = (e: EditorState) => { let t: Node | undefined; e.doc.descendants(n => { if (n.type.name === "tabela") t = n }); return t! }

  it("guarda estilo, fundo, bordas, alinhamento e larguras no auxiliar, sem mudar o .md, e reabre igual", () => {
    const ctx = abrir(md)
    let e = celulasDe(ctx.estado, "a1", "b2")
    e = fazer(e, sombrearCelulas("#e3ebe0"))
    e = fazer(e, alinharVertical("meio"))
    e = fazer(e, estiloDeTabela("listrada"))
    e = fazer(e, ajustarTabela("distribuir"))
    e = fazer(e, alternarRepetirCabecalho)
    const salvo = salvar(e, ctx)
    expect(salvo.md).toBe(md)
    const doc = new DocumentoDaVista().abrir(abrirPar(salvo.md, salvo.aux).doc)
    let tabela: Node | undefined
    const vistas = new Map<string, Node>()
    doc.descendants(n => { if (n.type.name === "tabela") tabela = n; if (n.type.name === "celula") vistas.set(n.textContent, n) })
    expect(tabela!.attrs).toMatchObject({ estilo: "listrada", repetirCabecalho: false, larguras: [1 / 3, 1 / 3, 1 / 3] })
    expect(vistas.get("b2")!.attrs).toMatchObject({ fundo: "#e3ebe0", vertical: "meio" })
    expect(vistas.get("c1")!.attrs).toMatchObject({ fundo: null, vertical: null })
  })

  it("sem bordas tira a linha dos dois lados da divisa, e as bordas do estilo voltam", () => {
    const ctx = abrir(md)
    let e = cursor(ctx.estado, "b1")
    e = fazer(e, bordasDasCelulas("nenhuma"))
    expect(atributos(e, "b1").bordas).toEqual({ cima: false, baixo: false, esquerda: false, direita: false })
    expect(atributos(e, "a1").bordas).toEqual({ direita: false })
    expect(atributos(e, "c1").bordas).toEqual({ esquerda: false })
    expect(atributos(e, "B").bordas).toEqual({ baixo: false })
    expect(atributos(e, "b2").bordas).toEqual({ cima: false })
    e = fazer(e, bordasDasCelulas("estilo"))
    expect(atributos(e, "b1").bordas).toBeNull()
  })

  it("bordas externas só nos lados de fora da seleção", () => {
    const ctx = abrir(md)
    let e = celulasDe(ctx.estado, "a1", "b2")
    e = fazer(e, bordasDasCelulas("externas"))
    expect(atributos(e, "a1").bordas).toEqual({ cima: true, esquerda: true })
    expect(atributos(e, "b2").bordas).toEqual({ baixo: true, direita: true })
    expect(atributos(e, "c1").bordas).toEqual({ esquerda: true })
  })

  it("as larguras seguem as colunas apagadas e inseridas", () => {
    const ctx = abrir(md)
    let e = cursor(ctx.estado, "a1")
    const pos = (() => { let p = -1; e.doc.descendants((n, q) => { if (n.type.name === "tabela") p = q }); return p })()
    e = fazer(e, definirLarguras(pos, [0.2, 0.3, 0.5]))
    e = cursor(e, "b1")
    e = fazer(e, apagarColunaTabela)
    expect(tabelaDe(e).attrs.larguras).toEqual([0.2, 0.5])
    e = cursor(e, "a1")
    e = fazer(e, inserirColunaEsquerda)
    const l = tabelaDe(e).attrs.larguras as number[]
    expect(l).toHaveLength(3)
    expect(l.reduce((a, b) => a + b, 0)).toBeCloseTo(1)
    expect(l[1] / l[2]).toBeCloseTo(0.4)
    e = fazer(e, ajustarTabela("conteudo"))
    expect(tabelaDe(e).attrs).toMatchObject({ larguras: null, ajuste: "conteudo" })
  })

  it("o estado da guia mostra o que está aplicado", () => {
    const ctx = abrir(md)
    let e = cursor(ctx.estado, "a1")
    expect(estadoTabela(e)).toMatchObject({ estilo: "grade", fundo: null, vertical: "topo", repetirCabecalho: true, ajuste: null })
    e = fazer(e, sombrearCelulas("#d9d9d9"))
    e = fazer(e, estiloDeTabela("destaque"))
    expect(estadoTabela(e)).toMatchObject({ estilo: "destaque", fundo: "#d9d9d9" })
    e = celulasDe(e, "a1", "b1")
    expect(estadoTabela(e)!.fundo).toBe("")
  })

  it("recusa uma cor que não é hexadecimal", () => {
    const ctx = abrir(md)
    const e = cursor(ctx.estado, "a1")
    expect(sombrearCelulas("red; background: url(x)")(e)).toBe(false)
  })
})

describe("larguras arrastadas no histórico", () => {
  it("desfazer e refazer o arrasto da divisa", () => {
    const par = abrirPar("| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n"), vista = new DocumentoDaVista()
    let e = EditorState.create({ doc: vista.abrir(par.doc), plugins: [history(), tableEditing()] })
    let pos = -1
    e.doc.descendants((no, p) => { if (no.type.name === "tabela") pos = p })
    const larguras = () => e.doc.nodeAt(pos)!.attrs.larguras
    const passo = (c: Command) => { c(e, tr => { e = e.apply(tr) }) }
    passo(definirLarguras(pos, [0.2, 0.3, 0.5]))
    expect(larguras()).toEqual([0.2, 0.3, 0.5])
    passo(undo)
    expect(larguras()).toBeNull()
    passo(redo)
    expect(larguras()).toEqual([0.2, 0.3, 0.5])
  })
})

