import { describe, expect, it } from "vitest"
import { EditorState, TextSelection, type Command } from "prosemirror-state"
import { abrirPar, salvarPar } from "../nucleo/par"
import { escreverTom, lerTom } from "../nucleo/tom"
import { DocumentoDaVista } from "./documento"
import { alternarMarca, estadoFormatacao, formatarParagrafo } from "./formatacao"

function aplicar(estado: EditorState, comando: Command) {
  let atualizado = estado
  expect(comando(estado, tr => { atualizado = estado.apply(tr) })).toBe(true)
  return atualizado
}

describe("ferramentas de formatação", () => {
  it("não liga a capitular num item de lista", () => {
    const documento = new DocumentoDaVista()
    let estado = EditorState.create({ doc: documento.abrir(abrirPar("- Um item da lista.\n").doc) })
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, 5)))
    expect(estado.doc.resolve(5).parent.textContent).toBe("Um item da lista.")
    expect(formatarParagrafo("capitular", true)(estado)).toBe(false)
    expect(estadoFormatacao(estado).paragrafo.capitular).toBeUndefined()
  })

  it("mantém o sublinhado e as propriedades do parágrafo no auxiliar e no .tom", () => {
    const md = "Uma frase inteira.\r\n\r\nOutro bloco.\r\n"
    const original = abrirPar(md)
    const documento = new DocumentoDaVista()
    let estado = EditorState.create({ doc: documento.abrir(original.doc) })
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, 2, 5)))
    estado = aplicar(estado, alternarMarca("sublinhado"))
    estado = aplicar(estado, formatarParagrafo("alinhamento", "centro"))
    estado = aplicar(estado, formatarParagrafo("capitular", true))
    estado = aplicar(estado, formatarParagrafo("recuo", 5))
    estado = aplicar(estado, formatarParagrafo("entrelinha", 1.5))
    estado = aplicar(estado, formatarParagrafo("espacoAntes", 6))
    estado = aplicar(estado, formatarParagrafo("espacoDepois", 0))
    const salvo = salvarPar(documento.projetar(estado.doc).doc, original.fonte, original.aux)
    expect(salvo.md).toBe(md)
    const arquivo = lerTom(escreverTom({
      livro: {}, capitulos: [{ id: "a", nome: "a", md: salvo.md, aux: salvo.aux }],
      imagens: new Map(), fontes: new Map(), outros: new Map(),
    }))
    const capitulo = arquivo.capitulos[0]
    const reaberto = abrirPar(capitulo.md, capitulo.aux).doc
    expect(reaberto.firstChild?.attrs).toMatchObject({
      alinhamento: "centro", capitular: true, recuo: 5, entrelinha: 1.5, espacoAntes: 6, espacoDepois: 0,
    })
    expect(reaberto.firstChild?.firstChild?.marks.map(m => m.type.name)).toEqual(["sublinhado"])
    expect(reaberto.lastChild?.attrs.recuo).toBeNull()
  })

  it("aplica alinhamento à seleção entre dois grupos e ignora o bloco seguinte no limite", () => {
    const d = new DocumentoDaVista()
    const texto = Array.from({ length: 35 }, (_v, i) => "Bloco " + i + ".").join("\n\n")
    let estado = EditorState.create({ doc: d.abrir(abrirPar(texto).doc) })
    const pontos: number[] = []
    estado.doc.descendants((no, p) => { if (no.isTextblock) pontos.push(p + 1) })
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, pontos[31], pontos[33])))
    estado = aplicar(estado, formatarParagrafo("alinhamento", "direita"))
    expect(d.projetar(estado.doc).doc.child(31).attrs.alinhamento).toBe("direita")
    expect(d.projetar(estado.doc).doc.child(32).attrs.alinhamento).toBe("direita")
    expect(d.projetar(estado.doc).doc.child(33).attrs.alinhamento).toBeNull()
  })

  it("mostra marca mista e muda o formato de digitação no cursor", () => {
    const d = new DocumentoDaVista()
    let estado = EditorState.create({ doc: d.abrir(abrirPar("**Sim** e talvez.").doc) })
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, 2, 8)))
    expect(estadoFormatacao(estado).marcas[0]).toBe("mixed")
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, 7)))
    estado = aplicar(estado, alternarMarca("italico"))
    expect(estadoFormatacao(estado).marcas[1]).toBe(true)
    estado = estado.apply(estado.tr.insertText("x"))
    expect(estado.doc.resolve(7).nodeAfter?.marks.map(m => m.type.name)).toEqual(["italico"])
  })
})
