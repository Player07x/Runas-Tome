import { describe, expect, it } from "vitest"
import { esquema } from "../nucleo/esquema"
import { palavraEm } from "./vista"

const paragrafo = (texto: string) => esquema.nodes.paragrafo.create(null, esquema.text(texto))

describe("clique duplo", () => {
  it("seleciona a palavra em volta do ponto, também no fim exato dela", () => {
    const p = paragrafo("Pontos de Vida medem o dano.")
    expect(palavraEm(p, 2)).toEqual([0, 6])
    expect(palavraEm(p, 6)).toEqual([0, 6])
    expect(palavraEm(p, 10)).toEqual([10, 14])
    expect(palavraEm(p, 27)).toEqual([23, 27])
  })
})
