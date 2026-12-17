import { describe, expect, it } from "vitest"
import { posicaoNoPonto } from "./cursor"
import type { Medidor } from "./medir"
import type { Bloco, BlocoImagem, BlocoQuadro, BlocoTexto, EstiloParagrafo, ModeloPagina, Secao } from "./modelo"
import { Paginador } from "./paginar"
import { linhasDaPagina } from "./resultado"
import { VISUAL_PADRAO } from "../nucleo/imagens"

const fixo: Medidor = { largura: texto => [...texto].length, metricas: () => ({ ascendente: 7, descendente: 3 }) }
const modelo: ModeloPagina = {
  largura: 12, altura: 100, colunas: 1, vao: 2, espelhada: false, margens: { interna: 0, externa: 0, cima: 0, baixo: 0 },
  fonteCabecalho: "10px serif", fonteRodape: "10px serif", notas: { antes: 2, fio: 1 },
}
function texto(t: string, estilo: Partial<EstiloParagrafo> = {}): BlocoTexto {
  return {
    chave: {}, tipo: "texto", texto: t, trechos: t.length ? [{ de: 0, ate: t.length, fonte: "10px serif" }] : [],
    estilo: {
      entrelinha: 10, antes: 0, depois: 0, recuo: 0, esquerda: 0, direita: 0, alinhamento: "esquerda",
      hifenizar: false, viuvas: 1, orfas: 1, manterComProximo: false, manterJunto: false, ...estilo,
    },
  }
}
const imagem = (o: Partial<BlocoImagem>): BlocoImagem => ({
  tipo: "imagem", chave: {}, src: "", alt: "", largura: 4, altura: 15, alinhamento: "esquerda", antes: 0, depois: 0, margem: 1, ...o,
})
const secao = (blocos: readonly Bloco[], m: Partial<ModeloPagina> = {}): Secao =>
  ({ chave: {}, modelo: { ...modelo, ...m }, blocos, comeca: "continua", equilibrar: false, semCabecalhoNaPrimeira: true })
const compor = (...secoes: Secao[]) => new Paginador(fixo, null).compor({ secoes })
const linha = (n: number) => Array.from({ length: n }, (_, i) => String.fromCharCode(97 + i)).join("\n")
const linhasDe = (r: ReturnType<typeof compor>, b: BlocoTexto, pagina = 0) => linhasDaPagina(r.paginas[pagina]).filter(l => l.bloco === b)
const coluna = (r: ReturnType<typeof compor>, pagina = 0) => r.paginas[pagina].bandas[0].colunas[0]

describe("objetos com posição livre na página", () => {
  it("o texto antes do parágrafo da imagem também a contorna, e a imagem não ocupa lugar no fluxo", () => {
    const antes = texto(linha(3)), depois = texto(linha(2))
    const figura = imagem({ volta: "quadrado", livre: { x: 0, y: 0 }, largura: 40 })
    const r = compor(secao([antes, figura, depois], { largura: 100 }))
    expect(linhasDe(r, antes).map(l => [l.linha.x, l.y])).toEqual([[41, 0], [41, 10], [0, 20]])
    expect(linhasDe(r, depois).map(l => l.y)).toEqual([30, 40])
    expect(coluna(r).imagens[0]).toMatchObject({ x: 0, y: 0, largura: 40, altura: 15 })
  })

  it("a faixa ao lado estreita demais fica vazia", () => {
    const b = texto(linha(3))
    const r = compor(secao([imagem({ volta: "quadrado", livre: { x: 0, y: 0 } }), b]))
    expect(linhasDe(r, b).map(l => [l.linha.x, l.y])).toEqual([[0, 16], [0, 26], [0, 36]])
  })

  it("corre do lado com mais espaço", () => {
    const b = texto(linha(3))
    // A imagem no meio da folha larga: o texto fica à esquerda (mais espaço).
    const r = compor(secao([imagem({ volta: "quadrado", livre: { x: 60, y: 0 }, largura: 20 }), b], { largura: 100 }))
    expect(linhasDe(r, b).map(l => [l.linha.x, l.linha.largura])).toEqual([[0, 59], [0, 59], [0, 100]])
  })

  it("acima e abaixo: o texto para em cima e continua embaixo", () => {
    const b = texto(linha(3))
    const r = compor(secao([imagem({ volta: "acima-abaixo", livre: { x: 2, y: 0 } }), b]))
    expect(linhasDe(r, b).map(l => l.y)).toEqual([16, 26, 36])
  })

  it("atrás do texto: nada desvia", () => {
    const b = texto(linha(2))
    const r = compor(secao([b, imagem({ volta: "atras", livre: { x: 0, y: 0 } })]))
    expect(linhasDe(r, b).map(l => [l.linha.x, l.y])).toEqual([[0, 0], [0, 10]])
    expect(coluna(r).imagens).toHaveLength(1)
  })

  it("não ocupa lugar e não desvia o texto quando fica na frente, mesmo no fluxo", () => {
    const a = texto("a"), b = texto("b")
    const r = compor(secao([a, imagem({ volta: "frente", alinhamento: "direita" }), b]))
    expect(linhasDe(r, b).map(l => [l.linha.x, l.y])).toEqual([[0, 10]])
    expect(coluna(r).imagens[0]).toMatchObject({ x: 8, y: 10 })
  })
})

describe("flutuantes", () => {
  it("o texto ao lado começa rente ao alto da flutuante, mesmo com espaço depois dela", () => {
    const a = texto("a"), b = texto(linha(2))
    const r = compor(secao([a, imagem({ flutua: "esquerda", volta: "quadrado", antes: 5, depois: 10 }), b]))
    expect(coluna(r).imagens[0].y).toBe(15)
    expect(linhasDe(r, b).map(l => [l.linha.x, l.y])).toEqual([[5, 15], [5, 25]])
  })
})

describe("giro", () => {
  it("a imagem girada ocupa a caixa em volta e guarda o quadro", () => {
    const b = texto("a")
    const r = compor(secao([imagem({ largura: 4, altura: 2, visual: { ...VISUAL_PADRAO, giro: 90 } }), b]))
    const posta = coluna(r).imagens[0]
    expect(posta.largura).toBeCloseTo(2)
    expect(posta.altura).toBeCloseTo(4)
    expect(posta.quadro).toEqual({ largura: 4, altura: 2 })
    expect(linhasDe(r, b)[0].y).toBeCloseTo(4)
  })

  it("encolhe a imagem girada maior que a coluna", () => {
    const r = compor(secao([imagem({ largura: 24, altura: 6, visual: { ...VISUAL_PADRAO, giro: 0 } })]))
    expect(coluna(r).imagens[0]).toMatchObject({ largura: 12, altura: 3, quadro: { largura: 12, altura: 3 } })
  })
})

describe("caixas de texto", () => {
  const quadro = (o: Partial<BlocoQuadro>, blocos: BlocoTexto[]): BlocoQuadro => ({
    tipo: "quadro", chave: {}, blocos, largura: 6, altura: null, preenchimento: 1, forma: "retangulo", fundo: null, contorno: null,
    espessura: 1, cauda: "baixo-esquerda", alinhamento: "direita", flutua: "direita", volta: "quadrado", antes: 0, depois: 0, margem: 1, ...o,
  })

  it("compõe o texto dentro da caixa e o de fora corre ao lado", () => {
    const dentro = texto("xy\nz"), fora = texto(linha(4))
    const r = compor(secao([quadro({}, [dentro]), fora]))
    const q = coluna(r).quadros[0]
    expect(q).toMatchObject({ x: 6, y: 0, largura: 6, altura: 22 })
    expect(q.linhas.map(l => [l.linha.x, l.y])).toEqual([[7, 1], [7, 11]])
    expect(linhasDe(r, fora).map(l => [l.linha.largura, l.y])).toEqual([[5, 0], [5, 10], [5, 20], [12, 30]])
    // As linhas da caixa estão na página para o editor pôr o cursor nelas.
    expect(linhasDe(r, dentro)).toHaveLength(2)
  })

  it("respeita a altura mínima e o clique dentro dela vai ao texto dela", () => {
    const dentro = texto("q"), fora = texto("abcdefghijkl")
    const r = compor(secao([quadro({ altura: 30, volta: "atras", livre: { x: 0, y: 0 }, flutua: null }, [dentro]), fora]))
    expect(coluna(r).quadros[0].altura).toBe(30)
    expect(posicaoNoPonto(r, 1, 2, 2, fixo)?.chave).toBe(dentro.chave)
    expect(posicaoNoPonto(r, 1, 10, 40, fixo)?.chave).toBe(fora.chave)
  })
})
