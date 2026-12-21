import { describe, expect, it } from "vitest"
import { EditorState, type Command } from "prosemirror-state"
import { history, undo } from "prosemirror-history"
import { abrirPar, salvarPar } from "../nucleo/par"
import { folhaDaPagina, lerEstilos, lerPagina } from "../nucleo/estilos"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { ConversorDocumento, modeloDaPagina, modeloManual } from "../paginas/documento"
import { mm } from "../paginas/medir"
import { Paginador } from "../paginas/paginar"
import { definirPagina, paginaDoTema } from "./pagina"
import { modeloEditavel } from "./vista"

const medidor = { largura: (texto: string) => texto.length * 6, metricas: () => ({ ascendente: 7, descendente: 3 }) }
function fazer(estado: EditorState, comando: Command) {
  let novo = estado
  expect(comando(estado, tr => { novo = estado.apply(tr) })).toBe(true)
  return novo
}
const texto = Array.from({ length: 120 }, (_, i) => `Parágrafo de teste número ${i + 1}, com algumas palavras para encher a linha.`).join("\n\n")

describe("configurar página", () => {
  it("lê só o que é válido: tamanho, medidas, margens, faixas e números", () => {
    expect(lerPagina({ tamanho: "A5", paisagem: true, margens: { cima: 20, baixo: 20, interna: 22, externa: 15 }, espelhada: true,
      rodape: { centro: "{pagina}" }, numeracao: "romano", inicio: 3, primeiraSemCabecalho: false })).toEqual({
      tamanho: "A5", paisagem: true, margens: { cima: 20, baixo: 20, interna: 22, externa: 15 }, espelhada: true,
      rodape: { centro: "{pagina}" }, numeracao: "romano", inicio: 3, primeiraSemCabecalho: false,
    })
    expect(lerPagina({ tamanho: "A3" })).toBeUndefined()
    expect(lerPagina({ tamanho: "personalizado", largura: 10, altura: 200 })).toBeUndefined()
    expect(lerPagina({ margens: { cima: 10, baixo: 10, interna: 10 } })).toBeUndefined()
    expect(lerPagina({ cabecalho: { esquerda: "linha\num" } })).toEqual({ cabecalho: { esquerda: "linha um" } })
    expect(lerPagina({ inicio: 1, numeracao: "x" })).toEqual({ inicio: 1 })
    expect(lerPagina({ inicio: 0, numeracao: "x" })).toBeUndefined()
    expect(lerPagina("A4")).toBeUndefined()
  })

  it("vira a folha na paisagem e mantém a do tamanho personalizado", () => {
    expect(folhaDaPagina(undefined)).toEqual({ largura: 210, altura: 297 })
    expect(folhaDaPagina({ tamanho: "A5", paisagem: true })).toEqual({ largura: 210, altura: 148 })
    expect(folhaDaPagina({ tamanho: "personalizado", largura: 170, altura: 240 })).toEqual({ largura: 170, altura: 240 })
  })

  it("monta o modelo uma vez por página, com as faixas trocadas nas pares do livro espelhado", () => {
    const p = lerPagina({ tamanho: "A5", espelhada: true, cabecalho: { esquerda: "{livro}", direita: "{capitulo}" } })!
    const m = modeloDaPagina(p)
    expect(modeloDaPagina(p)).toBe(m)
    expect(m.largura).toBeCloseTo(mm(148))
    expect(m.altura).toBeCloseTo(mm(210))
    expect(m.cabecalho).toEqual({ impar: { esquerda: "{livro}", direita: "{capitulo}" }, par: { esquerda: "{capitulo}", centro: undefined, direita: "{livro}" } })
    expect(modeloDaPagina(undefined)).toBe(modeloManual)
    expect(modeloEditavel(2000, p)).toBe(m)
    expect(modeloEditavel(400, p).colunas).toBe(1)
    expect(modeloEditavel(400, p)).toBe(modeloEditavel(400, p))
  })

  it("pagina com o rodapé numerado a partir do número escolhido, e a primeira página sem cabeçalho", () => {
    let estado = EditorState.create({ doc: lerMarkdown(texto).doc, plugins: [history()] })
    estado = fazer(estado, definirPagina({ tamanho: "A5", cabecalho: { direita: "Cabeçalho" }, rodape: { centro: "{pagina} de {paginas}" }, numeracao: "romano", inicio: 3 }))
    const conversor = new ConversorDocumento(medidor)
    const secao = conversor.secao(estado.doc)
    expect(secao.modelo.largura).toBeCloseTo(mm(148))
    const { paginas } = new Paginador(medidor).compor({ secoes: [secao] })
    expect(paginas.length).toBeGreaterThan(2)
    expect(paginas.map(p => p.rotulo).slice(0, 3)).toEqual(["iii", "iv", "v"])
    expect(paginas[0].cabecalho).toEqual([])
    expect(paginas[1].cabecalho.map(f => f.texto)).toEqual(["Cabeçalho"])
    expect(paginas[1].rodape.map(f => f.texto)).toEqual([`iv de ${paginas.length}`])
  })

  it("vai ao auxiliar, volta ao reabrir o par e sai com um desfazer", () => {
    const md = "# Capítulo\n\nTexto curto.\n"
    const par = abrirPar(md, null)
    let estado = EditorState.create({ doc: par.doc, plugins: [history()] })
    estado = fazer(estado, definirPagina({ tamanho: "6x9", rodape: { externa: "x" } as never, numeracao: "romano-maiusculo" }))
    expect(paginaDoTema(estado.doc.attrs.tomeEstilos)).toEqual({ tamanho: "6x9", numeracao: "romano-maiusculo" })
    const salvo = salvarPar(estado.doc, par.fonte, par.aux ?? undefined)
    const reaberto = abrirPar(salvo.md, salvo.aux).doc
    expect(lerEstilos(reaberto.attrs.tomeEstilos).tema.pagina).toEqual({ tamanho: "6x9", numeracao: "romano-maiusculo" })
    estado = fazer(estado, undo)
    expect(paginaDoTema(estado.doc.attrs.tomeEstilos)).toBeUndefined()
  })
})
