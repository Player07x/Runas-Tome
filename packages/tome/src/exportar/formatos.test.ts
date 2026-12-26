import { describe, expect, it } from "vitest"
import { strFromU8, unzipSync } from "fflate"
import { exportarEpub } from "./epub"
import { exportarHtml } from "./html"
import { exportarMarkdown, exportarTexto } from "./texto"
import type { ImagemParaExportar } from "./docx"

// Texto inventado para o teste (nada dos livros do dono).
const CAP1 = `---
tome: 7f3c9a
---
# A forja de Vel

Cada encomenda leva uma semana, e o **mestre** rola na *tabela* de [[Brokk|Vel]].[^1] Veja [[#Preços]].

## Preços

| d6 | O que acontece |
| --- | --- |
| 1 | Um fole rompe (1 < 2) & cai |
| 2 | Visita inesperada |

> [!magia] Chama curta
> **Custo:** 3 PM · **Alcance:** toque
> A lâmina brilha por uma rodada.

- primeiro
- segundo
  1. dentro

- [x] tarefa feita

![[selo.png|direita|120]]

![[Lenda]]

[^1]: A tabela fica no fim do livro.
`
const CAP2 = `# A estrada

Duas notas aqui.[^1] E outra.^[Nota no texto.]

## Preços

Outro título igual ao do capítulo 1.

[^1]: Primeira do segundo capítulo.
`
const CAPITULOS = [{ md: CAP1, titulo: "1. A forja" }, { md: CAP2 }]
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const imagem = (src: string): ImagemParaExportar | null => src.includes("selo") ? { dados: PNG, tipo: "png", largura: 40, altura: 40 } : null
const inclusao = (alvo: string) => alvo === "Lenda" ? "Dizem que o **fogo** nunca dormiu." : null

/** O XML bem formado: as marcas abrem e fecham em ordem, e não há `&` solto. */
function bemFormado(xml: string): boolean {
  if (/&(?!(amp|lt|gt|quot|#\d+|#x[\da-f]+);)/i.test(xml)) return false
  const pilha: string[] = []
  for (const m of xml.replace(/<\?xml[^>]*\?>/, "").replace(/<!DOCTYPE[^>]*>/, "").matchAll(/<(\/?)([A-Za-z][\w:.-]*)[^>]*?(\/?)>/g)) {
    if (m[3]) continue
    if (m[1]) { if (pilha.pop() !== m[2]) return false } else pilha.push(m[2]!)
  }
  return pilha.length === 0
}

describe("HTML", () => {
  const html = exportarHtml(CAPITULOS, { titulo: "Livro de teste", imagem, inclusao })

  it("é uma página só, em português, com o CSS e as imagens dentro", () => {
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true)
    expect(html).toContain('<html lang="pt-BR">')
    expect(html).toContain("<title>Livro de teste</title>")
    expect(html).toMatch(/<img src="data:image\/png;base64,[A-Za-z0-9+/=]+" alt="" class="img-direita" style="width:120px"\/>/)
    expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/)
    expect(bemFormado(html.replace(/<style>[\s\S]*<\/style>/, ""))).toBe(true)
  })

  it("leva os títulos com ids únicos no livro e a referência cruzada com link", () => {
    expect(html).toContain('<h2 id="t-precos">Preços</h2>')
    expect(html).toContain('<h2 id="t-precos-2">Preços</h2>')
    expect(html).toContain('Veja <a href="#t-precos">Preços</a>')
  })

  it("leva tabela com cabeçalho, ficha, listas, tarefa, link do cofre e nota incluída", () => {
    expect(html).toContain('<thead><tr><th scope="col"><p>d6</p></th>')
    expect(html).toContain("Um fole rompe (1 &lt; 2) &amp; cai")
    expect(html).toContain('<aside class="ficha tipo-magia"><p class="caixa-titulo">Chama curta</p><p class="ficha-campos"><b>Custo:</b> 3 PM')
    expect(html).toMatch(/<ul><li><p>primeiro<\/p><\/li><li><p>segundo<\/p><ol><li><p>dentro<\/p><\/li><\/ol><\/li><li class="tarefa">/)
    expect(html).toContain('role="img" aria-label="Feito">☑</span> tarefa feita')
    expect(html).toContain('<span class="link-cofre">Vel</span>')
    expect(html).toContain('<div class="inclusao"><p>Dizem que o <strong>fogo</strong> nunca dormiu.</p></div>')
  })

  it("põe as notas no fim de cada capítulo, numeradas de novo, com o link de volta", () => {
    expect(html).toContain('<sup><a href="#c1-nota-1" id="c1-chamada-1" role="doc-noteref">1</a></sup>')
    expect(html).toContain('<li id="c1-nota-1"><p>A tabela fica no fim do livro. <a href="#c1-chamada-1" role="doc-backlink"')
    expect(html).toContain('<li id="c2-nota-1"><p>Primeira do segundo capítulo.')
    expect(html).toContain('<li id="c2-nota-2"><p>Nota no texto.')
  })

  it("usa as fontes e as cores do tema e o texto do livro", () => {
    const css = exportarHtml([{ md: "# Um\n\nTexto.\n" }], { livro: { tema: { corpo: "Source Serif 4", papel: "#fbf7ee", texto: "#202020" }, texto: { corpoPt: 12, alinhamento: "esquerda" } } })
    expect(css).toContain('font-family: "Source Serif 4", Georgia')
    expect(css).toContain("font-size: 12pt")
    expect(css).toContain("text-align: left")
    expect(css).toContain("color: #202020; background: #fbf7ee;")
  })

  it("monta o sumário com os títulos do livro inteiro", () => {
    const sumario = exportarHtml([{ md: "# Começo\n\n```table-of-contents\n```\n" }, { md: "# Fim\n\n## Parte\n" }])
    expect(sumario).toContain('<nav class="sumario" aria-label="Sumário" role="doc-toc"><ol><li class="nivel-1"><a href="#t-comeco">Começo</a></li>')
    expect(sumario).toContain('<li class="nivel-2"><a href="#t-parte">Parte</a></li>')
  })
})

describe("EPUB", () => {
  const bytes = exportarEpub(CAPITULOS, { titulo: "Livro de teste", autor: "Autora", imagem, inclusao, modificado: new Date("2026-12-25T10:00:00Z") })
  const arquivos = unzipSync(bytes)
  const texto = (nome: string) => strFromU8(arquivos[nome]!)

  it("começa pelo mimetype sem compressão, como o EPUB exige", () => {
    expect(strFromU8(bytes.subarray(30, 38))).toBe("mimetype")
    expect(bytes[8]).toBe(0) // método 0: guardado
    expect(texto("mimetype")).toBe("application/epub+zip")
    expect(texto("META-INF/container.xml")).toContain('full-path="OEBPS/livro.opf"')
  })

  it("lista no pacote cada arquivo que existe, e cada XHTML é bem formado", () => {
    const opf = texto("OEBPS/livro.opf")
    const hrefs = [...opf.matchAll(/href="([^"]+)"/g)].map(m => m[1]!)
    expect(hrefs).toEqual(expect.arrayContaining(["sumario.xhtml", "estilo.css", "capitulo-1.xhtml", "capitulo-2.xhtml", "imagens/imagem-1.png"]))
    for (const h of hrefs) expect(arquivos["OEBPS/" + h], h).toBeDefined()
    for (const nome of Object.keys(arquivos).filter(n => /\.(xhtml|opf|xml)$/.test(n))) expect(bemFormado(texto(nome)), nome).toBe(true)
    expect(opf).toContain("<dc:title>Livro de teste</dc:title>")
    expect(opf).toContain("<dc:creator>Autora</dc:creator>")
    expect(opf).toContain('<meta property="dcterms:modified">2026-12-25T10:00:00Z</meta>')
    expect(opf).toContain('<meta property="schema:accessibilityFeature">alternativeText</meta>')
    expect(opf).toMatch(/<spine>\s*<itemref idref="capitulo-1"\/>\s*<itemref idref="capitulo-2"\/>/)
  })

  it("monta o sumário do leitor e marca as notas e os capítulos", () => {
    const nav = texto("OEBPS/sumario.xhtml")
    expect(nav).toContain('<li><a href="capitulo-1.xhtml">1. A forja</a><ol><li><a href="capitulo-1.xhtml#t-precos">Preços</a></li></ol></li>')
    expect(nav).toContain('<li><a href="capitulo-2.xhtml">A estrada</a>')
    const cap = texto("OEBPS/capitulo-1.xhtml")
    expect(cap).toContain('<section epub:type="chapter" role="doc-chapter"')
    expect(cap).toContain('epub:type="noteref"')
    expect(cap).toContain('<img src="imagens/imagem-1.png"')
    expect(cap).toContain('xmlns:epub="http://www.idpf.org/2007/ops"')
  })

  it("dá o mesmo identificador ao mesmo texto e outro quando o texto muda", () => {
    const id = (caps: typeof CAPITULOS) => /<dc:identifier[^>]*>([^<]+)</.exec(strFromU8(unzipSync(exportarEpub(caps))["OEBPS/livro.opf"]!))![1]
    expect(id(CAPITULOS)).toBe(id(CAPITULOS))
    expect(id(CAPITULOS)).not.toBe(id([{ md: CAP1 + "\nMais.\n" }, { md: CAP2 }]))
  })

  it("leva a forma (SVG no .md) como um arquivo de imagem", () => {
    const svg = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>')
    const z = unzipSync(exportarEpub([{ md: `# Forma\n\n![Quadrado|20x20](data:image/svg+xml,${svg})\n` }]))
    expect(strFromU8(z["OEBPS/imagens/imagem-1.svg"]!)).toContain("<rect")
    expect(strFromU8(z["OEBPS/livro.opf"]!)).toContain('href="imagens/imagem-1.svg" media-type="image/svg+xml"')
  })
})

describe("Markdown", () => {
  const md = exportarMarkdown(CAPITULOS, { inclusao })

  it("junta os capítulos sem o frontmatter e com os rótulos das notas por capítulo", () => {
    expect(md.startsWith("# A forja de Vel")).toBe(true)
    expect(md).not.toContain("tome: 7f3c9a")
    expect(md).toContain("[^c1-1]")
    expect(md).toContain("[^c1-1]: A tabela fica no fim do livro.")
    expect(md).toContain("[^c2-1]: Primeira do segundo capítulo.")
    expect(md).toContain("^[Nota no texto.]")
  })

  it("troca o link do cofre pelo texto, a referência pelo título e a inclusão pela nota", () => {
    expect(md).toContain("na *tabela* de Vel.")
    expect(md).toContain("Veja Preços.")
    expect(md).toContain("Dizem que o **fogo** nunca dormiu.")
    expect(md).not.toContain("![[Lenda]]")
    expect(md).toContain("| 1 | Um fole rompe (1 \\< 2) & cai |")
  })

  it("mantém os links do cofre e as imagens do Obsidian quando pedido", () => {
    const obsidian = exportarMarkdown([{ md: CAP1 }], { linksDoCofre: "manter" })
    expect(obsidian).toContain("[[Brokk|Vel]]")
    expect(obsidian).toContain("![[selo.png|direita|120]]")
    expect(md).toContain("![](selo.png)")
  })

  it("troca o bloco do sumário pela lista dos títulos do livro", () => {
    const sumario = exportarMarkdown([{ md: "# Começo\n\n```table-of-contents\n```\n" }, { md: "# Fim\n\n## Parte\n\n### Detalhe\n" }])
    expect(sumario).not.toContain("table-of-contents")
    expect(sumario).toMatch(/- Começo\n\s*- Fim\n\s+- Parte\n\s+- Detalhe/)
  })
})

describe("Texto", () => {
  const txt = exportarTexto(CAPITULOS, { inclusao })

  it("leva só as palavras, com os títulos sublinhados e as listas", () => {
    expect(txt.startsWith("A forja de Vel\n==============\n\nCada encomenda leva uma semana, e o mestre rola na tabela de Vel.[1] Veja Preços.")).toBe(true)
    expect(txt).toContain("Preços\n------")
    expect(txt).toContain("• primeiro\n• segundo\n   1. dentro")
    expect(txt).toContain("[x] tarefa feita")
    expect(txt).toContain("d6 | O que acontece\n--- | --------------\n1 | Um fole rompe (1 < 2) & cai")
    expect(txt).toContain("│ CHAMA CURTA\n│\n│ Custo: 3 PM · Alcance: toque · A lâmina brilha por uma rodada.")
    expect(txt).toContain("Dizem que o fogo nunca dormiu.")
    expect(txt).not.toMatch(/[*_]{2}|\[\[/)
  })

  it("põe as notas no fim de cada capítulo", () => {
    expect(txt).toContain("Notas\n\n[1] A tabela fica no fim do livro.")
    expect(txt).toContain("Duas notas aqui.[1] E outra.[2]")
    expect(txt).toContain("[2] Nota no texto.")
  })
})
