import { describe, expect, it } from "vitest"
import { EditorState, TextSelection, type Command } from "prosemirror-state"
import { abrirPar, salvarPar } from "../nucleo/par"
import { lerEstilos } from "../nucleo/estilos"
import { ConversorDocumento, COLUNAS_PADRAO } from "../paginas/documento"
import { Paginador } from "../paginas/paginar"
import { aplicarColunas, estadoColunas } from "./colunas"
import { DocumentoDaVista } from "./documento"
import { modeloEditavel } from "./vista"

const medidor = { largura: (texto: string) => texto.length * 5, metricas: () => ({ ascendente: 7, descendente: 3 }) }
const texto = Array.from({ length: 40 }, (_v, i) => "Parágrafo " + i + " do teste das colunas.").join("\n\n") + "\n"

function abrir(md = texto) {
  const original = abrirPar(md), documento = new DocumentoDaVista()
  return { original, documento, estado: EditorState.create({ doc: documento.abrir(original.doc) }) }
}
function aplicar(estado: EditorState, comando: Command) {
  let atualizado = estado
  expect(comando(estado, tr => { atualizado = estado.apply(tr) })).toBe(true)
  return atualizado
}
/** O começo do texto do parágrafo `n` (contando todos, dentro dos grupos). */
function noParagrafo(estado: EditorState, n: number) {
  const pontos: number[] = []
  estado.doc.descendants((no, p) => { if (no.isTextblock) pontos.push(p + 1) })
  return pontos[n]
}
function secoes(documento: DocumentoDaVista, estado: EditorState) {
  const indice = documento.projetar(estado.doc)
  return new ConversorDocumento(medidor).secoesDeGrupos(indice.grupos.map(g => g.conteudo), { modelo: modeloEditavel(10_000) }, estado.doc.attrs.tomeEstilos)
}

describe("colunas por seção", () => {
  it("sem nada escolhido, o documento fica com as colunas padrão numa seção só", () => {
    const { documento, estado } = abrir()
    expect(estadoColunas(estado).colunas).toEqual(COLUNAS_PADRAO)
    expect(secoes(documento, estado).map(s => s.modelo.colunas)).toEqual([2])
    expect(secoes(documento, estado).map(s => s.equilibrar)).toEqual([false])
  })

  it("muda as colunas do documento inteiro pelo tema e desfaz as seções", () => {
    let { documento, estado } = abrir()
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, noParagrafo(estado, 10))))
    estado = aplicar(estado, aplicarColunas({ n: 3 }, "daqui"))
    estado = aplicar(estado, aplicarColunas({ n: 1 }, "documento"))
    expect(lerEstilos(estado.doc.attrs.tomeEstilos).tema.colunas).toEqual({ n: 1 })
    expect(secoes(documento, estado).map(s => s.modelo.colunas)).toEqual([1])
  })

  it("aplica à seleção com uma seção antes e outra depois, na mesma página", () => {
    let { documento, estado } = abrir()
    estado = aplicar(estado, aplicarColunas({ n: 1 }, "documento"))
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, noParagrafo(estado, 3), noParagrafo(estado, 6) + 2)))
    estado = aplicar(estado, aplicarColunas({ n: 2, vao: 8, fio: false }, "selecao"))
    expect(estadoColunas(estado).colunas).toEqual({ n: 2, vao: 8, fio: false })
    const s = secoes(documento, estado)
    expect(s.map(x => [x.modelo.colunas, x.blocos.length])).toEqual([[1, 3], [2, 4], [1, 33]])
    expect(s[1].modelo.linhaEntreColunas).toBeNull()
    expect(s.slice(1).every(x => x.comeca === "continua")).toBe(true)
    // Como no Word: só a seção que termina numa quebra contínua se equilibra; o fim do capítulo não.
    expect(s.map(x => x.equilibrar)).toEqual([true, true, false])
    // A primeira página tem as três partes: uma coluna, duas e uma de novo.
    const pagina = new Paginador(medidor).compor({ secoes: s }).paginas[0]
    expect(pagina.bandas.map(b => b.colunas.length).slice(0, 3)).toEqual([1, 2, 1])
  })

  it("na seção do cursor muda só ela, e três seções diferentes convivem", () => {
    let { documento, estado } = abrir()
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, noParagrafo(estado, 5))))
    estado = aplicar(estado, aplicarColunas({ n: 3 }, "daqui"))
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, noParagrafo(estado, 35))))
    estado = aplicar(estado, aplicarColunas({ n: 1 }, "daqui"))
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, noParagrafo(estado, 20))))
    estado = aplicar(estado, aplicarColunas({ n: 4 }, "secao"))
    expect(secoes(documento, estado).map(s => s.modelo.colunas)).toEqual([2, 4, 1])
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, noParagrafo(estado, 1))))
    estado = aplicar(estado, aplicarColunas({ n: 1 }, "secao"))
    expect(secoes(documento, estado).map(s => s.modelo.colunas)).toEqual([1, 4, 1])
  })

  it("no editor estreito tudo vira uma coluna, mas as seções continuam no texto", () => {
    let { documento, estado } = abrir()
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, noParagrafo(estado, 5))))
    estado = aplicar(estado, aplicarColunas({ n: 3 }, "daqui"))
    const indice = documento.projetar(estado.doc)
    const s = new ConversorDocumento(medidor).secoesDeGrupos(indice.grupos.map(g => g.conteudo), { modelo: modeloEditavel(400) }, estado.doc.attrs.tomeEstilos, true)
    expect(s.map(x => x.modelo.colunas)).toEqual([1, 1])
  })

  it("não começa seção numa lista", () => {
    const { estado } = abrir("Antes.\n\n- item um\n- item dois\n")
    const naLista = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, noParagrafo(estado, 1))))
    expect(estadoColunas(naLista).podeMarcar).toBe(false)
    expect(aplicarColunas({ n: 2 }, "daqui")(naLista)).toBe(false)
  })

  it("as seções ficam no auxiliar; o .md não muda", () => {
    let { original, documento, estado } = abrir()
    estado = estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, noParagrafo(estado, 12))))
    estado = aplicar(estado, aplicarColunas({ n: 3, vao: 5, fio: true }, "daqui"))
    const salvo = salvarPar(documento.projetar(estado.doc).doc, original.fonte, original.aux)
    expect(salvo.md).toBe(texto)
    const reaberto = abrirPar(salvo.md, salvo.aux).doc
    expect(reaberto.child(12).attrs.secao).toEqual({ n: 3, vao: 5, fio: true })
    expect(reaberto.child(11).attrs.secao).toBeNull()
  })
})
