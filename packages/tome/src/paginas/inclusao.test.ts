import { describe, expect, it } from "vitest"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { ConversorDocumento, inclusaoSozinha } from "./documento"
import type { BlocoTabela, BlocoTexto } from "./modelo"

const medidor = { largura: (texto: string) => texto.length, metricas: () => ({ ascendente: 7, descendente: 3 }) }
const capitulo = `# Capítulo de teste

Antes da inclusão.

![[Regras da forja#Preço]]

Depois com ![[Outra nota]] no meio.
`
const textos = (blocos: readonly { tipo: string }[]) => blocos.filter((b): b is BlocoTexto => b.tipo === "texto").map(b => b.texto)

describe("Inclusão de nota", () => {
  it("reconhece só o parágrafo que é a inclusão sozinha", () => {
    const doc = lerMarkdown(capitulo).doc
    expect(inclusaoSozinha(doc.child(2))).toBe("Regras da forja#Preço")
    expect(inclusaoSozinha(doc.child(3))).toBeNull()
    expect(inclusaoSozinha(doc.child(1))).toBeNull()
  })

  it("põe o texto da nota no lugar, como texto gerado ligado ao parágrafo", () => {
    const doc = lerMarkdown(capitulo).doc
    const pedidos: string[] = []
    const c = new ConversorDocumento(medidor, { inclusao: alvo => {
      pedidos.push(alvo)
      return alvo.startsWith("Regras") ? "## Preço\n\nUma semana por peça.\n\n| d6 | Espera |\n| -- | ------ |\n| 1 | Mais uma |" : null
    } })
    const { blocos } = c.secao(doc)
    expect(textos(blocos)).toEqual(["Capítulo de teste", "Antes da inclusão.", "Preço", "Uma semana por peça.", "Depois com ￼ no meio."])
    const incluidos = blocos.filter(b => b.incluidoDe)
    expect(incluidos.map(b => b.tipo)).toEqual(["texto", "texto", "tabela"])
    expect(incluidos.every(b => b.incluidoDe === doc.child(2))).toBe(true)
    expect(incluidos.filter((b): b is BlocoTexto => b.tipo === "texto").every(b => b.gerado && !b.titulo)).toBe(true)
    const tabela = incluidos[2] as BlocoTabela
    expect(tabela.linhas.flatMap(l => l.celulas.flatMap(x => x.blocos)).every(b => b.gerado)).toBe(true)
    // O clique em qualquer bloco da inclusão, e em qualquer célula da tabela dela, leva ao parágrafo da inclusão.
    expect(c.donoDaInclusao(incluidos[1].chave)).toBe(doc.child(2))
    expect(c.donoDaInclusao(tabela.linhas[1].celulas[0].blocos[0].chave)).toBe(doc.child(2))
    // A inclusão no meio do texto continua um rótulo na linha.
    expect(pedidos).toEqual(["Regras da forja#Preço"])
  })

  it("avisa quando a nota não existe e quando não há cofre", () => {
    const doc = lerMarkdown("![[Sumida]]\n").doc
    expect(textos(new ConversorDocumento(medidor, { inclusao: () => null }).secao(doc).blocos)).toEqual(["Nota incluída não encontrada: Sumida"])
    expect(textos(new ConversorDocumento(medidor).secao(doc).blocos)).toEqual(["Incluído do cofre: Sumida"])
  })

  it("reaproveita os blocos enquanto o texto da nota não muda e se refaz quando ele muda", () => {
    const doc = lerMarkdown("Antes.\n\n![[Nota]]\n").doc
    let texto = "Primeira versão."
    const c = new ConversorDocumento(medidor, { inclusao: () => texto })
    const antes = c.secao(doc).blocos
    expect(c.secao(doc).blocos[1]).toBe(antes[1])
    texto = "Segunda versão."
    c.atualizarInclusoes()
    const depois = c.secao(doc).blocos
    expect(textos(depois)).toEqual(["Antes.", "Segunda versão."])
    expect(depois[0]).toBe(antes[0])
  })

  it("para numa nota que inclui a si mesma", () => {
    const doc = lerMarkdown("![[Eco]]\n").doc
    const c = new ConversorDocumento(medidor, { inclusao: () => "Eco antes.\n\n![[Eco]]" })
    const blocos = c.secao(doc).blocos
    expect(textos(blocos).filter(t => t === "Eco antes.")).toHaveLength(3)
    expect(blocos.length).toBeLessThan(10)
  })
})
