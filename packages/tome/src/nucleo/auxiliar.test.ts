import { describe, expect, it } from "vitest"
import type { Node } from "prosemirror-model"
import { comAttrs, editarPorFora, mapearBlocos, marcar, semIds, somar, sorteio, type Conferencia, type Sorteio } from "./apoio-testes"
import { esquema } from "./esquema"
import { lerMarkdown } from "./markdown/ler"
import { projetar } from "./markdown/escrever"
import { abrirPar, escreverAuxiliar, garantirIds, idDoAuxiliar, lerAuxiliar, salvarPar, vincularAuxiliar } from "./par"
import { blocosDeTexto, textoDoBloco } from "./texto"

const M = esquema.marks
const blocoPorTexto = (doc: Node, inicio: string) => blocosDeTexto(doc).find(b => textoDoBloco(b).startsWith(inicio))!
const marcasEm = (bloco: Node, texto: string) => {
  const out: string[] = []
  bloco.forEach(f => { if (f.isText && f.text === texto) out.push(...f.marks.map(m => m.type.name)) })
  return out
}

// ---------- casos pequenos ----------

const MD = `---
tome: cap-1
---
# A Forja

O escudo de bronze brilha na forja do anão.

Cantaria: teste de 3 dados.

Entalhe: teste de 3 dados.

Olaria: teste de 3 dados.

| Arma | Dano |
| --- | --- |
| Machado | 1d8 |
`

/** O capítulo aberto e formatado: sublinhado em "escudo de bronze", estilos de parágrafo e a largura de uma célula. */
function formatado() {
  const aberto = abrirPar(MD)
  let doc = mapearBlocos(aberto.doc, (b, i) => {
    const t = textoDoBloco(b)
    if (t.startsWith("O escudo")) return comAttrs(marcar(b, 2, 18, M.sublinhado.create()), { estilo: "Abertura", alinhamento: "justificado" })
    if (t.startsWith("Cantaria")) return comAttrs(b, { estilo: "Regra" })
    if (t === "Machado") return marcar(b, 0, 4, M.estilo_texto.create({ cor: "#a33" }))
    return i === 0 ? comAttrs(b, { quebraAntes: "pagina" }) : b
  })
  // a largura da primeira célula da tabela vai para o auxiliar
  doc = doc.type.create(doc.attrs, (() => {
    const filhos: Node[] = []
    doc.forEach(f => {
      if (f.type.name !== "tabela") { filhos.push(f); return }
      const linha = f.child(0)
      const cel = linha.child(0)
      const novaLinha = linha.copy(linha.content.replaceChild(0, cel.type.create({ ...cel.attrs, largura: 40 }, cel.content)))
      filhos.push(f.copy(f.content.replaceChild(0, novaLinha)))
    })
    return filhos
  })())
  return { aberto, doc }
}

describe("o par .md + auxiliar", () => {
  it("salva e abre de volta com toda a formatação, e o .md não ganha nada do auxiliar", () => {
    const { aberto, doc } = formatado()
    const salvo = salvarPar(doc, aberto.fonte, aberto.aux)
    expect(salvo.md).toBe(MD)
    const reaberto = abrirPar(salvo.md, salvo.aux)
    expect(reaberto.reancorado).toBe(false)
    expect(reaberto.doc.eq(salvo.doc)).toBe(true)
    expect(semIds(reaberto.doc).eq(semIds(doc))).toBe(true)
    // salvar de novo, sem mexer, dá os mesmos dois arquivos
    const deNovo = salvarPar(reaberto.doc, reaberto.fonte, reaberto.aux)
    expect([deNovo.md, deNovo.aux]).toEqual([salvo.md, salvo.aux])
  })

  it("o .md mudou por fora: o trecho editado por dentro, o parágrafo que ganhou frase e o bloco apagado", () => {
    const { aberto, doc } = formatado()
    const salvo = salvarPar(doc, aberto.fonte, aberto.aux)
    const editado = salvo.md
      .replace("escudo de bronze", "escudo grande de bronze")
      .replace("Cantaria: teste de 3 dados.", "Cantaria: teste de 3 dados. Uma frase nova.")
      .replace("Entalhe: teste de 3 dados.\n\n", "")
      .replace("# A Forja\n", "# A Forja\n\nUm parágrafo novo, escrito no Obsidian.\n")
    const r = abrirPar(editado, salvo.aux)
    expect(r.reancorado).toBe(true)
    // o texto é sempre o do .md
    expect(projetar(r.doc).eq(projetar(lerMarkdown(editado).doc))).toBe(true)
    const escudo = blocoPorTexto(r.doc, "O escudo")
    expect(escudo.attrs).toMatchObject({ estilo: "Abertura", alinhamento: "justificado" })
    expect(marcasEm(escudo, "escudo grande de bronze")).toEqual(["sublinhado"])
    expect(blocoPorTexto(r.doc, "Cantaria").attrs.estilo).toBe("Regra")
    expect(blocoPorTexto(r.doc, "Um parágrafo novo").attrs.estilo).toBe(null)
    expect(blocoPorTexto(r.doc, "A Forja").attrs.quebraAntes).toBe("pagina")
    expect(marcasEm(blocoPorTexto(r.doc, "Machado"), "Mach")).toEqual(["estilo_texto"])
    let largura: unknown = null
    r.doc.descendants(n => { if (n.type.name === "cabecalho" && largura === null) largura = n.attrs.largura; return true })
    expect(largura).toBe(40)
    // o bloco novo ganha um id novo; o apagado vira aviso
    const ids = blocosDeTexto(r.doc).map(b => b.attrs.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(r.perdas.map(p => p.motivo)).toEqual(["bloco apagado"])
  })

  it("parágrafos gêmeos com a mesma formatação: o que ficou continua formatado, qualquer que seja o apagado", () => {
    const md = "Abertura.\n\nRepete.\n\nMeio.\n\nRepete.\n\nFim.\n"
    const aberto = abrirPar(md)
    const doc = mapearBlocos(aberto.doc, b => (textoDoBloco(b) === "Repete." ? comAttrs(b, { estilo: "Destaque" }) : b))
    const salvo = salvarPar(doc, aberto.fonte, aberto.aux)
    for (const editado of ["Abertura.\n\nMeio.\n\nRepete.\n\nFim.\n", "Abertura.\n\nRepete.\n\nMeio.\n\nFim.\n"]) {
      const r = abrirPar(editado, salvo.aux)
      expect(blocoPorTexto(r.doc, "Repete").attrs.estilo).toBe("Destaque")
      expect(r.perdas.every(p => p.motivo === "bloco apagado")).toBe(true)
    }
  })

  it("parágrafos gêmeos com formatação diferente: se um some, o que ficou perde a formatação e o Tome avisa", () => {
    const md = "Abertura.\n\nRepete.\n\nMeio.\n\nRepete.\n\nFim.\n"
    const aberto = abrirPar(md)
    let k = 0
    const doc = mapearBlocos(aberto.doc, b => (textoDoBloco(b) === "Repete." ? comAttrs(b, { estilo: k++ ? "Segundo" : "Primeiro" }) : b))
    const salvo = salvarPar(doc, aberto.fonte, aberto.aux)
    const r = abrirPar("Abertura.\n\nMeio.\n\nRepete.\n\nFim.\n", salvo.aux)
    expect(blocoPorTexto(r.doc, "Repete").attrs.estilo).toBe(null)
    expect(r.perdas.some(p => p.motivo === "gêmeos com formatação diferente")).toBe(true)
    // sem apagar nenhum, cada um fica com a sua
    const r2 = abrirPar("Abertura.\n\nRepete.\n\nMeio mudou.\n\nRepete.\n\nFim.\n", salvo.aux)
    expect(blocosDeTexto(r2.doc).filter(b => textoDoBloco(b) === "Repete.").map(b => b.attrs.estilo)).toEqual(["Primeiro", "Segundo"])
  })

  it("o HTML do Codex migra para o auxiliar ao salvar", () => {
    const md = 'Um <u>sublinhado</u> e <span style="color: #a33">cor</span>.\n\n<p align="center">Centro.</p>\n'
    const aberto = abrirPar(md)
    const salvo = salvarPar(aberto.doc, aberto.fonte, aberto.aux)
    expect(salvo.md).toBe("Um sublinhado e cor.\n\nCentro.\n")
    const r = abrirPar(salvo.md, salvo.aux)
    expect(semIds(r.doc).eq(semIds(aberto.doc))).toBe(true)
    expect(marcasEm(blocoPorTexto(r.doc, "Um"), "sublinhado")).toEqual(["sublinhado"])
    expect(blocoPorTexto(r.doc, "Centro").attrs.alinhamento).toBe("centro")
  })

  it("o parágrafo vazio, que o Markdown não guarda, não entra no auxiliar", () => {
    const n = esquema.nodes
    const doc = n.doc.create(null, [n.paragrafo.create({ estilo: "A" }, esquema.text("Um.")), n.paragrafo.create({ estilo: "Vazio" }), n.paragrafo.create({ estilo: "B" }, esquema.text("Dois."))])
    const salvo = salvarPar(doc)
    expect(salvo.md).toBe("Um.\n\nDois.\n")
    const r = abrirPar(salvo.md, salvo.aux)
    expect(r.reancorado).toBe(false)
    expect(blocosDeTexto(r.doc).map(b => b.attrs.estilo)).toEqual(["A", "B"])
  })

  it("dividir um parágrafo no editor repete o id; ao salvar, a segunda parte ganha um novo", () => {
    const n = esquema.nodes
    const doc = n.doc.create(null, [n.paragrafo.create({ id: "b3" }, esquema.text("Um.")), n.paragrafo.create({ id: "b3" }, esquema.text("Dois.")), n.paragrafo.create(null, esquema.text("Três."))])
    expect(blocosDeTexto(garantirIds(doc)).map(b => b.attrs.id)).toEqual(["b3", "b4", "b5"])
  })

  it("o auxiliar guarda o que esta versão não conhece e sai sempre igual", () => {
    const aberto = abrirPar("Um.\n")
    const aux = { ...aberto.aux, futuro: { a: 1 } }
    const salvo = salvarPar(aberto.doc, aberto.fonte, aux)
    expect(lerAuxiliar(salvo.aux)).toMatchObject({ futuro: { a: 1 } })
    expect(escreverAuxiliar(lerAuxiliar(salvo.aux)!)).toBe(salvo.aux)
    expect(salvo.aux.split("\n")[0]).toBe("{")
    expect(lerAuxiliar("não é json")).toBe(null)
    expect(lerAuxiliar('{"formato":"outro/9","md":"","blocos":[]}')).toBe(null)
    // auxiliar estragado: o capítulo abre só com o .md
    expect(abrirPar("Um.\n", "{").doc.textContent).toBe("Um.")
  })

  it("o vínculo com o auxiliar fica no frontmatter e só mexe nessa linha", () => {
    expect(idDoAuxiliar(MD)).toBe("cap-1")
    expect(vincularAuxiliar("Texto.\n", "x1")).toBe("---\ntome: x1\n---\nTexto.\n")
    expect(vincularAuxiliar("---\ntitulo: A\n---\nTexto.\n", "x1")).toBe("---\ntitulo: A\ntome: x1\n---\nTexto.\n")
    expect(vincularAuxiliar(MD, "cap-2")).toBe(MD.replace("tome: cap-1", "tome: cap-2"))
    expect(vincularAuxiliar("﻿---\r\na: 1\r\n---\r\nTexto.\r\n", "x")).toBe("﻿---\r\na: 1\r\ntome: x\r\n---\r\nTexto.\r\n")
    expect(idDoAuxiliar(vincularAuxiliar("---\n---\nT\n", "z9"))).toBe("z9")
    expect(() => vincularAuxiliar("T", "../fora")).toThrow()
  })
})

// ---------- edições sorteadas por fora (como a Prova 3) ----------

/**
 * Um léxico de 3.000 palavras inventadas (sílabas sorteadas). As palavras saem com frequência desigual, como num
 * texto de verdade: poucas muito comuns e muitas raras. Com um vocabulário pequeno, dois parágrafos quaisquer
 * teriam quase as mesmas palavras, o que nenhum livro tem.
 */
const SILABAS = "ra re ri ro ru na ne ni no nu ta te ti to tu ma me mi mo mu sa se si so lu la le li lo ca ce co cu da de di do du ga go gu va ve vi vo".split(" ")
function lexico(rng: Sorteio): string[] {
  const out = new Set<string>()
  while (out.size < 3000) out.add(Array.from({ length: 1 + rng.int(3) }, () => rng.um(SILABAS)).join(""))
  return [...out]
}

/** Um capítulo sintético: títulos, parágrafos e alguns gêmeos de propósito. */
function capitulo(rng: Sorteio): string {
  const palavras = lexico(rng)
  const palavra = () => palavras[Math.floor(palavras.length * rng.r() ** 3)]
  const frase = () => {
    const ws = Array.from({ length: 4 + rng.int(14) }, palavra)
    return ws.join(" ").replace(/^./, c => c.toUpperCase()) + "."
  }
  const blocos: string[] = []
  for (let i = 0; i < 120; i++) {
    if (i % 15 === 0) blocos.push(`## ${frase().slice(0, -1)}`)
    else if (i % 23 === 0 && blocos.length > 3) blocos.push(rng.um(blocos.filter(b => !b.startsWith("#"))))
    else blocos.push(Array.from({ length: 1 + rng.int(4) }, frase).join(" "))
  }
  return blocos.join("\n\n") + "\n"
}

describe("edições sorteadas no .md, feitas por fora", () => {
  it("só os blocos mexidos perdem formatação, e nenhuma cai no lugar errado", { timeout: 60_000 }, () => {
    let total: Conferencia | null = null
    for (let semente = 1; semente <= 20; semente++) {
      const rng = sorteio(semente)
      const c = editarPorFora(capitulo(rng), rng, 30)
      total = total ? somar(total, c) : c
    }
    expect({ ...total!, mexidosPerderam: 0, mexidos: 0, blocos: 0 }).toEqual({ blocos: 0, intocadosPerderam: 0, apagadosComFormatacao: 0, textoMudou: 0, mexidos: 0, mexidosPerderam: 0 })
    expect(total!.mexidos).toBeGreaterThan(200)
    // os mexidos quase sempre ficam com o estilo (na Prova 3, 1,7% perdiam)
    expect(total!.mexidosPerderam / total!.mexidos).toBeLessThan(0.1)
  })
})
