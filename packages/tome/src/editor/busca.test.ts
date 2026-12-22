import { describe, expect, it } from "vitest"
import { EditorState } from "prosemirror-state"
import { history, undo } from "prosemirror-history"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { localizar, palavraEmVolta, substituirOcorrencias } from "./busca"
import { DocumentoDaVista } from "./documento"

function abrir(md: string) {
  return EditorState.create({ doc: new DocumentoDaVista().abrir(lerMarkdown(md).doc), plugins: [history()] })
}

describe("localizar e substituir", () => {
  it("procura em todos os grupos, com maiúsculas e palavra inteira em português", () => {
    const md = ["Ação AÇÃO ação contrAção açãozinha _ação 2ação ação2.", ...Array.from({ length: 34 }, () => "Linha de passagem."), "ação"].join("\n\n")
    const { doc } = abrir(md)
    const achados = localizar(doc, "ação", { palavraInteira: true })
    expect(achados.map(p => p.texto)).toEqual(["Ação", "AÇÃO", "ação", "ação"])
    const ate = achados.at(-1)!.ate
    expect(doc.resolve(ate).index(0)).toBe(1)
    expect(localizar(doc, "ação", { maiusculas: true, palavraInteira: true }).map(p => p.texto)).toEqual(["ação", "ação"])
  })
  it("encontra texto atravessando marcas e interpreta símbolos literalmente", () => {
    const { doc } = abrir("Era [.*] a palavra **viva** hoje.")
    const [p] = localizar(doc, "palavra viva")
    expect(doc.textBetween(p.de, p.ate)).toBe("palavra viva")
    expect(localizar(doc, "[.*]").map(m => m.texto)).toEqual(["[.*]"])
    expect(localizar(doc, "era", { maiusculas: true })).toEqual([])
  })
  it("só atravessa texto contínuo do mesmo bloco", () => {
    const { doc } = abrir("frente[^1]verso\n\nfrente\n\nverso\n\n[^1]: Uma nota.")
    expect(localizar(doc, "frenteverso")).toEqual([])
    expect(localizar(doc, "nota").map(m => m.texto)).toEqual(["nota"])
  })
  it("substitui em vários grupos preservando as marcas e desfaz em um passo", () => {
    let estado = abrir(["**pedra**", ...Array.from({ length: 34 }, () => "Linha de passagem."), "pedra"].join("\n\n"))
    estado = estado.apply(estado.tr.insertText("Antes ", 2))
    const anterior = estado.doc
    const lugares = localizar(estado.doc, "pedra")
    estado = estado.apply(substituirOcorrencias(estado, lugares, "metal"))
    const achados = localizar(estado.doc, "metal")
    expect(achados).toHaveLength(2)
    expect(estado.doc.resolve(achados[0].de).nodeAfter?.marks.map(m => m.type.name)).toEqual(["negrito"])
    expect(undo(estado, tr => { estado = estado.apply(tr) })).toBe(true)
    expect(estado.doc.eq(anterior)).toBe(true)
  })
  it("aceita substituir por vazio sem juntar parágrafos", () => {
    const estado = abrir("Rosa e lírio.\n\nRosa solta.")
    const tr = substituirOcorrencias(estado, localizar(estado.doc, "rosa"), "")
    expect(tr.doc.firstChild?.childCount).toBe(2)
    expect(tr.doc.textContent).toBe(" e lírio. solta.")
  })
})

describe("palavra do corretor em volta do cursor", () => {
  it("acha a palavra inteira quando o corretor marca ela toda", () => {
    expect(palavraEmVolta("um dragao azul", 5, "dragao")).toEqual({ de: 3, ate: 9 })
  })
  it("com hífen ou apóstrofo, troca só o pedaço que o corretor marcou", () => {
    expect(palavraEmVolta("seja bem-vindu aqui", 11, "vindu")).toEqual({ de: 9, ate: 14 })
    expect(palavraEmVolta("seja bem-vindu aqui", 14, "vindu")).toEqual({ de: 9, ate: 14 })
    expect(palavraEmVolta("copo d’aguaa", 9, "aguaa")).toEqual({ de: 7, ate: 12 })
  })
  it("a palavra com hífen inteira também vale", () => {
    expect(palavraEmVolta("seja bem-vindu aqui", 6, "bem-vindu")).toEqual({ de: 5, ate: 14 })
  })
  it("não troca um pedaço de outra palavra nem longe do cursor", () => {
    expect(palavraEmVolta("vinduzinho", 2, "vindu")).toBeNull()
    expect(palavraEmVolta("vindu e mais vindu", 10, "vindu")).toBeNull()
    expect(palavraEmVolta("vindu e mais vindu", 15, "vindu")).toEqual({ de: 13, ate: 18 })
    expect(palavraEmVolta("abc", 1, "")).toBeNull()
  })
})
