import { describe, expect, it } from "vitest"
import { EditorState, NodeSelection, TextSelection } from "prosemirror-state"
import { abrirPar, salvarPar } from "../nucleo/par"
import { ConversorDocumento, opcoesDoSumario } from "../paginas/documento"
import type { BlocoTabela, ModeloPagina } from "../paginas/modelo"
import { Paginador } from "../paginas/paginar"
import { linhasDaPagina } from "../paginas/resultado"
import { DocumentoDaVista } from "./documento"
import { inserirSumario } from "./referencias"

const medidor = { largura: (t: string) => t.length * 5, metricas: () => ({ ascendente: 7, descendente: 3 }) }
const modelo: ModeloPagina = {
  largura: 300, altura: 120, colunas: 1, vao: 0, espelhada: false,
  margens: { interna: 10, externa: 10, cima: 10, baixo: 10 },
  fonteCabecalho: "10px serif", fonteRodape: "10px serif", notas: { antes: 2, fio: 1 },
}

const textoDasCelulas = (t: BlocoTabela) => t.linhas.map(l => l.celulas.map(c => c.blocos[0].texto))

describe("sumário", () => {
  it("lê o bloco do plugin como sumário e o escreve de volta igual", () => {
    for (const md of ["# A\n\n```table-of-contents\n```\n", "```toc\ntitle: Índice\nmaxLevel: 2\n```\n\n## B"]) {
      const par = abrirPar(md)
      const sumario = par.doc.content.content.find(n => n.type.name === "sumario")
      expect(sumario).toBeDefined()
      expect(salvarPar(par.doc, par.fonte, par.aux).md).toBe(md)
    }
    expect(opcoesDoSumario("title: \"Índice\"\nminLevel: 2\nmaxLevel: 9")).toEqual({ titulo: "Índice", min: 2, max: 6 })
    expect(opcoesDoSumario("title:")).toMatchObject({ titulo: "" })
  })

  it("lista os títulos nos níveis pedidos, com a página de cada um", () => {
    const md = "```table-of-contents\nminLevel: 2\n```\n\n# Livro\n\n## Um\n\n" + "Texto.\n\n".repeat(12) + "### Um ponto um\n\n## Dois"
    const conversor = new ConversorDocumento(medidor), paginador = new Paginador(medidor)
    const { doc } = abrirPar(md)
    let composto = paginador.compor({ secoes: [conversor.secao(doc, { modelo })] })
    let voltas = 0
    while (conversor.atualizarPaginas(composto)) {
      composto = paginador.recompor({ secoes: [conversor.secao(doc, { modelo })] }, composto)
      voltas++
    }
    expect(voltas).toBe(1)
    const tabela = conversor.blocos(doc)[0] as BlocoTabela
    expect(tabela.semBordas).toBe(true)
    const linhas = textoDasCelulas(tabela)
    expect(linhas[0]).toEqual(["Sumário"])
    expect(linhas.slice(1).map(l => l[0])).toEqual(["Um", "Um ponto um", "Dois"])
    // As páginas são as da composição (e os títulos estão em páginas diferentes).
    const paginaDe = (texto: string) => composto.paginas.find(p => linhasDaPagina(p).some(l => l.bloco.titulo && l.bloco.texto === texto))?.rotulo
    expect(linhas.slice(1).map(l => l[1])).toEqual(["Um", "Um ponto um", "Dois"].map(paginaDe))
    expect(new Set(linhas.slice(1).map(l => l[1])).size).toBeGreaterThan(1)
    expect(tabela.linhas[2].celulas[0].blocos[0].estilo.esquerda).toBeGreaterThan(tabela.linhas[1].celulas[0].blocos[0].estilo.esquerda)
    expect(tabela.linhas.every(l => l.celulas.every(c => c.blocos[0].gerado))).toBe(true)
  })

  it("insere o sumário depois do bloco do cursor e o deixa selecionado", () => {
    const par = abrirPar("# Título\n\n\n\nTexto."), vista = new DocumentoDaVista()
    let e = EditorState.create({ doc: vista.abrir(par.doc) })
    e = e.apply(e.tr.setSelection(TextSelection.create(e.doc, 2)))
    expect(inserirSumario(e, tr => { e = e.apply(tr) })).toBe(true)
    expect(e.selection).toBeInstanceOf(NodeSelection)
    expect(salvarPar(vista.projetar(e.doc).doc, par.fonte, par.aux).md).toBe("# Título\n\n```table-of-contents\n```\n\nTexto.")
  })
})
