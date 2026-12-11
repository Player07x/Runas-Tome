import { describe, expect, it } from "vitest"
import type { Node } from "prosemirror-model"
import { comAttrs, mapearBlocos, marcar } from "./apoio-testes"
import { caminhoDoAuxiliar, gravarCapitulo, idDoCaminho, idValido, novoIdDoAuxiliar, PASTA_DOS_AUXILIARES } from "./cofre"
import { esquema } from "./esquema"
import { fundirAuxiliares } from "./fusao"
import { abrirPar, idDoAuxiliar } from "./par"
import { blocosDeTexto, textoDoBloco } from "./texto"

const M = esquema.marks
const bloco = (doc: Node, inicio: string) => blocosDeTexto(doc).find(b => textoDoBloco(b).startsWith(inicio))!
const marcas = (b: Node) => {
  const out: string[] = []
  b.forEach(f => { if (f.isText && f.marks.length) out.push(`${f.text}:${f.marks.map(m => m.type.name).join("+")}`) })
  return out
}

/** Abre o capítulo, muda os blocos e grava como o Codex gravaria. */
function editar(md: string, aux: string | null, f: (bloco: Node, texto: string) => Node, idDeOutro?: (id: string) => boolean) {
  const aberto = abrirPar(md, aux)
  return gravarCapitulo(mapearBlocos(aberto.doc, b => f(b, textoDoBloco(b))), aberto, { idDeOutro })
}

const CAPITULO = "---\nstatus: rascunho\nresumo: A forja dos anões\ntags: [forja, anões]\n---\n# A Forja\n\nO escudo de [[Brokk]] brilha na forja.\n\nO martelo de [[Eitri|Eitri, o calado]] dorme no frio.\n"

describe("o caminho e o id do auxiliar no cofre", () => {
  it("o auxiliar fica em .runas/tome/<id>.json, e o caminho devolve o id", () => {
    expect(caminhoDoAuxiliar("7f3c9a")).toBe(".runas/tome/7f3c9a.json")
    expect(idDoCaminho(".runas/tome/7f3c9a.json")).toBe("7f3c9a")
    expect(PASTA_DOS_AUXILIARES).toBe(".runas/tome/")
  })

  it("cópias de conflito, subpastas e nomes estranhos não são auxiliares", () => {
    for (const caminho of [
      ".runas/tome/7f3c9a.sync-conflict-20261210-101010-ABCDEFG.json",
      ".runas/tome/sub/7f3c9a.json",
      ".runas/tome/../config.json",
      ".runas/tome/.json",
      ".runas/tome/ação.json",
      ".runas/mesas/7f3c9a.json",
      "Livros/7f3c9a.json",
    ]) expect(idDoCaminho(caminho), caminho).toBeNull()
    expect(() => caminhoDoAuxiliar("../x")).toThrow()
    expect(idValido("a".repeat(65))).toBe(false)
  })

  it("o id novo é válido e não repete um que já está em uso", () => {
    const usados = new Set<string>()
    for (let i = 0; i < 200; i++) {
      const id = novoIdDoAuxiliar(x => usados.has(x))
      expect(idValido(id)).toBe(true)
      expect(id).toHaveLength(12)
      expect(usados.has(id)).toBe(false)
      usados.add(id)
    }
    let chamadas = 0
    const id = novoIdDoAuxiliar(() => ++chamadas < 3)
    expect(chamadas).toBe(3)
    expect(idValido(id)).toBe(true)
  })
})

describe("gravar o capítulo no cofre", () => {
  it("o capítulo sem auxiliar ganha a propriedade tome, e reabre sem reancorar", () => {
    const g = editar(CAPITULO, null, (b, t) => (t.startsWith("O escudo") ? comAttrs(b, { estilo: "Abertura" }) : b))
    expect(g.idNovo).toBe(true)
    expect(idDoAuxiliar(g.md)).toBe(g.id)
    expect(g.caminhoDoAuxiliar).toBe(`.runas/tome/${g.id}.json`)
    const reaberto = abrirPar(g.md, g.aux)
    expect(reaberto.reancorado).toBe(false)
    expect(bloco(reaberto.doc, "O escudo").attrs.estilo).toBe("Abertura")
  })

  it("as propriedades do capítulo continuam iguais no .md", () => {
    const g = editar(CAPITULO, null, b => b)
    expect(g.md).toBe(CAPITULO.replace("tags: [forja, anões]\n", `tags: [forja, anões]\ntome: ${g.id}\n`))
  })

  it("quem já tem id fica com ele", () => {
    const primeira = editar(CAPITULO, null, b => b)
    const segunda = editar(primeira.md, primeira.aux, (b, t) => (t.startsWith("O martelo") ? comAttrs(b, { alinhamento: "centro" }) : b))
    expect(segunda.idNovo).toBe(false)
    expect(segunda.id).toBe(primeira.id)
    expect(segunda.md).toBe(primeira.md)
  })

  it("a cópia de um capítulo, com o id de outro, ganha um id só dela e leva a formatação", () => {
    const original = editar(CAPITULO, null, (b, t) => (t.startsWith("O escudo") ? comAttrs(b, { estilo: "Abertura" }) : b))
    const copia = editar(original.md, original.aux, b => b, id => id === original.id)
    expect(copia.idNovo).toBe(true)
    expect(copia.id).not.toBe(original.id)
    expect(idDoAuxiliar(copia.md)).toBe(copia.id)
    const reaberta = abrirPar(copia.md, copia.aux)
    expect(reaberta.reancorado).toBe(false)
    expect(bloco(reaberta.doc, "O escudo").attrs.estilo).toBe("Abertura")
  })
})

describe("renomear uma nota do cofre atualiza o livro", () => {
  /** O que o Codex faz no `.md` ao renomear uma nota: troca o alvo dos links, com ou sem texto próprio. */
  const renomear = (md: string, de: string, para: string) => md.replaceAll(`[[${de}]]`, `[[${para}]]`).replaceAll(`[[${de}|`, `[[${para}|`)

  it("o link passa a apontar para a nota nova, e a formatação do capítulo continua", () => {
    const g = editar(CAPITULO, null, (b, t) => {
      if (t.startsWith("O escudo")) return marcar(comAttrs(b, { estilo: "Abertura" }), t.indexOf("brilha"), t.indexOf("brilha") + 6, M.sublinhado.create())
      if (t.startsWith("O martelo")) return marcar(b, t.indexOf("dorme"), t.indexOf("dorme") + 5, M.estilo_texto.create({ cor: "ouro" }))
      return b
    })
    const md = renomear(renomear(g.md, "Brokk", "Brokk, o Ferreiro"), "Eitri", "Eitri de Svartalfheim")
    const aberto = abrirPar(md, g.aux)
    expect(aberto.perdas).toEqual([])
    const escudo = bloco(aberto.doc, "O escudo")
    expect(escudo.attrs.estilo).toBe("Abertura")
    expect(marcas(escudo)).toEqual(["Brokk, o Ferreiro:link_cofre", "brilha:sublinhado"])
    const martelo = bloco(aberto.doc, "O martelo")
    expect(marcas(martelo)).toEqual(["Eitri, o calado:link_cofre", "dorme:estilo_texto"])
    let alvo = ""
    martelo.forEach(f => { const l = f.marks.find(m => m.type === M.link_cofre); if (l) alvo = l.attrs.alvo })
    expect(alvo).toBe("Eitri de Svartalfheim")
  })

  it("renomeado num aparelho e formatado no outro: a sincronização junta os dois", () => {
    const base = editar(CAPITULO, null, b => b)
    // aqui: a nota foi renomeada, e o Codex reescreveu o .md (o auxiliar não muda)
    const md = renomear(base.md, "Brokk", "Brokk, o Ferreiro")
    // lá: o capítulo foi formatado no Tome, sobre o .md antigo
    const deles = editar(base.md, base.aux, (b, t) => (t.startsWith("O escudo") ? marcar(b, t.indexOf("forja"), t.indexOf("forja") + 5, M.sublinhado.create()) : b))
    expect(deles.md).toBe(base.md)
    const r = fundirAuxiliares(md, base.aux, base.aux, deles.aux)
    expect(r.conflitos).toEqual([])
    const aberto = abrirPar(md, r.aux)
    expect(aberto.perdas).toEqual([])
    expect(marcas(bloco(aberto.doc, "O escudo"))).toEqual(["Brokk, o Ferreiro:link_cofre", "forja:sublinhado"])
  })
})
