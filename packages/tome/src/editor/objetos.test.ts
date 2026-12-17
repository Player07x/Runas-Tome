import { describe, expect, it } from "vitest"
import { EditorState, NodeSelection, TextSelection, type Command } from "prosemirror-state"
import { abrirPar, salvarPar } from "../nucleo/par"
import { DocumentoDaVista } from "./documento"
import {
  apagarImagem, definirAlt, definirLivre, definirVolta, espelhar, girar, inserirForma, inserirImagem, inserirLegenda, inserirQuadro,
  mudarCamada, mudarForma, mudarQuadro, objetoSelecionado, pluginLegendas, recortar, redimensionar,
} from "./objetos"

function abrir(md: string) {
  const par = abrirPar(md), vista = new DocumentoDaVista()
  return { par, vista, estado: EditorState.create({ doc: vista.abrir(par.doc), plugins: [pluginLegendas()] }) }
}
function fazer(estado: EditorState, comando: Command) {
  let novo = estado
  expect(comando(estado, tr => { novo = estado.applyTransaction(tr).state })).toBe(true)
  expect(() => novo.doc.check()).not.toThrow()
  return novo
}
const salvar = (estado: EditorState, ctx: ReturnType<typeof abrir>) => salvarPar(ctx.vista.projetar(estado.doc).doc, ctx.par.fonte, ctx.par.aux)
const noFim = (e: EditorState) => e.apply(e.tr.setSelection(TextSelection.atEnd(e.doc)))
function selecionarImagem(e: EditorState, n = 0) {
  const achadas: number[] = []
  e.doc.descendants((no, pos) => { if (no.type.name === "imagem") achadas.push(pos) })
  return e.apply(e.tr.setSelection(NodeSelection.create(e.doc, achadas[n])))
}

describe("imagens no editor", () => {
  it("insere a imagem como bloco depois do parágrafo e a deixa selecionada", () => {
    const ctx = abrir("Um parágrafo.\n")
    const e = fazer(noFim(ctx.estado), inserirImagem({ src: "foto.png", alt: "Mapa" }))
    expect(objetoSelecionado(e)).toMatchObject({ tipo: "imagem", sozinha: true, alt: "Mapa", volta: "linha" })
    expect(salvar(e, ctx).md).toBe("Um parágrafo.\n\n![[foto.png|Mapa]]\n")
  })

  it("muda tamanho, volta, giro, espelho, recorte e posição livre; o .md guarda só o tamanho", () => {
    const ctx = abrir("Texto.\n\n![[foto.png|Mapa|400x200]]\n")
    let e = selecionarImagem(ctx.estado)
    e = fazer(e, redimensionar(300, 150))
    e = fazer(e, definirVolta("quadrado"))
    e = fazer(e, girar(30))
    e = fazer(e, girar(-60))
    e = fazer(e, espelhar("h"))
    e = fazer(e, recortar({ cima: 0, baixo: 0, esquerda: 0.25, direita: 0.25 }))
    const s = objetoSelecionado(e)
    expect(s).toMatchObject({ tipo: "imagem", largura: 150, altura: 150, posicao: "esquerda", volta: "quadrado" })
    expect(s?.tipo === "imagem" && s.visual).toMatchObject({ giro: -30, espelharH: true, recorte: { esquerda: 0.25, direita: 0.25 } })
    e = fazer(e, definirLivre({ x: 20.04, y: 31.66 }))
    expect(objetoSelecionado(e)).toMatchObject({ visual: { livre: { x: 20, y: 31.7 } }, volta: "quadrado" })
    e = fazer(e, definirAlt("Mapa | do reino"))
    const { md, aux } = salvar(e, ctx)
    expect(md).toBe("Texto.\n\n![[foto.png|Mapa   do reino|esquerda|150x150]]\n")
    // Reabrir traz a mesma aparência do auxiliar.
    const de = abrir(md)
    const reaberto = abrirPar(md, aux)
    let img: Record<string, unknown> = {}
    reaberto.doc.descendants(n => { if (n.type.name === "imagem") img = n.attrs })
    expect(img).toMatchObject({ giro: -30, espelhar: "h", livre: { x: 20, y: 31.7 }, volta: "quadrado" })
    expect(de).toBeTruthy()
    // Voltar à linha tira a posição livre.
    e = fazer(e, definirVolta("linha"))
    expect(objetoSelecionado(e)).toMatchObject({ volta: "linha", visual: { livre: null } })
  })

  it("apaga a imagem com o parágrafo dela", () => {
    const ctx = abrir("Antes.\n\n![[foto.png]]\n\nDepois.\n")
    const e = fazer(selecionarImagem(ctx.estado), apagarImagem)
    expect(salvar(e, ctx).md).toBe("Antes.\n\nDepois.\n")
  })

  it("põe legendas numeradas e as renumera quando uma imagem entra antes", () => {
    const ctx = abrir("![[a.png]]\n\n![[b.png]]\n")
    let e = fazer(selecionarImagem(ctx.estado, 1), inserirLegenda)
    e = e.apply(e.tr.insertText(": Segunda"))
    e = fazer(selecionarImagem(e, 0), inserirLegenda)
    expect(salvar(e, ctx).md).toBe("![[a.png]]\n\nFigura 1\n\n![[b.png]]\n\nFigura 2: Segunda\n")
    e = fazer(e.apply(e.tr.setSelection(TextSelection.create(e.doc, 1))), inserirImagem({ src: "c.png" }))
    e = fazer(e, inserirLegenda)
    expect(salvar(e, ctx).md.match(/Figura \d+/gu)).toEqual(["Figura 1", "Figura 2", "Figura 3"])
    expect(objetoSelecionado(selecionarImagem(e, 1))).toMatchObject({ legenda: true })
  })
})

describe("formas", () => {
  it("insere uma forma com o SVG embutido e refaz o desenho ao mudar cor e tamanho", () => {
    const ctx = abrir("Texto.\n")
    let e = fazer(noFim(ctx.estado), inserirForma("estrela"))
    const antes = objetoSelecionado(e)
    expect(antes).toMatchObject({ tipo: "imagem", forma: { tipo: "estrela" }, posicao: "centro" })
    const src1 = antes?.no.attrs.src as string
    expect(src1.startsWith("data:image/svg+xml,")).toBe(true)
    e = fazer(e, mudarForma({ preenchimento: "#123456" }))
    e = fazer(e, redimensionar(200, 100))
    const src2 = objetoSelecionado(e)?.no.attrs.src as string
    expect(src2).not.toBe(src1)
    expect(decodeURIComponent(src2)).toContain("#123456")
    expect(decodeURIComponent(src2)).toContain("viewBox='0 0 200 100'")
    const { md, aux } = salvar(e, ctx)
    expect(md).toMatch(/^Texto\.\n\n!\[Estrela\|centro\|200x100\]\(data:image\/svg\+xml,/u)
    expect(aux).toContain("#123456")
  })
})

describe("caixas de texto", () => {
  it("insere a caixa com o texto selecionado, muda o desenho e guarda no auxiliar", () => {
    const ctx = abrir("Texto.\n")
    let e = fazer(noFim(ctx.estado), inserirQuadro("balao"))
    expect(e.doc.textBetween(e.selection.from, e.selection.to)).toBe("Fala do balão.")
    expect(objetoSelecionado(e)).toMatchObject({ tipo: "quadro", dentro: true, quadro: { forma: "balao" } })
    e = fazer(e, mudarQuadro({ cauda: "cima-direita", largura: 70, livre: { x: 10, y: 20 }, volta: "quadrado" }))
    e = fazer(e, mudarCamada(1))
    const { md, aux } = salvar(e, ctx)
    expect(md).toBe("Texto.\n\n> [!quadro]\n> Fala do balão.\n")
    const reaberto = abrirPar(md, aux)
    let quadro: unknown
    reaberto.doc.descendants(n => { if (n.type.name === "caixa") quadro = n.attrs.quadro })
    expect(quadro).toMatchObject({ forma: "balao", cauda: "cima-direita", largura: 70, livre: { x: 10, y: 20 }, camada: 1 })
  })
})
