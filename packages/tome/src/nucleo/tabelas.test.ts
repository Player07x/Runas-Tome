import { describe, expect, it } from "vitest"
import { Fragment, type Node } from "prosemirror-model"
import { abrirPar, salvarPar } from "./par"
import { grade, mesclarTabelas } from "./tabelas"

/** Põe `colspan` e `rowspan` na célula (linha, coluna) de uma tabela ainda com uma célula por posição. */
function comMesclagem(doc: Node, mesclas: [number, number, number, number][]): Node {
  const tabela = doc.firstChild!
  const linhas: Node[] = []
  tabela.forEach((linha, _o, r) => {
    const celulas: Node[] = []
    linha.forEach((celula, _p, c) => {
      const m = mesclas.find(([mr, mc]) => mr === r && mc === c)
      celulas.push(m ? celula.type.create({ ...celula.attrs, colspan: m[2], rowspan: m[3] }, celula.content) : celula)
    })
    linhas.push(linha.copy(Fragment.fromArray(celulas)))
  })
  return mesclarTabelas(doc.copy(Fragment.from(tabela.copy(Fragment.fromArray(linhas)))))
}

const textos = (tabela: Node) => {
  const out: string[][] = []
  tabela.forEach(l => { const fila: string[] = []; l.forEach(c => fila.push(c.textContent)); out.push(fila) })
  return out
}

describe("células mescladas", () => {
  const md = "| Nome | Peso | Preço |\n| --- | --- | --- |\n| Corda |  | 10 |\n|  |  | 25 |\n"

  it("guarda a mesclagem no auxiliar e escreve as posições cobertas vazias no .md", () => {
    const par = abrirPar(md)
    const doc = comMesclagem(par.doc, [[1, 0, 2, 2]])
    expect(textos(doc.firstChild!)).toEqual([["Nome", "Peso", "Preço"], ["Corda", "10"], ["25"]])
    const g = grade(doc.firstChild!)
    expect(g.colunas).toBe(3)
    expect([...g.cobertas].sort()).toEqual(["1:1", "2:0", "2:1"])
    expect(g.linhas[2].map(c => c.coluna)).toEqual([2])

    const salvo = salvarPar(doc, par.fonte, par.aux)
    expect(salvo.md).toBe("| Nome | Peso | Preço |\n| --- | --- | --- |\n| Corda |  | 10 |\n|  |  | 25 |\n")
    const reaberto = abrirPar(salvo.md, salvo.aux).doc.firstChild!
    expect(textos(reaberto)).toEqual([["Nome", "Peso", "Preço"], ["Corda", "10"], ["25"]])
    expect(reaberto.child(1).firstChild!.attrs).toMatchObject({ colspan: 2, rowspan: 2 })
    // Salvar de novo sem mexer não muda nada.
    const outra = salvarPar(abrirPar(salvo.md, salvo.aux).doc, abrirPar(salvo.md, salvo.aux).fonte, abrirPar(salvo.md, salvo.aux).aux)
    expect(outra.md).toBe(salvo.md)
    expect(outra.aux).toBe(salvo.aux)
  })

  it("reescreve a tabela editada com as posições cobertas no lugar certo", () => {
    const par = abrirPar(md)
    const doc = comMesclagem(par.doc, [[1, 0, 2, 2]])
    const tabela = doc.firstChild!, celula = tabela.child(2).child(0)
    const nova = celula.type.create(celula.attrs, celula.content.firstChild!.type.create(null, doc.type.schema.text("30")))
    const editado = doc.copy(Fragment.from(tabela.copy(tabela.content.replaceChild(2, tabela.child(2).copy(Fragment.from(nova))))))
    const salvo = salvarPar(editado, par.fonte, par.aux)
    expect(salvo.md).toBe("| Nome | Peso | Preço |\n| --- | --- | --- |\n| Corda |  | 10 |\n|  |  | 30 |\n")
    expect(textos(abrirPar(salvo.md, salvo.aux).doc.firstChild!)).toEqual([["Nome", "Peso", "Preço"], ["Corda", "10"], ["30"]])
  })

  it("devolve a célula a 1×1 se o .md ganhou texto numa posição coberta, sem perder o texto", () => {
    const par = abrirPar(md)
    const salvo = salvarPar(comMesclagem(par.doc, [[1, 0, 2, 1]]), par.fonte, par.aux)
    const editado = salvo.md.replace("| Corda |  |", "| Corda | 3 |")
    const tabela = abrirPar(editado, salvo.aux).doc.firstChild!
    expect(textos(tabela)[1]).toEqual(["Corda", "3", "10"])
    expect(tabela.child(1).firstChild!.attrs.colspan).toBe(1)
  })

  it("não confunde uma célula vazia de verdade com o enchimento da mesclada", () => {
    const vazias = "| A | B | C |\n| --- | --- | --- |\n|  | x |  |\n| y |  |  |\n"
    const par = abrirPar(vazias)
    // A célula vazia (2, 2) mescla para baixo? Não há linha abaixo: o rowspan fica no teto da tabela.
    const doc = comMesclagem(par.doc, [[1, 2, 1, 2]])
    expect(textos(doc.firstChild!)).toEqual([["A", "B", "C"], ["", "x", ""], ["y", ""]])
    const salvo = salvarPar(doc, par.fonte, par.aux)
    const tabela = abrirPar(salvo.md, salvo.aux).doc.firstChild!
    expect(textos(tabela)).toEqual([["A", "B", "C"], ["", "x", ""], ["y", ""]])
    expect(tabela.child(1).child(2).attrs.rowspan).toBe(2)
    expect(tabela.child(1).child(0).attrs.rowspan).toBe(1)
  })
})
