import { describe, expect, it } from "vitest"
import { contarPalavras } from "./contar"

describe("contagem de palavras", () => {
  it("conta como o Word: palavras com acento, números e hífen", () => {
    expect(contarPalavras("A Forja de Brokk, no fundo da montanha.")).toBe(8)
    expect(contarPalavras("guarda-chuva custa 3,50 — já")).toBe(4)
    expect(contarPalavras("  ")).toBe(0)
  })
})
