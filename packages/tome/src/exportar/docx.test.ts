import { describe, expect, it } from "vitest"
import { strFromU8, unzipSync } from "fflate"
import { abrirPar, salvarPar } from "../nucleo/par"
import { exportarDocx, type CapituloParaExportar } from "./docx"

// Texto inventado para o teste (nada dos livros do dono).
const MD = `# A forja de Vel

Cada encomenda leva uma semana, e o **mestre** rola na *tabela*.[^1] Veja [[#Preços]].

## Preços

| d6 | O que acontece |
| --- | --- |
| 1 | Um fole se rompe |
| 2 | Visita inesperada |

> [!magia] Chama curta
> **Custo:** 3 PM · **Alcance:** toque
> A lâmina brilha por uma rodada.

- primeiro
- segundo
  1. dentro

- [ ] tarefa aberta

\`\`\`
linha de código
\`\`\`

[^1]: A tabela fica no fim do livro.
`

/** O XML bem formado: as marcas abrem e fecham em ordem. */
function bemFormado(xml: string): boolean {
  const pilha: string[] = []
  for (const m of xml.replace(/<\?xml[^>]*\?>/, "").matchAll(/<(\/?)([A-Za-z][\w:.-]*)[^>]*?(\/?)>/g)) {
    if (m[3]) continue
    if (m[1]) { if (pilha.pop() !== m[2]) return false } else pilha.push(m[2]!)
  }
  return pilha.length === 0
}

function abrir(capitulos: CapituloParaExportar[], opcoes?: Parameters<typeof exportarDocx>[1]) {
  const arquivos = unzipSync(exportarDocx(capitulos, opcoes))
  const texto = (nome: string) => strFromU8(arquivos[nome]!)
  return { arquivos, texto, doc: texto("word/document.xml") }
}

describe("DOCX", () => {
  it("monta o pacote com as partes que o Word pede, todas bem formadas", () => {
    const { arquivos, texto } = abrir([{ md: MD }])
    for (const nome of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml", "word/settings.xml", "word/numbering.xml", "word/footnotes.xml", "word/_rels/document.xml.rels", "docProps/core.xml"]) {
      expect(arquivos[nome], nome).toBeDefined()
      expect(bemFormado(texto(nome)), nome).toBe(true)
    }
  })

  it("leva títulos, ênfases, tabela, caixa, listas, código e nota de rodapé", () => {
    const { doc, texto } = abrir([{ md: MD }])
    expect(doc).toContain('<w:pStyle w:val="Titulo1"/>')
    expect(doc).toContain('<w:pStyle w:val="Titulo2"/>')
    expect(doc).toMatch(/<w:b\/><\/w:rPr><w:t xml:space="preserve">mestre</)
    expect(doc).toContain("Um fole se rompe")
    expect(doc).toContain("<w:tblHeader/>")
    expect(doc).toContain(`w:fill="F6EFDF"`)
    expect(doc).toContain("Chama curta")
    expect(doc).toContain("Custo: ")
    expect(doc).toContain("<w:numPr><w:ilvl w:val=\"1\"/>")
    expect(doc).toContain("☐ ")
    expect(doc).toContain('<w:pStyle w:val="Codigo"/>')
    expect(doc).toContain('<w:footnoteReference w:id="1"/>')
    expect(texto("word/footnotes.xml")).toContain("A tabela fica no fim do livro.")
    // A referência cruzada vira um campo REF para o marcador do título.
    expect(doc).toMatch(/REF _tome\d+_tPrecos \\h/)
    expect(doc).toMatch(/<w:bookmarkStart w:id="\d+" w:name="_tome\d+_tPrecos"\/>/)
  })

  it("usa o tema do capítulo por cima do livro: folha, margens, colunas, fontes e papel", () => {
    const par = abrirPar("Texto.\n")
    const doc = par.doc.type.create({ tomeEstilos: { tema: { corpo: "Georgia", pagina: { tamanho: "A5", paisagem: true, cabecalho: { centro: "{capitulo}" }, rodape: { direita: "{pagina}" } } } } }, par.doc.content)
    const md = salvarPar(doc, par.fonte, par.aux)
    const { doc: xml, texto, arquivos } = abrir([{ md: md.md, aux: md.aux, titulo: "Capítulo um" }], { livro: { tema: { titulos: "Cinzel", papel: "#f6efdf", colunas: { n: 1 } }, texto: { corpoPt: 12, alinhamento: "esquerda" } } })
    expect(xml).toContain(`<w:pgSz w:w="${Math.round(210 * 56.6929)}" w:h="${Math.round(148 * 56.6929)}" w:orient="landscape"/>`)
    expect(xml).toContain('<w:cols w:num="1"')
    expect(xml).toContain('<w:background w:color="F6EFDF"/>')
    expect(texto("word/styles.xml")).toContain('w:ascii="Georgia"')
    expect(texto("word/styles.xml")).toContain('w:ascii="Cinzel"')
    expect(texto("word/styles.xml")).toContain('<w:sz w:val="24"/>')
    expect(texto("word/styles.xml")).toContain('<w:jc w:val="left"/>')
    const cabecalho = Object.keys(arquivos).find(n => /word\/header\d+\.xml/.test(n) && strFromU8(arquivos[n]!).includes("Capítulo um"))
    expect(cabecalho).toBeDefined()
    expect(Object.values(arquivos).map(a => strFromU8(a)).join("")).toContain(" PAGE ")
    expect(xml).toContain("<w:titlePg/>")
  })

  it("cada capítulo começa numa página nova, e uma seção em colunas fica contínua", () => {
    const { doc } = abrir([{ md: "# Um\n\nTexto um.\n" }, { md: "# Dois\n\nTexto dois.\n" }])
    expect(doc.match(/<w:sectPr>/g)).toHaveLength(2)
    expect(doc).toContain('<w:type w:val="continuous"/>')
    expect(doc).toContain('<w:type w:val="nextPage"/>')
  })

  it("inclui a nota de `![[Nota]]` sozinho na linha, e avisa quando ela não existe", () => {
    const md = "Antes.\n\n![[Regras da forja]]\n\n![[Sumida]]\n"
    const { doc } = abrir([{ md }], { inclusao: alvo => alvo === "Regras da forja" ? "## Regras\n\nUma semana por encomenda.\n" : null })
    expect(doc).toContain("Uma semana por encomenda.")
    expect(doc).toContain("Nota incluída não encontrada: Sumida")
  })

  it("põe a imagem que o anfitrião dá, sem passar da largura da coluna", () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
    const { doc, arquivos, texto } = abrir([{ md: "![[mapa.png]]\n\n![[sem.png]]\n" }], { imagem: src => src === "mapa.png" ? { dados: png, tipo: "png", largura: 4000, altura: 2000 } : null })
    expect(arquivos["word/media/imagem1.png"]).toEqual(png)
    expect(texto("[Content_Types].xml")).toContain('Extension="png"')
    const cx = Number(/<wp:extent cx="(\d+)"/.exec(doc)![1])
    expect(cx).toBeLessThan(4000 * 9525)
    expect(doc).not.toContain("sem.png\"")
  })

  it("escapa o texto e tira os caracteres que o XML não aceita", () => {
    const { doc } = abrir([{ md: "A < B & C \u0001 \"D\"\n" }])
    expect(doc).toContain("A &lt; B &amp; C  &quot;D&quot;")
    expect(bemFormado(doc)).toBe(true)
  })
})

describe("DOCX: cabeçalhos entre capítulos", () => {
  it("o capítulo sem cabeçalho não herda o do capítulo de antes", () => {
    const par = abrirPar("# Um\n\nTexto.\n")
    const doc = par.doc.type.create({ tomeEstilos: { tema: { pagina: { cabecalho: { direita: "{capitulo}" } } } } }, par.doc.content)
    const salvo = salvarPar(doc, par.fonte, par.aux)
    const { doc: xml } = abrir([{ md: salvo.md, aux: salvo.aux }, { md: "# Dois\n\nTexto.\n" }])
    const secoes = xml.match(/<w:sectPr>.*?<\/w:sectPr>/g)!
    expect(secoes).toHaveLength(2)
    for (const secao of secoes) expect(secao).toMatch(/<w:headerReference w:type="default"/)
    const ids = secoes.map(sec => /<w:headerReference w:type="default" r:id="(\w+)"/.exec(sec)![1])
    expect(ids[0]).not.toBe(ids[1])
  })
})
