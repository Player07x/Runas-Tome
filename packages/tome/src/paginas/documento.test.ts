import { expect, it } from "vitest"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { ConversorDocumento } from "./documento"
import type { BlocoTexto } from "./modelo"

const medidor = { largura: (texto: string) => texto.length, metricas: () => ({ ascendente: 7, descendente: 3 }) }
const fonte = `# Relato de teste

Uma frase com chamada[^1] e comentário %%reservado%%.

- Primeiro item
- Segundo item

| Cabeçalho | Outro |
| :-------- | ----: |
| Célula    |    42 |

---

[^1]: Explicação curta.
`

it("converte os nós do núcleo e mantém a identidade dos blocos intactos", () => {
  const doc = lerMarkdown(fonte).doc
  const c = new ConversorDocumento(medidor)
  const antes = c.secao(doc)
  expect(antes.blocos.map(b => b.tipo)).toEqual(["texto", "texto", "texto", "texto", "tabela", "regua"])
  const paragrafo = antes.blocos[1] as BlocoTexto
  expect(paragrafo.texto).toBe("Uma frase com chamada￼ e comentário .")
  expect([...paragrafo.notas!.values()][0].blocos[0].texto).toBe("Explicação curta.")
  expect(paragrafo.posicoes!.at(-1)).toBe(doc.child(1).content.size)
  const titulo = doc.child(0)
  const novo = doc.copy(doc.content.replaceChild(0, titulo.type.create(titulo.attrs, doc.type.schema.text("Outro título"))))
  const depois = c.secao(novo)
  expect(depois.chave).toBe(antes.chave)
  expect(depois.blocos[0]).not.toBe(antes.blocos[0])
  for (let i = 1; i < antes.blocos.length; i++) expect(depois.blocos[i]).toBe(antes.blocos[i])
})

it("reassocia uma nota modificada mesmo quando o nó da chamada não mudou", () => {
  const doc = lerMarkdown(fonte).doc
  const c = new ConversorDocumento(medidor)
  const antes = c.blocos(doc)
  const nota = doc.lastChild!
  const p = nota.firstChild!
  const atualizada = nota.copy(nota.content.replaceChild(0, p.type.create(p.attrs, doc.type.schema.text("Explicação revista."))))
  const depois = c.blocos(doc.copy(doc.content.replaceChild(doc.childCount - 1, atualizada)))
  expect(depois[0]).toBe(antes[0])
  expect(depois[1]).not.toBe(antes[1])
  expect([...((depois[1] as BlocoTexto).notas?.values() ?? [])][0].blocos[0].texto).toBe("Explicação revista.")
})

it("reaproveita grupos intactos e atualiza uma nota definida em outro grupo", () => {
  const doc = lerMarkdown(fonte).doc
  const nota = doc.lastChild!
  const corpo = doc.copy(doc.content.cut(0, doc.content.size - nota.nodeSize))
  const notas = doc.type.create(null, nota)
  const c = new ConversorDocumento(medidor)
  const antes = c.secaoDeGrupos([corpo, notas]).blocos
  expect(antes).toEqual(c.secao(doc).blocos)
  expect(c.secaoDeGrupos([corpo, notas]).blocos[1]).toBe(antes[1])

  const notasRevistas = lerMarkdown("[^1]: Nota revisada em outro grupo.").doc
  const depois = c.secaoDeGrupos([corpo, notasRevistas]).blocos
  expect(depois[0]).toBe(antes[0])
  expect(depois[1]).not.toBe(antes[1])
  expect([...((depois[1] as BlocoTexto).notas?.values() ?? [])][0].blocos[0].texto).toBe("Nota revisada em outro grupo.")
})
