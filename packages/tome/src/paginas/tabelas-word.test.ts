import { describe, expect, it } from "vitest"
import type { Medidor } from "./medir"
import type { BlocoTabela, BlocoTexto, CelulaTabela, ModeloPagina } from "./modelo"
import { Paginador } from "./paginar"
import { aparenciaDaCelula, type TonsDaTabela } from "./tabelas"

const fixo: Medidor = { largura: texto => [...texto].length, metricas: () => ({ ascendente: 7, descendente: 3 }) }
const modelo: ModeloPagina = {
  largura: 40, altura: 200, colunas: 1, vao: 2, espelhada: false, margens: { interna: 0, externa: 0, cima: 0, baixo: 0 },
  fonteCabecalho: "10px serif", fonteRodape: "10px serif", notas: { antes: 2, fio: 1 },
}
const texto = (t: string): BlocoTexto => ({
  chave: {}, tipo: "texto", texto: t, trechos: t.length ? [{ de: 0, ate: t.length, fonte: "10px serif" }] : [],
  estilo: {
    entrelinha: 10, antes: 0, depois: 0, recuo: 0, esquerda: 0, direita: 0, alinhamento: "esquerda",
    hifenizar: false, viuvas: 1, orfas: 1, manterComProximo: false, manterJunto: false,
  },
})
const tabela = (linhas: CelulaTabela[][], extra: Partial<BlocoTabela> = {}): BlocoTabela => ({
  chave: {}, tipo: "tabela", linhas: linhas.map(celulas => ({ celulas })), cabecalhos: 1, repetirCabecalho: true,
  larguraToda: true, preenchimento: 1, antes: 0, depois: 0, ...extra,
})
const celula = (t: string, extra: Partial<CelulaTabela> = {}): CelulaTabela => ({ blocos: [texto(t)], colspan: 1, cabecalho: false, ...extra })
const compor = (t: BlocoTabela, m: Partial<ModeloPagina> = {}) => new Paginador(fixo, null).compor({ secoes: [{
  chave: {}, modelo: { ...modelo, ...m }, blocos: [t], comeca: "continua", equilibrar: false, semCabecalhoNaPrimeira: true,
}] })
const filas = (r: ReturnType<typeof compor>) => r.paginas.flatMap(p => p.bandas.flatMap(b => b.colunas.flatMap(c => c.tabela)))
const TONS: TonsDaTabela = { linha: "L", faixa: "F", destaque: "D" }

describe("Tabelas do Word", () => {
  it("usa as larguras escolhidas, em frações da coluna da página", () => {
    const t = tabela([[celula("a", { cabecalho: true, coluna: 0 }), celula("b", { cabecalho: true, coluna: 1 })]], { larguras: [0.25, 0.5] })
    const [fila] = filas(compor(t))
    expect(fila.celulas.map(c => [c.x, c.largura])).toEqual([[0, 10], [10, 20]])
    expect(fila.largura).toBe(30)
  })

  it("alinha o texto da célula no meio e embaixo", () => {
    // A célula "abc" quebra em três linhas na coluna estreita; as outras sobram e descem o texto.
    const t = tabela([[
      celula("a b c", { cabecalho: true, coluna: 0 }), celula("x", { cabecalho: true, coluna: 1, vertical: "meio" }),
      celula("y", { cabecalho: true, coluna: 2, vertical: "base" }),
    ]], { larguras: [0.1, 0.3, 0.3] })
    const [fila] = filas(compor(t))
    const [a, x, y] = fila.celulas
    expect(fila.altura).toBe(32)
    expect(a.linhas[0].y).toBe(1)
    expect(x.linhas[0].y).toBe(11)
    expect(y.linhas[0].y).toBe(21)
  })

  it("só repete o cabeçalho quando a tabela pede", () => {
    const linhas = Array.from({ length: 6 }, (_, i) => [celula(String(i), { cabecalho: i === 0, coluna: 0 })])
    const com = filas(compor(tabela(linhas), { altura: 40 }))
    const sem = filas(compor(tabela(linhas, { repetirCabecalho: false }), { altura: 40 }))
    expect(com.filter(f => f.repetida)).not.toHaveLength(0)
    expect(sem.filter(f => f.repetida)).toHaveLength(0)
  })

  it("dá as bordas e o fundo de cada estilo, com a escolha da célula por cima", () => {
    const t = tabela([
      [celula("h", { cabecalho: true, coluna: 0 })], [celula("1", { coluna: 0 })], [celula("2", { coluna: 0 })],
    ])
    const ver = (estilo: BlocoTabela["estilo"], extra: Partial<CelulaTabela> = {}) => {
      const r = filas(compor({ ...t, estilo, linhas: t.linhas.map((l, i) => i === 1 ? { celulas: [{ ...l.celulas[0], ...extra }] } : l) }))
      return r.map(f => aparenciaDaCelula(f, f.celulas[0], TONS))
    }
    expect(ver("grade")[1]).toEqual({ fundo: null, cima: "L", baixo: "L", esquerda: "L", direita: "L" })
    expect(ver("simples")[1]).toEqual({ fundo: null, cima: "L", baixo: "L", esquerda: null, direita: null })
    expect(ver("sem-bordas")[1]).toEqual({ fundo: null, cima: null, baixo: null, esquerda: null, direita: null })
    expect(ver("listrada").map(a => a.fundo)).toEqual([null, "F", null])
    expect(ver("destaque").map(a => a.fundo)).toEqual(["D", null, null])
    expect(ver("grade", { fundo: "#ffeedd", bordas: { cima: false, baixo: "#123456" } })[1])
      .toEqual({ fundo: "#ffeedd", cima: null, baixo: "#123456", esquerda: "L", direita: "L" })
  })
})
