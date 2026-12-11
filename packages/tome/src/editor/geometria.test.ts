import { expect, it } from "vitest"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { ConversorDocumento, modeloManual } from "../paginas/documento"
import type { ModeloPagina } from "../paginas/modelo"
import { Paginador } from "../paginas/paginar"
import { decorar, geometria } from "./geometria"

const medidor = { largura: (texto: string) => texto.length * 6, metricas: () => ({ ascendente: 7, descendente: 3 }) }
const comCabecalho: ModeloPagina = {
  ...modeloManual,
  cabecalho: { par: { esquerda: "{livro}" }, impar: { direita: "{capitulo}" } },
  rodape: { par: { centro: "{pagina}" }, impar: { centro: "{pagina}" } },
}

it("reaproveita as folhas com cabeçalho e rodapé que não mudaram", () => {
  const md = Array.from({ length: 400 }, (_, i) => `Parágrafo ${i} da prova de folhas com cabeçalho e rodapé.`).join("\n\n")
  const doc = lerMarkdown(md).doc
  const conversor = new ConversorDocumento(medidor), paginador = new Paginador(medidor)
  const livro = (d: typeof doc) => ({ secoes: [conversor.secao(d, { modelo: comCabecalho })] })
  const antes = paginador.compor(livro(doc))
  const geoAntes = geometria(antes)
  expect(antes.paginas.length).toBeGreaterThan(3)
  expect(antes.paginas.every(p => p.rodape.length > 0)).toBe(true)

  // Uma palavra a mais no último parágrafo só muda a última página.
  const ultimo = doc.lastChild!
  const editado = doc.replace(doc.content.size - ultimo.nodeSize, doc.content.size,
    lerMarkdown(`${ultimo.textContent} Mais.`).doc.slice(0))
  const depois = paginador.recompor(livro(editado), antes)
  const geoDepois = geometria(depois, geoAntes)
  const reaproveitadas = geoDepois.folhas.filter((f, i) => f === geoAntes.folhas[i]).length
  expect(reaproveitadas).toBe(depois.paginas.length - 1)
})

it("move o parágrafo de coluna sem trocar as decorações de texto", () => {
  const { doc } = lerMarkdown("Palavra para conferir a posição do parágrafo.")
  const no = doc.firstChild!
  const conversor = new ConversorDocumento(medidor)
  const paginador = new Paginador(medidor, null)
  const modelo = { ...modeloManual, margens: { ...modeloManual.margens, interna: 40, externa: 40 } }
  const livro = (interna: number) => ({
    secoes: [conversor.secao(doc, { modelo: { ...modelo, margens: { ...modelo.margens, interna, externa: 80 - interna } } })],
  })
  const antes = geometria(paginador.compor(livro(40)))
  const depois = geometria(paginador.compor(livro(60)), antes)
  const caixaAntes = antes.caixas.get(no)!, caixaDepois = depois.caixas.get(no)!
  expect(caixaDepois.esquerda - caixaAntes.esquerda).toBe(20)
  expect(depois.mudaram.has(no)).toBe(true)
  expect(depois.redesenhar.has(no)).toBe(false)
  expect(decorar(caixaDepois, no, 0).map(d => d.spec.chave)).toEqual(decorar(caixaAntes, no, 0).map(d => d.spec.chave))
})
