/**
 * Os livros do cofre (provas/dados/livros.json, fora do git: `npm run dados -w @runas/tome-provas`). Sem o arquivo, o
 * teste é pulado; no CI ele sempre pula, e quem roda é quem tem os livros. Nada do texto aparece na saída.
 */
import { describe, expect, it } from "vitest"
import type { Node } from "prosemirror-model"
import { lerMarkdown } from "./markdown/ler"
import { escreverMarkdown, projetar } from "./markdown/escrever"
import { abrirPar, salvarPar } from "./par"
import { editarPorFora, semIds, somar, sorteio, type Conferencia } from "./apoio-testes"
import { escreverTom, lerTom } from "./tom"

const dados = Object.values(import.meta.glob<{ arquivo: string; md: string }[]>("../../../../provas/dados/livros.json", { eager: true, import: "default" }))[0]

/** Onde dois documentos diferem, só com nomes de nós (sem o texto dos livros). */
function onde(a: Node, b: Node, cam = "doc"): string | null {
  if (a.eq(b)) return null
  if (a.type !== b.type || a.isText || b.isText || a.childCount !== b.childCount || JSON.stringify(a.attrs) !== JSON.stringify(b.attrs)) return cam
  for (let i = 0; i < a.childCount; i++) {
    const d = onde(a.child(i), b.child(i), `${cam}/${a.child(i).type.name}[${i}]`)
    if (d) return d
  }
  return cam
}


describe.skipIf(!dados)("os livros do cofre", () => {
  const livros = dados ?? []

  it("abrir e salvar sem mexer devolve o mesmo .md (menos os blocos com HTML do Codex, que migram)", () => {
    const erros: string[] = []
    let convertidos = 0
    for (const l of livros) {
      const lido = lerMarkdown(l.md)
      const md = escreverMarkdown(lido.doc, lido.fonte)
      if (!lido.fonte.blocos.some(b => b.convertido)) { if (md !== l.md) erros.push(l.arquivo); continue }
      // com HTML do Codex, só os blocos que o tinham mudam
      convertidos++
      if (lido.fonte.blocos.some(b => !b.convertido && b.nos.length === 1 && !md.includes(b.fonte))) erros.push(l.arquivo)
    }
    console.log(`${livros.length} arquivos, ${convertidos} com HTML do Codex`)
    expect(erros).toEqual([])
  })

  it("o Markdown escrito do zero é lido de volta igual", () => {
    const erros: string[] = []
    for (const l of livros) {
      const { doc } = lerMarkdown(l.md)
      const d = onde(projetar(doc), projetar(lerMarkdown(escreverMarkdown(doc)).doc))
      if (d) erros.push(`${l.arquivo}: ${d}`)
    }
    expect(erros).toEqual([])
  })

  it("o par .md + auxiliar guarda tudo, e salvar de novo não muda nada", () => {
    const erros: string[] = []
    for (const l of livros) {
      const aberto = abrirPar(l.md)
      const salvo = salvarPar(aberto.doc, aberto.fonte, aberto.aux)
      const reaberto = abrirPar(salvo.md, salvo.aux)
      if (reaberto.reancorado) erros.push(`${l.arquivo}: reancorou`)
      const d = onde(semIds(aberto.doc), semIds(reaberto.doc))
      if (d) erros.push(`${l.arquivo}: ${d}`)
      if (!lerMarkdown(l.md).fonte.blocos.some(b => b.convertido) && salvo.md !== l.md) erros.push(`${l.arquivo}: .md mudou`)
      const deNovo = salvarPar(reaberto.doc, reaberto.fonte, reaberto.aux)
      if (deNovo.md !== salvo.md || deNovo.aux !== salvo.aux) erros.push(`${l.arquivo}: segundo salvamento mudou`)
    }
    expect(erros).toEqual([])
  })

  it("edições por fora, 20 sorteios: só os mexidos perdem formatação (como a Prova 3)", { timeout: 300_000 }, () => {
    let total: Conferencia | null = null
    for (let semente = 1; semente <= 20; semente++) {
      const rng = sorteio(semente)
      // 100 blocos espalhados pelos arquivos, como na Prova 3
      for (const l of livros) {
        const c = editarPorFora(l.md, rng, Math.max(1, Math.round(100 / livros.length)))
        total = total ? somar(total, c) : c
      }
    }
    console.log("livros, 20 sorteios:", JSON.stringify(total))
    expect({ ...total!, mexidosPerderam: 0, mexidos: 0, blocos: 0 }).toEqual({ blocos: 0, intocadosPerderam: 0, apagadosComFormatacao: 0, textoMudou: 0, mexidos: 0, mexidosPerderam: 0 })
    expect(total!.mexidosPerderam / total!.mexidos).toBeLessThan(0.1)
  })

  it("os livros vão para um .tom e voltam ao cofre sem mudar nenhum byte", () => {
    const capitulos = livros.map((l, i) => {
      const aberto = abrirPar(l.md)
      const salvo = salvarPar(aberto.doc, aberto.fonte, aberto.aux)
      return { id: `c${i}`, nome: l.arquivo.replace(/\.md$/, ""), md: salvo.md, aux: salvo.aux }
    })
    const tom = { livro: {}, capitulos, imagens: new Map(), fontes: new Map(), outros: new Map() }
    const bytes = escreverTom(tom)
    const lido = lerTom(bytes)
    expect(lido.capitulos.every((c, i) => c.md === capitulos[i].md && c.aux === capitulos[i].aux && c.nome === capitulos[i].nome)).toBe(true)
    expect(escreverTom(lido)).toEqual(bytes)
    for (const c of lido.capitulos) expect(abrirPar(c.md, c.aux).reancorado).toBe(false)
  })
})
