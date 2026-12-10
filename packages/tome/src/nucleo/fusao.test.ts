import { describe, expect, it } from "vitest"
import type { Node } from "prosemirror-model"
import { comAttrs, mapearBlocos, marcar } from "./apoio-testes"
import { esquema } from "./esquema"
import { fundirAuxiliares } from "./fusao"
import { abrirPar, lerAuxiliar, salvarPar } from "./par"
import { blocosDeTexto, textoDoBloco } from "./texto"

const MD = "# A Forja\n\nO escudo de bronze brilha na forja do anão.\n\nCantaria: teste de 3 dados.\n\nEntalhe: teste de 3 dados.\n"

/** Abre o `.md` com o auxiliar, muda a formatação dos blocos e salva: o que um aparelho faria. */
function editar(md: string, aux: string | null, f: (bloco: Node, texto: string) => Node) {
  const aberto = abrirPar(md, aux)
  const doc = mapearBlocos(aberto.doc, b => f(b, textoDoBloco(b)))
  return salvarPar(doc, aberto.fonte, aberto.aux)
}

const base = () => editar(MD, null, b => b)
const abrir = (md: string, aux: string) => abrirPar(md, aux)
const bloco = (doc: Node, inicio: string) => blocosDeTexto(doc).find(b => textoDoBloco(b).startsWith(inicio))!
const marcas = (b: Node) => {
  const out: string[] = []
  b.forEach(f => { if (f.isText && f.marks.length) out.push(`${f.text}:${f.marks.map(m => m.type.name).join("+")}`) })
  return out
}
const M = esquema.marks

describe("fusão do auxiliar entre dois aparelhos", () => {
  it("formatações em blocos diferentes se somam", () => {
    const b = base()
    const nosso = editar(b.md, b.aux, (x, t) => (t.startsWith("O escudo") ? comAttrs(x, { estilo: "Abertura" }) : x))
    const deles = editar(b.md, b.aux, (x, t) => (t.startsWith("Entalhe") ? comAttrs(x, { alinhamento: "centro" }) : x))
    const r = fundirAuxiliares(b.md, b.aux, nosso.aux, deles.aux)
    expect(r.conflitos).toEqual([])
    const doc = abrir(b.md, r.aux)
    expect(doc.reancorado).toBe(false)
    expect(bloco(doc.doc, "O escudo").attrs.estilo).toBe("Abertura")
    expect(bloco(doc.doc, "Entalhe").attrs.alinhamento).toBe("centro")
  })

  it("no mesmo bloco, atributos diferentes e trechos diferentes também se somam", () => {
    const b = base()
    const nosso = editar(b.md, b.aux, (x, t) => (t.startsWith("O escudo") ? marcar(comAttrs(x, { estilo: "Abertura" }), 2, 8, M.sublinhado.create()) : x))
    const deles = editar(b.md, b.aux, (x, t) => (t.startsWith("O escudo") ? marcar(comAttrs(x, { alinhamento: "direita" }), 19, 25, M.estilo_texto.create({ cor: "ouro" })) : x))
    const r = fundirAuxiliares(b.md, b.aux, nosso.aux, deles.aux)
    expect(r.conflitos).toEqual([])
    const e = bloco(abrir(b.md, r.aux).doc, "O escudo")
    expect(e.attrs).toMatchObject({ estilo: "Abertura", alinhamento: "direita" })
    expect(marcas(e)).toEqual(["escudo:sublinhado", "brilha:estilo_texto"])
  })

  it("os dois mudaram a mesma coisa diferente: fica o nosso, e o conflito é avisado", () => {
    const b = base()
    const nosso = editar(b.md, b.aux, (x, t) => (t.startsWith("Cantaria") ? comAttrs(x, { estilo: "Regra" }) : x))
    const deles = editar(b.md, b.aux, (x, t) => (t.startsWith("Cantaria") ? comAttrs(x, { estilo: "Aviso" }) : x))
    const r = fundirAuxiliares(b.md, b.aux, nosso.aux, deles.aux)
    const doc = abrir(b.md, r.aux).doc
    expect(bloco(doc, "Cantaria").attrs.estilo).toBe("Regra")
    expect(r.conflitos).toEqual([{ bloco: bloco(doc, "Cantaria").attrs.id, campo: "attrs.estilo" }])
    // os dois mudaram igual: sem conflito
    expect(fundirAuxiliares(b.md, b.aux, nosso.aux, nosso.aux).conflitos).toEqual([])
  })

  it("o que um lado tirou sai, mesmo que o outro não tenha mexido", () => {
    const b = editar(MD, null, (x, t) => (t.startsWith("O escudo") ? marcar(comAttrs(x, { estilo: "Abertura" }), 2, 8, M.sublinhado.create()) : x))
    const nosso = editar(b.md, b.aux, (x, t) => (t.startsWith("O escudo") ? x.type.create({ ...x.attrs, estilo: null }, esquema.text(t)) : x))
    const r = fundirAuxiliares(b.md, b.aux, nosso.aux, b.aux)
    const e = bloco(abrir(b.md, r.aux).doc, "O escudo")
    expect(e.attrs.estilo).toBe(null)
    expect(marcas(e)).toEqual([])
  })

  it("um lado editou o texto do bloco, o outro a formatação: o bloco editado fica com a formatação", () => {
    const b = base()
    // deles editaram o texto (o .md fundido tem o texto deles)
    const mdDeles = b.md.replace("brilha na forja", "brilha forte na forja")
    const deles = editar(mdDeles, b.aux, x => x)
    const nosso = editar(b.md, b.aux, (x, t) => (t.startsWith("O escudo") ? marcar(comAttrs(x, { estilo: "Abertura" }), 2, 8, M.sublinhado.create()) : x))
    const r = fundirAuxiliares(mdDeles, b.aux, nosso.aux, deles.aux)
    expect(r.conflitos).toEqual([])
    const doc = abrir(mdDeles, r.aux)
    expect(doc.reancorado).toBe(false)
    const e = bloco(doc.doc, "O escudo")
    expect(textoDoBloco(e)).toBe("O escudo de bronze brilha forte na forja do anão.")
    expect(e.attrs.estilo).toBe("Abertura")
    expect(marcas(e)).toEqual(["escudo:sublinhado"])
  })

  it("os dois criaram parágrafos novos com o mesmo id: cada um fica com a sua formatação e um id só seu", () => {
    const b = base()
    const mdNosso = b.md.replace("# A Forja\n", "# A Forja\n\nNosso parágrafo novo.\n")
    const mdDeles = b.md + "\nO parágrafo novo deles.\n"
    const nosso = editar(mdNosso, b.aux, (x, t) => (t.startsWith("Nosso") ? comAttrs(x, { estilo: "Nosso" }) : x))
    const deles = editar(mdDeles, b.aux, (x, t) => (t.startsWith("O parágrafo novo") ? comAttrs(x, { estilo: "Deles" }) : x))
    const idNosso = lerAuxiliar(nosso.aux)!.blocos[1].id, idDeles = lerAuxiliar(deles.aux)!.blocos.at(-1)!.id
    expect(idNosso).toBe(idDeles) // os dois aparelhos escolheram o mesmo id novo
    const fundido = mdNosso + "\nO parágrafo novo deles.\n"
    const r = fundirAuxiliares(fundido, b.aux, nosso.aux, deles.aux)
    expect(r.conflitos).toEqual([])
    const doc = abrir(fundido, r.aux)
    expect(doc.reancorado).toBe(false)
    expect(bloco(doc.doc, "Nosso").attrs.estilo).toBe("Nosso")
    expect(bloco(doc.doc, "O parágrafo novo").attrs.estilo).toBe("Deles")
    const ids = blocosDeTexto(doc.doc).map(x => x.attrs.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(bloco(doc.doc, "Nosso").attrs.id).toBe(idNosso)
  })

  it("sem base (os dois criaram o auxiliar sozinhos) e sem auxiliar de um lado", () => {
    const nosso = editar(MD, null, (x, t) => (t.startsWith("O escudo") ? comAttrs(x, { estilo: "Abertura" }) : x))
    const deles = editar(MD, null, (x, t) => (t.startsWith("Entalhe") ? comAttrs(x, { estilo: "Regra" }) : x))
    const r = fundirAuxiliares(nosso.md, null, nosso.aux, deles.aux)
    const doc = abrir(nosso.md, r.aux).doc
    expect([bloco(doc, "O escudo").attrs.estilo, bloco(doc, "Entalhe").attrs.estilo]).toEqual(["Abertura", "Regra"])
    expect(fundirAuxiliares(nosso.md, null, nosso.aux, null).aux).toBe(nosso.aux)
    expect(fundirAuxiliares(nosso.md, null, null, "estragado").aux).toBe(fundirAuxiliares(nosso.md, null, null, null).aux)
  })

  it("o que o auxiliar guarda fora dos blocos também é fundido chave por chave", () => {
    const b = base()
    const com = (aux: string, extra: Record<string, unknown>) => JSON.stringify({ ...lerAuxiliar(aux)!, ...extra })
    const r = fundirAuxiliares(b.md, com(b.aux, { a: 1, b: 1 }), com(b.aux, { a: 2, b: 1 }), com(b.aux, { a: 1, b: 3, c: 4 }))
    expect(lerAuxiliar(r.aux)).toMatchObject({ a: 2, b: 3, c: 4 })
    expect(r.conflitos).toEqual([])
  })
})
