import { describe, expect, it } from "vitest"
import { EditorState, TextSelection, type Command } from "prosemirror-state"
import { history, undo } from "prosemirror-history"
import { abrirPar, salvarPar } from "../nucleo/par"
import { escreverSecao, lerSecao } from "../nucleo/estilos"
import { ConversorDocumento } from "../paginas/documento"
import { mm } from "../paginas/medir"
import { Paginador } from "../paginas/paginar"
import { linhasDaPagina } from "../paginas/resultado"
import { aplicarColunas, definirPaginaDaSecao, estadoSecao, quebraDeSecao } from "./colunas"
import { DocumentoDaVista } from "./documento"
import { definirPagina, paginaDoTema } from "./pagina"
import { modeloEditavel } from "./vista"

const medidor = { largura: (texto: string) => texto.length * 5, metricas: () => ({ ascendente: 7, descendente: 3 }) }
const texto = Array.from({ length: 40 }, (_v, i) => "Parágrafo " + i + " do teste das seções.").join("\n\n") + "\n"

function abrir(md = texto) {
  const original = abrirPar(md), documento = new DocumentoDaVista()
  return { original, documento, estado: EditorState.create({ doc: documento.abrir(original.doc), plugins: [history()] }) }
}
function aplicar(estado: EditorState, comando: Command) {
  let atualizado = estado
  expect(comando(estado, tr => { atualizado = estado.apply(tr) })).toBe(true)
  return atualizado
}
function noParagrafo(estado: EditorState, n: number, deslocamento = 0) {
  const pontos: number[] = []
  estado.doc.descendants((no, p) => { if (no.isTextblock) pontos.push(p + 1) })
  return pontos[n] + deslocamento
}
const cursor = (estado: EditorState, pos: number) => estado.apply(estado.tr.setSelection(TextSelection.create(estado.doc, pos)))
function secoes(documento: DocumentoDaVista, estado: EditorState) {
  const indice = documento.projetar(estado.doc)
  return new ConversorDocumento(medidor).secoesDeGrupos(indice.grupos.map(g => g.conteudo), { modelo: modeloEditavel(2000, paginaDoTema(estado.doc.attrs.tomeEstilos)) },
    estado.doc.attrs.tomeEstilos, false, p => modeloEditavel(2000, p))
}

describe("seções com página própria", () => {
  it("lê o marcador antigo (só colunas) e o novo, e escreve só o que sobra", () => {
    expect(lerSecao({ n: 2, vao: 6, fio: true })).toEqual({ colunas: { n: 2, vao: 6, fio: true } })
    expect(lerSecao({ comeca: "direita", pagina: { paisagem: true } })).toEqual({ comeca: "direita", pagina: { paisagem: true } })
    expect(lerSecao({ pagina: { paisagem: true } })).toBeUndefined()
    expect(escreverSecao({ colunas: { n: 1 }, pagina: { paisagem: true } })).toEqual({ n: 1 })
    expect(escreverSecao({})).toBeNull()
  })

  it("divide o parágrafo e abre ali uma seção numa página nova, que tira de volta sem perder as colunas", () => {
    let { documento, estado } = abrir()
    estado = cursor(estado, noParagrafo(estado, 20, 4))
    expect(estadoSecao(estado).podeQuebrar).toBe(true)
    estado = aplicar(estado, quebraDeSecao("pagina"))
    const s = secoes(documento, estado)
    expect(s.map(x => x.comeca)).toEqual(["continua", "pagina"])
    expect(estadoSecao(estado)).toMatchObject({ comeca: "pagina", emSecao: true, propria: false })
    const paginas = new Paginador(medidor).compor({ secoes: s }).paginas
    // A seção nova começa no topo de uma página.
    const primeira = paginas.findIndex(p => linhasDaPagina(p).some(l => l.bloco.texto.startsWith("grafo 20")))
    expect(primeira).toBeGreaterThan(0)
    expect(linhasDaPagina(paginas[primeira])[0].bloco.texto.startsWith("grafo 20")).toBe(true)
    estado = aplicar(estado, aplicarColunas({ n: 3 }, "secao"))
    expect(secoes(documento, estado).map(x => [x.comeca, x.modelo.colunas])).toEqual([["continua", 2], ["pagina", 3]])
    estado = aplicar(estado, quebraDeSecao(null))
    expect(secoes(documento, estado).map(x => [x.comeca, x.modelo.colunas])).toEqual([["continua", 2], ["continua", 3]])
  })

  it("a página própria da seção vale até a próxima quebra de seção, e o resto fica com a do documento", () => {
    let { documento, estado, original } = abrir()
    estado = aplicar(estado, definirPagina({ tamanho: "A5" }))
    estado = cursor(estado, noParagrafo(estado, 10))
    estado = aplicar(estado, quebraDeSecao("pagina"))
    estado = aplicar(estado, definirPaginaDaSecao({ tamanho: "A4", paisagem: true, rodape: { centro: "{pagina}" } }))
    expect(estadoSecao(estado)).toMatchObject({ propria: true, pagina: { tamanho: "A4", paisagem: true } })
    estado = cursor(estado, noParagrafo(estado, 15))
    estado = aplicar(estado, aplicarColunas({ n: 1 }, "daqui"))
    estado = cursor(estado, noParagrafo(estado, 30))
    estado = aplicar(estado, quebraDeSecao("direita"))
    const s = secoes(documento, estado)
    expect(s.map(x => x.comeca)).toEqual(["continua", "pagina", "continua", "direita"])
    expect(s.map(x => Math.round(x.modelo.largura))).toEqual([mm(148), mm(297), mm(297), mm(148)].map(Math.round))
    expect(s[1].modelo.rodape?.impar).toEqual({ centro: "{pagina}" })
    const paginas = new Paginador(medidor).compor({ secoes: s }).paginas
    expect(new Set(paginas.map(p => Math.round(p.modelo.altura)))).toEqual(new Set([Math.round(mm(210)), Math.round(mm(210))]))
    // A seção da direita começa numa página ímpar.
    const ultima = paginas.findIndex(p => Math.round(p.modelo.largura) === Math.round(mm(148)) && paginas.indexOf(p) > 1)
    expect(paginas[ultima].numero % 2).toBe(1)
    // Vai e volta pelo auxiliar.
    const salvo = salvarPar(documento.projetar(estado.doc).doc, original.fonte, original.aux ?? undefined)
    const de = abrir(salvo.md)
    const reaberto = abrirPar(salvo.md, salvo.aux)
    const marcas: unknown[] = []
    reaberto.doc.descendants(no => { if (no.attrs.secao) marcas.push(lerSecao(no.attrs.secao)) })
    expect(marcas).toContainEqual({ comeca: "pagina", pagina: { tamanho: "A4", paisagem: true, rodape: { centro: "{pagina}" } } })
    expect(marcas).toContainEqual({ comeca: "direita" })
    expect(de.estado.doc.childCount).toBeGreaterThan(0)
    estado = aplicar(estado, undo)
    expect(secoes(documento, estado).map(x => x.comeca)).toEqual(["continua", "pagina", "continua"])
  })

  it("a seção continua a numeração, ou recomeça no número dela", () => {
    let { documento, estado } = abrir()
    estado = aplicar(estado, definirPagina({ rodape: { centro: "{pagina}" }, numeracao: "romano" }))
    estado = cursor(estado, noParagrafo(estado, 20))
    estado = aplicar(estado, quebraDeSecao("pagina"))
    const numeros = () => new Paginador(medidor).compor({ secoes: secoes(documento, estado) }).paginas.map(p => p.rodape.map(f => f.texto).join())
    const antes = numeros()
    expect(antes[0]).toBe("i")
    expect(antes.at(-1)).toBe(["i", "ii", "iii", "iv", "v", "vi"][antes.length - 1])
    estado = aplicar(estado, definirPaginaDaSecao({ rodape: { centro: "{pagina}" }, inicio: 1 }))
    const depois = numeros()
    const primeiraDaSecao = depois.lastIndexOf("1")
    expect(primeiraDaSecao).toBeGreaterThan(0)
    expect(depois.slice(0, primeiraDaSecao).every(n => /^[ivx]+$/.test(n))).toBe(true)
  })

  it("no fim do parágrafo, a seção começa no parágrafo seguinte e continua lá depois de salvar e reabrir", () => {
    let { documento, estado, original } = abrir()
    const blocos = (e: EditorState) => { let n = 0; e.doc.descendants(no => { if (no.isTextblock) n++ }); return n }
    const antes = blocos(estado)
    estado = cursor(estado, noParagrafo(estado, 10, "Parágrafo 10 do teste das seções.".length))
    estado = aplicar(estado, quebraDeSecao("pagina"))
    // Sem parágrafo vazio: ele não fica no .md e levaria a seção embora ao salvar.
    expect(blocos(estado)).toBe(antes)
    expect(estado.selection.$from.parent.textContent).toBe("Parágrafo 11 do teste das seções.")
    estado = aplicar(estado, definirPaginaDaSecao({ paisagem: true }))
    expect(estadoSecao(estado)).toMatchObject({ comeca: "pagina", emSecao: true, propria: true })
    const salvo = salvarPar(documento.projetar(estado.doc).doc, original.fonte, original.aux ?? undefined)
    const reaberto = abrirPar(salvo.md, salvo.aux)
    const marcas: { texto: string; secao: unknown }[] = []
    reaberto.doc.descendants(no => { if (no.attrs.secao) marcas.push({ texto: no.textContent, secao: lerSecao(no.attrs.secao) }) })
    expect(marcas).toEqual([{ texto: "Parágrafo 11 do teste das seções.", secao: { comeca: "pagina", pagina: { paisagem: true } } }])
  })

  it("no fim do último parágrafo, a seção ainda abre num parágrafo novo para escrever", () => {
    let { estado } = abrir("Um.\n\nDois.\n")
    estado = cursor(estado, noParagrafo(estado, 1, "Dois.".length))
    estado = aplicar(estado, quebraDeSecao("pagina"))
    expect(estado.selection.$from.parent.textContent).toBe("")
    expect(estadoSecao(estado)).toMatchObject({ comeca: "pagina", emSecao: true })
  })

  it("não abre seção no começo do capítulo", () => {
    const { estado } = abrir()
    const noComeco = cursor(estado, noParagrafo(estado, 0))
    expect(estadoSecao(noComeco).podeQuebrar).toBe(false)
    expect(quebraDeSecao("pagina")(noComeco)).toBe(false)
  })
})
