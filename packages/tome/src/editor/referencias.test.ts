import { describe, expect, it } from "vitest"
import { EditorState, NodeSelection, TextSelection } from "prosemirror-state"
import { abrirPar, salvarPar } from "../nucleo/par"
import { ConversorDocumento, opcoesDoSumario } from "../paginas/documento"
import type { BlocoTabela, BlocoTexto, ModeloPagina } from "../paginas/modelo"
import { Fragment } from "prosemirror-model"
import { Paginador } from "../paginas/paginar"
import { linhasDaPagina } from "../paginas/resultado"
import { DocumentoDaVista } from "./documento"
import { criarAncora, estadoReferencia, inserirReferencia, inserirSumario, listarDestinos, mostrarReferencia } from "./referencias"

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

describe("referências cruzadas", () => {
  const md = "# Livro\n\n## Parte um\n\nVeja [[#Parte dois]] e [[#^alvo]] e [[#Parte dois|apelido]].\n\n## Parte dois\n\nUm bloco marcado. ^alvo"

  it("lê o link sem apelido para o próprio capítulo como referência, e o com apelido como link", () => {
    const par = abrirPar(md)
    const p = par.doc.child(2)
    const refs: string[] = []
    p.forEach(f => { if (f.type.name === "referencia") refs.push(f.attrs.alvo) })
    expect(refs).toEqual(["#Parte dois", "#^alvo"])
    expect(p.textContent).toContain("apelido")
    expect(salvarPar(par.doc, par.fonte, par.aux).md).toBe(md)
  })

  it("guarda no auxiliar o que a referência mostra, sem mudar o .md", () => {
    const par = abrirPar(md), vista = new DocumentoDaVista()
    let e = EditorState.create({ doc: vista.abrir(par.doc) })
    let pos = -1
    e.doc.descendants((n, p) => { if (pos < 0 && n.type.name === "referencia") pos = p; return pos < 0 })
    e = e.apply(e.tr.setSelection(NodeSelection.create(e.doc, pos)))
    expect(estadoReferencia(e).mostrar).toBe("titulo")
    expect(mostrarReferencia("ambos")(e, tr => { e = e.apply(tr) })).toBe(true)
    const salvo = salvarPar(vista.projetar(e.doc).doc, par.fonte, par.aux)
    expect(salvo.md).toBe(md)
    let reaberta: string | undefined
    abrirPar(salvo.md, salvo.aux).doc.descendants(n => { if (!reaberta && n.type.name === "referencia") reaberta = n.attrs.mostrar; return true })
    expect(reaberta).toBe("ambos")
  })

  it("mostra o título, a página ou os dois, com a página da composição", () => {
    const texto = "## Parte um\n\nVeja [[#Parte dois]], [[#^alvo]] e [[#Sumida]].\n\n" + "Texto.\n\n".repeat(12) + "## Parte dois\n\nUm bloco marcado. ^alvo"
    const { doc } = abrirPar(texto)
    const comMostrar = (mostrar: string) => {
      const p = doc.child(1), filhos: import("prosemirror-model").Node[] = []
      p.forEach(f => filhos.push(f.type.name === "referencia" ? f.type.create({ ...f.attrs, mostrar }) : f))
      return doc.copy(doc.content.replaceChild(1, p.copy(Fragment.fromArray(filhos))))
    }
    const rotulos = (d: typeof doc) => {
      const conversor = new ConversorDocumento(medidor), paginador = new Paginador(medidor)
      let composto = paginador.compor({ secoes: [conversor.secao(d, { modelo })] })
      while (conversor.atualizarPaginas(composto)) composto = paginador.recompor({ secoes: [conversor.secao(d, { modelo })] }, composto)
      const pagina = composto.paginas.find(p => linhasDaPagina(p).some(l => l.bloco.texto === "Parte dois"))!.rotulo
      const p = conversor.blocos(d)[1] as BlocoTexto
      return { pagina, rotulos: p.trechos.filter(t => t.rotulo !== undefined).map(t => t.rotulo) }
    }
    expect(rotulos(doc).rotulos).toEqual(["Parte dois", "Parte dois", "Sumida"])
    const { pagina, rotulos: soPagina } = rotulos(comMostrar("pagina"))
    expect(pagina).not.toBe("1")
    expect(soPagina).toEqual([pagina, pagina, "?"])
    expect(rotulos(comMostrar("ambos")).rotulos[0]).toBe(`Parte dois, p. ${pagina}`)
  })

  it("insere [[#Título]] e, para título repetido ou com caractere do link, cria uma âncora", () => {
    const par = abrirPar("## Mesmo\n\nTexto aqui.\n\n## Mesmo\n\n## Com # dentro"), vista = new DocumentoDaVista()
    let e = EditorState.create({ doc: vista.abrir(par.doc) })
    const destinos = listarDestinos(e)
    expect(destinos.map(d => d.texto)).toEqual(["Mesmo", "Mesmo", "Com # dentro"])
    const noTexto = () => { let p = -1; e.doc.descendants((n, q) => { if (p < 0 && n.textContent === "Texto aqui." && n.isTextblock) p = q + 1 + 5; return p < 0 }); return p }
    for (const d of [destinos[1], destinos[2]]) {
      e = e.apply(e.tr.setSelection(TextSelection.create(e.doc, noTexto())))
      expect(inserirReferencia(listarDestinos(e).find(x => x.pos >= d.pos && x.texto === d.texto)!, "titulo")(e, tr => { e = e.apply(tr) })).toBe(true)
    }
    const salvo = salvarPar(vista.projetar(e.doc).doc, par.fonte, par.aux).md
    expect(salvo).toMatch(/^## Mesmo\n\nTexto\[\[#\^ref-[a-z0-9]+\]\]\[\[#\^ref-[a-z0-9]+\]\] aqui\.\n\n## Mesmo \^ref-[a-z0-9]+\n\n## Com # dentro \^ref-[a-z0-9]+$/)
    e = e.apply(e.tr.setSelection(TextSelection.create(e.doc, noTexto())))
    expect(criarAncora(e, tr => { e = e.apply(tr) })).toBe(true)
    expect(criarAncora(e)).toBe(false)
  })
})
