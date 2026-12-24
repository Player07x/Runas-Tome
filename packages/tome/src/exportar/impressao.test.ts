import { describe, expect, it } from "vitest"
import { cssDasPaginas, marcasDeCorte, nomeDaPagina, vestimenta } from "./impressao"

const mm = (n: number) => n * 96 / 25.4

describe("PDF: perfis", () => {
  it("na tela, a folha sai do tamanho final, sem sangria nem marcas (mesmo se pedidas)", () => {
    expect(vestimenta({ perfil: "tela", sangria: 5, marcas: true })).toEqual({ perfil: "tela", sangria: 0, marcas: false, borda: 0 })
  })

  it("na gráfica, 3 mm de sangria e marcas por padrão; a borda guarda a sangria e as marcas", () => {
    const v = vestimenta({ perfil: "grafica" })
    expect(v.sangria).toBeCloseTo(mm(3))
    expect(v.marcas).toBe(true)
    expect(v.borda).toBeCloseTo(mm(3 + 5 + 1))
  })

  it("limita a sangria a 0–10 mm; sem marcas, a borda é só a sangria", () => {
    expect(vestimenta({ perfil: "grafica", sangria: 40, marcas: false }).borda).toBeCloseTo(mm(10))
    expect(vestimenta({ perfil: "grafica", sangria: -2, marcas: false }).borda).toBe(0)
    expect(vestimenta({ perfil: "grafica", sangria: Number.NaN }).sangria).toBeCloseTo(mm(3))
  })
})

describe("PDF: marcas de corte", () => {
  it("oito marcas no prolongamento das bordas do corte, fora da sangria", () => {
    const v = vestimenta({ perfil: "grafica", sangria: 5 })
    const largura = mm(148), altura = mm(210)
    const marcas = marcasDeCorte(v, largura, altura)
    expect(marcas).toHaveLength(8)
    const corte = { esquerda: v.borda, topo: v.borda, direita: v.borda + largura, base: v.borda + altura }
    for (const m of marcas) {
      // Cada marca está numa linha do corte (x ou y de uma borda) e não entra no papel nem na sangria.
      if (m.horizontal) {
        expect([corte.topo, corte.base]).toContainEqual(m.y)
        const dentro = Math.max(0, Math.min(m.x + m.comprimento, corte.direita + v.sangria) - Math.max(m.x, corte.esquerda - v.sangria))
        expect(dentro).toBe(0)
      } else {
        expect([corte.esquerda, corte.direita]).toContainEqual(m.x)
        const dentro = Math.max(0, Math.min(m.y + m.comprimento, corte.base + v.sangria) - Math.max(m.y, corte.topo - v.sangria))
        expect(dentro).toBe(0)
      }
      // E cabe na folha impressa.
      expect(m.x).toBeGreaterThanOrEqual(0)
      expect(m.y).toBeGreaterThanOrEqual(0)
      expect(m.x + (m.horizontal ? m.comprimento : 0)).toBeLessThanOrEqual(largura + 2 * v.borda + 1e-9)
      expect(m.y + (m.horizontal ? 0 : m.comprimento)).toBeLessThanOrEqual(altura + 2 * v.borda + 1e-9)
    }
    expect(marcasDeCorte(vestimenta({ perfil: "grafica", marcas: false }), largura, altura)).toEqual([])
  })
})

describe("PDF: páginas do tamanho de cada folha", () => {
  it("uma regra @page por tamanho, com a primeira valendo sem páginas nomeadas", () => {
    const a5 = { largura: 559.37, altura: 793.7 }, paisagem = { largura: 793.7, altura: 559.37 }
    const css = cssDasPaginas([a5, paisagem, a5])
    expect(nomeDaPagina(a5)).toBe("tome-559-37x793-7")
    expect(css.match(/@page tome-/g)).toHaveLength(2)
    expect(css.split("\n")[0]).toBe("@page { size: 559.37px 793.7px; margin: 0; }")
    expect(css).toContain(`[data-tome-pagina-impressa="tome-793-7x559-37"] { page: tome-793-7x559-37; }`)
    expect(cssDasPaginas([{ largura: 0, altura: 10 }])).toBe("")
  })
})
