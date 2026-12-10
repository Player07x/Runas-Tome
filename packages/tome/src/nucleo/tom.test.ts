import { describe, expect, it } from "vitest"
import { unzipSync, zipSync, type Zippable } from "fflate"
import { abrirPar, salvarPar } from "./par"
import { caminhoSeguro, escreverTom, lerTom, MIMETYPE, type Tom } from "./tom"

const enc = (s: string) => new TextEncoder().encode(s)

function livro(): Tom {
  const md = "\ufeff---\r\ntome: c1\r\n---\r\n# A Forja\r\n\r\nO escudo <u>de bronze</u>.\r\n"
  const aberto = abrirPar(md)
  const salvo = salvarPar(aberto.doc, aberto.fonte, aberto.aux)
  return {
    livro: { titulo: "Valknut", paginas: { tamanho: "A5" } },
    capitulos: [
      { id: "c1", nome: "Parte I/1. A Forja", md: salvo.md, aux: salvo.aux },
      { id: "c2", nome: "2. Sem formatação", md: "Só texto.\n", aux: null },
    ],
    imagens: new Map([["forja.webp", new Uint8Array([1, 2, 3])], ["capa/frente.png", new Uint8Array([9])]]),
    fontes: new Map([["EBGaramond.woff2", new Uint8Array([7, 7])]]),
    outros: new Map([["futuro/coisa.bin", new Uint8Array([0])]]),
  }
}

/** Um zip qualquer, com o mimetype e o tome.json de um livro vazio, mais o que o teste quiser. */
function zip(extra: Zippable, indice: unknown = { formato: "tome/1", capitulos: [] }): Uint8Array {
  return zipSync({ mimetype: enc(MIMETYPE), "tome.json": enc(JSON.stringify(indice)), ...extra })
}

/** Troca, nos bytes do zip, cada ocorrência de um texto por outro do mesmo tamanho (nos cabeçalhos local e central). */
function trocar(bytes: Uint8Array, de: string, para: string): Uint8Array {
  const a = enc(de), b = enc(para), out = bytes.slice()
  for (let i = 0; i + a.length <= out.length; i++) if (a.every((x, k) => out[i + k] === x)) out.set(b, i)
  return out
}

describe("o arquivo .tom", () => {
  it("vai e volta sem mudar nenhum byte dos capítulos, e o mesmo livro dá sempre os mesmos bytes", () => {
    const t = livro()
    const bytes = escreverTom(t)
    const lido = lerTom(bytes)
    expect(lido.capitulos).toEqual(t.capitulos)
    expect(lido.capitulos[0].md.startsWith("\ufeff---\r\n")).toBe(true) // o BOM e o CRLF ficam
    expect(lido.livro).toEqual(t.livro)
    expect(lido.imagens).toEqual(t.imagens)
    expect(lido.fontes).toEqual(t.fontes)
    expect(lido.outros).toEqual(t.outros)
    expect(escreverTom(lido)).toEqual(bytes)
    expect(escreverTom(livro())).toEqual(bytes)
    // o capítulo volta para o cofre e abre com a formatação
    const r = abrirPar(lido.capitulos[0].md, lido.capitulos[0].aux)
    expect(r.reancorado).toBe(false)
    let sublinhado = false
    r.doc.descendants(n => { if (n.marks.some(m => m.type.name === "sublinhado")) sublinhado = true })
    expect(sublinhado).toBe(true)
  })

  it("o mimetype vem primeiro e sem compactar, e a ordem dos arquivos é fixa", () => {
    const bytes = escreverTom(livro())
    // cabeçalho local do primeiro arquivo: método 0 (guardado) e o nome logo depois
    expect(new DataView(bytes.buffer).getUint16(8, true)).toBe(0)
    expect(new TextDecoder().decode(bytes.slice(30, 38))).toBe("mimetype")
    expect(Object.keys(unzipSync(bytes))).toEqual([
      "mimetype", "tome.json", "capitulos/c1.md", "capitulos/c1.json", "capitulos/c2.md",
      "imagens/capa/frente.png", "imagens/forja.webp", "fontes/EBGaramond.woff2", "futuro/coisa.bin",
    ])
  })

  it("recusa o que não é .tom", () => {
    expect(() => lerTom(enc("não é zip"))).toThrow(/não é um .tom/)
    expect(() => lerTom(zipSync({ "tome.json": enc("{}") }))).toThrow(/mimetype/)
    expect(() => lerTom(zip({}, { formato: "tome/9", capitulos: [] }))).toThrow(/formato do .tom desconhecido/)
    expect(() => lerTom(zip({}, { formato: "tome/1" }))).toThrow(/lista de capítulos/)
    expect(() => lerTom(zipSync({ mimetype: enc(MIMETYPE), "tome.json": enc("{") }))).toThrow(/não é JSON/)
    expect(() => lerTom(zip({}, { formato: "tome/1", capitulos: [{ id: "a", nome: "A" }] }))).toThrow(/falta o texto/)
    expect(() => lerTom(zip({ "capitulos/a.md": new Uint8Array([0xff, 0xfe]) }, { formato: "tome/1", capitulos: [{ id: "a", nome: "A" }] }))).toThrow(/UTF-8/)
  })

  it("nenhum caminho sai da pasta do livro", () => {
    for (const ruim of ["../fora.md", "imagens/../../fora.png", "/etc/passwd", "imagens\\..\\x", "C:/x", "a//b", "imagens/./x", "__proto__", " x", "x\u0000"]) {
      expect(caminhoSeguro(ruim), ruim).toBe(false)
    }
    expect(caminhoSeguro("imagens/capa/frente.png")).toBe(true)
    // o fflate monta pastas a partir das barras; um caminho com .. precisa ser trocado nos bytes
    const bytes = trocar(zip({ "imagens/xx/a.png": new Uint8Array([1]) }), "imagens/xx/a.png", "imagens/../a.png")
    expect(() => lerTom(bytes)).toThrow(/caminho inválido/)
    expect(() => lerTom(zip({}, { formato: "tome/1", capitulos: [{ id: "../x", nome: "X" }] }))).toThrow(/id de capítulo inválido/)
    expect(() => lerTom(zip({ "capitulos/a.md": enc("x") }, { formato: "tome/1", capitulos: [{ id: "a", nome: "../../fora" }] }))).toThrow(/nome de capítulo inválido/)
    const t = livro()
    t.imagens.set("../fora.png", new Uint8Array())
    expect(() => escreverTom(t)).toThrow(/caminho inválido/)
  })

  it("recusa dois arquivos com o mesmo caminho e dois capítulos com o mesmo id ou nome", () => {
    const bytes = trocar(zip({ "imagens/a.png": new Uint8Array([1]), "imagens/b.png": new Uint8Array([2]) }), "imagens/b.png", "imagens/a.png")
    expect(() => lerTom(bytes)).toThrow(/dois arquivos/)
    const t = livro()
    t.capitulos[1] = { ...t.capitulos[1], id: "c1" }
    expect(() => escreverTom(t)).toThrow(/mesmo id|com o id/)
    const u = livro()
    u.capitulos[1] = { ...u.capitulos[1], nome: u.capitulos[0].nome }
    expect(() => escreverTom(u)).toThrow(/com o nome/)
  })

  it("zip-bomba: os limites valem antes de descompactar", () => {
    const grande = new Uint8Array(1_000_000) // um milhão de zeros vira um arquivo de 1 KB
    const bytes = zip({ "imagens/zeros.bin": grande })
    expect(bytes.length).toBeLessThan(5_000)
    expect(() => lerTom(bytes, { bytes: 500_000, arquivos: 100 })).toThrow(/passa de/)
    expect(() => lerTom(zip({ "outros/1": enc("a"), "outros/2": enc("b") }), { bytes: 1e9, arquivos: 3 })).toThrow(/mais de 3 arquivos/)
    // um tamanho declarado mentiroso (4 GB) é recusado sem reservar memória
    const declarado = bytes.slice()
    const dv = new DataView(declarado.buffer)
    for (let i = 0; i + 4 <= declarado.length; i++) {
      if (dv.getUint32(i, true) === 0x02014b50 && new TextDecoder().decode(declarado.slice(i + 46, i + 46 + 17)) === "imagens/zeros.bin") dv.setUint32(i + 24, 0xfffffff0, true)
    }
    expect(() => lerTom(declarado)).toThrow(/passa de/)
  })
})
