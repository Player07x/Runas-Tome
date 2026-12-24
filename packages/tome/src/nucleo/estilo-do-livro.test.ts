import { describe, expect, it } from "vitest"
import { lerMarkdown } from "./markdown/ler"
import { abrirPar, salvarPar } from "./par"
import { comTemaDoLivro, lerEstilos, semTemaDoLivro, type TemaDocumento } from "./estilos"

const livro: TemaDocumento = { corpo: "Geist", titulos: "Cinzel", papel: "#f6efdf", colunas: { n: 2 }, pagina: { tamanho: "A5" } }

describe("Estilo do livro", () => {
  it("o capítulo sem tema próprio usa o tema do livro", () => {
    expect(lerEstilos(comTemaDoLivro(null, livro)).tema).toEqual(livro)
  })

  it("o que o capítulo escolheu vale por cima do livro", () => {
    const capitulo = { tema: { corpo: "Georgia", colunas: { n: 1 } } }
    const tema = lerEstilos(comTemaDoLivro(capitulo, livro)).tema
    expect(tema.corpo).toBe("Georgia")
    expect(tema.colunas).toEqual({ n: 1 })
    expect(tema.titulos).toBe("Cinzel")
  })

  it("ao gravar, o capítulo guarda só o que muda por cima do livro", () => {
    const junto = comTemaDoLivro({ tema: { corpo: "Georgia" } }, livro)
    expect(lerEstilos(semTemaDoLivro(junto, livro)).tema).toEqual({ corpo: "Georgia" })
    expect(semTemaDoLivro(comTemaDoLivro(null, livro), livro)).toBeNull()
  })

  it("o par salvo de um capítulo que segue o livro não leva o tema do livro no auxiliar", () => {
    const md = "# Título\n\nUm parágrafo de teste.\n"
    const par = abrirPar(md)
    const doc = par.doc.type.create({ ...par.doc.attrs, tomeEstilos: semTemaDoLivro(comTemaDoLivro(null, livro), livro) }, par.doc.content)
    const salvo = salvarPar(doc, par.fonte, par.aux)
    expect(salvo.md).toBe(md)
    expect(JSON.parse(salvo.aux).tomeEstilos).toBeUndefined()
    expect(lerMarkdown(salvo.md).doc.childCount).toBe(2)
  })

  it("a página do capítulo se junta à do livro, e grava só o que muda", () => {
    const livroComMargens: TemaDocumento = { pagina: { tamanho: "A5", margens: { cima: 13, baixo: 13, interna: 13, externa: 13 } } }
    const junto = lerEstilos(comTemaDoLivro({ tema: { pagina: { espelhada: true } } }, livroComMargens))
    expect(junto.tema.pagina).toEqual({ tamanho: "A5", margens: { cima: 13, baixo: 13, interna: 13, externa: 13 }, espelhada: true })
    expect(lerEstilos(semTemaDoLivro(junto, livroComMargens)).tema).toEqual({ pagina: { espelhada: true } })
  })

  it("sem estilo do livro, nada muda", () => {
    const proprio = { tema: { corpo: "Georgia" } }
    expect(comTemaDoLivro(proprio, undefined)).toBe(proprio)
    expect(semTemaDoLivro(proprio, {})).toBe(proprio)
  })
})
