import { describe, expect, it } from "vitest"
import { EditorState, TextSelection, type Command } from "prosemirror-state"
import { history, undo } from "prosemirror-history"
import { abrirPar, salvarPar } from "../nucleo/par"
import { escreverTom, lerTom } from "../nucleo/tom"
import { lerEstilos } from "../nucleo/estilos"
import { ConversorDocumento } from "../paginas/documento"
import type { BlocoTexto } from "../paginas/modelo"
import { DocumentoDaVista } from "./documento"
import { aplicarEstiloCaractere, aplicarEstiloParagrafo, salvarEstilo, trocarTema } from "./estilos"

const medidor = { largura: (texto: string) => texto.length * 6, metricas: () => ({ ascendente: 7, descendente: 3 }) }
function fazer(estado: EditorState, comando: Command) {
  let novo = estado
  expect(comando(estado, tr => { novo = estado.apply(tr) })).toBe(true)
  return novo
}

describe("estilos e tema do documento", () => {
  it("salva estilos com nome e tema no auxiliar e recompõe a mesma aparência depois de abrir o .tom", () => {
    const md = "Frase para teste.\r\n\r\n# Título da amostra\r\n"
    const par = abrirPar(md), vista = new DocumentoDaVista()
    let estado = EditorState.create({ doc: vista.abrir(par.doc), plugins: [history()] })
    estado = fazer(estado, salvarEstilo("paragrafo", { id: "legenda", nome: "Legenda do manual", tamanho: 12, cor: "#004477" }))
    estado = fazer(estado, salvarEstilo("caractere", { id: "forte", nome: "Forte do manual", tamanho: 30, negrito: true, fonte: "Georgia" }))
    estado = fazer(estado, trocarTema({ corpo: "Arial", titulos: "Georgia", texto: "#123456", papel: "#fff8de" }))
    estado = fazer(estado, aplicarEstiloParagrafo("legenda"))
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, 2, 7)))
    estado = fazer(estado, aplicarEstiloCaractere("forte"))
    const doc = vista.projetar(estado.doc).doc, salvo = salvarPar(doc, par.fonte, par.aux)
    expect(salvo.md).toBe(md)
    const tom = lerTom(escreverTom({ livro: {}, capitulos: [{ id: "ensaio", nome: "ensaio", md, aux: salvo.aux }],
      imagens: new Map(), fontes: new Map(), outros: new Map() }))
    const novo = abrirPar(tom.capitulos[0].md, tom.capitulos[0].aux).doc
    expect(novo.attrs.tomeEstilos).toEqual(doc.attrs.tomeEstilos)
    expect(novo.firstChild?.attrs.estilo).toBe("legenda")
    expect(novo.firstChild?.firstChild?.marks[0]).toMatchObject({ attrs: { id: "forte" } })
    const c = new ConversorDocumento(medidor)
    const antes = c.secao(doc), depois = c.secao(novo)
    expect(depois.modelo.corPapel).toBe("#fff8de")
    expect(depois.modelo.corTexto).toBe("#123456")
    const p = depois.blocos[0] as BlocoTexto
    expect(p.trechos[0]).toMatchObject({ fonte: '700 40px "Georgia", Georgia, serif', cor: "#004477" })
    expect(p.estilo.entrelinha).toBe(56)
    expect(p.trechos[1].fonte).toContain('"Arial"')
    expect((depois.blocos[1] as BlocoTexto).trechos[0].fonte).toContain('"Georgia"')
    expect(depois.blocos.map(b => b.tipo === "texto" && b.trechos)).toEqual(antes.blocos.map(b => b.tipo === "texto" && b.trechos))
    const desfeito = fazer(fazer(fazer(estado, undo), undo), undo)
    expect(lerEstilos(desfeito.doc.attrs.tomeEstilos).tema).toEqual({})
  })

  it("aplica Título 4 como título em Markdown e volta ao parágrafo com Normal", () => {
    const par = abrirPar("Um rótulo.\n"), vista = new DocumentoDaVista()
    const e = EditorState.create({ doc: vista.abrir(par.doc) })
    const titulo = fazer(e, aplicarEstiloParagrafo("titulo-4"))
    expect(salvarPar(vista.projetar(titulo.doc).doc, par.fonte, par.aux).md).toMatch(/^#### Um rótulo\./)
    // O nível fica só no Markdown: se mudar no Obsidian, o estilo acompanha.
    expect(vista.projetar(titulo.doc).doc.firstChild?.attrs.estilo).toBeNull()
    const normal = fazer(titulo, aplicarEstiloParagrafo("normal"))
    expect(vista.projetar(normal.doc).doc.firstChild?.type.name).toBe("paragrafo")
  })

  it("não traz de volta do auxiliar anterior um tema desfeito depois de salvar", () => {
    const par = abrirPar("Texto.\n"), vista = new DocumentoDaVista()
    const inicial = EditorState.create({ doc: vista.abrir(par.doc), plugins: [history()] })
    const comTema = fazer(inicial, trocarTema({ papel: "#ffeedd" }))
    const primeiro = salvarPar(vista.projetar(comTema.doc).doc, par.fonte, par.aux)
    const salvo = abrirPar(primeiro.md, primeiro.aux)
    const desfeito = fazer(comTema, undo)
    const segundo = salvarPar(vista.projetar(desfeito.doc).doc, salvo.fonte, salvo.aux)
    expect(abrirPar(segundo.md, segundo.aux).doc.attrs.tomeEstilos).toBeNull()
  })

  it("preserva a regra dos gêmeos com estilos diferentes ao reancorar", () => {
    const md = "Texto gêmeo.\n\nTexto gêmeo.\n"
    const par = abrirPar(md), vista = new DocumentoDaVista()
    let e = EditorState.create({ doc: vista.abrir(par.doc) })
    e = fazer(e, aplicarEstiloParagrafo("citacao"))
    e = e.apply(e.tr.setSelection(TextSelection.create(e.doc, 2 + e.doc.firstChild!.firstChild!.nodeSize)))
    e = fazer(e, aplicarEstiloParagrafo("legenda"))
    const salvo = salvarPar(vista.projetar(e.doc).doc, par.fonte, par.aux)
    expect(salvo.md).toBe(md)
    const reancorado = abrirPar("Texto gêmeo.\n", salvo.aux)
    expect(reancorado.doc.firstChild?.attrs.estilo).toBeNull()
    expect(reancorado.perdas.some(p => p.motivo === "gêmeos com formatação diferente")).toBe(true)
  })

  it("ignora fontes e cores arbitrárias vindas de um auxiliar estranho", () => {
    const a = lerEstilos({ tema: { corpo: "url(https://exemplo.invalid)", titulos: 'X", serif; } body { color: red', texto: "red;display:none", papel: "#AABBCC" },
      caractere: [{ id: "a", nome: "Válido", tamanho: 10000, fonte: "Fonte do Sistema 2", cor: "#F0F1F2" }] })
    expect(a.tema).toEqual({ papel: "#aabbcc" })
    // Uma fonte instalada no sistema passa pelo nome da família; um nome com aspas, ponto e vírgula ou chaves, não.
    expect(a.caractere).toEqual([{ id: "a", nome: "Válido", fonte: "Fonte do Sistema 2", cor: "#f0f1f2" }])
  })
})
