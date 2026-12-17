import { describe, expect, it } from "vitest"
import { Fragment, type Node } from "prosemirror-model"
import { abrirPar, salvarPar } from "./par"
import { esquema } from "./esquema"
import { caixaGirada, dimensoesDaImagem, filtroCss, lerVisual, normalizarGiro, voltaEfetiva } from "./imagens"
import { caminhoDoQuadro, FORMAS, formaPadrao, lerForma, lerQuadro, srcDaForma, svgDaForma, TIPO_QUADRO } from "./formas"

const bytes = (...partes: (number[] | string)[]) =>
  new Uint8Array(partes.flatMap(p => typeof p === "string" ? [...p].map(c => c.charCodeAt(0)) : p))

/** Troca os atributos da primeira imagem do documento. */
function comImagem(doc: Node, attrs: Record<string, unknown>): Node {
  let feito = false
  const andar = (no: Node): Node => {
    if (no.type.name === "imagem" && !feito) { feito = true; return no.type.create({ ...no.attrs, ...attrs }) }
    if (no.isLeaf) return no
    const filhos: Node[] = []
    no.forEach(f => filhos.push(andar(f)))
    return no.copy(Fragment.fromArray(filhos))
  }
  return andar(doc)
}

describe("atributos visuais", () => {
  it("aceita só valores válidos", () => {
    const v = lerVisual({ volta: "atras", livre: { x: 12.345, y: -80 }, recorte: { cima: 0.6, baixo: 0.6, esquerda: -1 }, giro: 450,
      espelhar: "hv", borda: { cor: "#ABCDEF", largura: 40 }, sombra: "sim", filtro: { brilho: 300, cinza: 50 }, mascara: "circulo", camada: 1.6 })
    expect(v.volta).toBe("atras")
    expect(v.livre).toEqual({ x: 12.3, y: -50 })
    expect(v.recorte!.cima + v.recorte!.baixo).toBeCloseTo(0.95)
    expect(v.recorte!.esquerda).toBe(0)
    expect(v.giro).toBe(90)
    expect([v.espelharH, v.espelharV]).toEqual([true, true])
    expect(v.borda).toEqual({ cor: "#abcdef", largura: 12 })
    expect(v.sombra).toBe(false)
    expect(v.filtro).toMatchObject({ brilho: 200, cinza: 50, contraste: 100 })
    expect(v.mascara).toBeNull()
    expect(v.camada).toBe(2)
    expect(lerVisual({ filtro: { brilho: 100 } }).filtro).toBeNull()
  })

  it("normaliza o giro e mede a caixa girada", () => {
    expect([normalizarGiro(-90), normalizarGiro(270), normalizarGiro(180), normalizarGiro(-180), normalizarGiro("x")]).toEqual([-90, -90, 180, 180, 0])
    const c = caixaGirada(100, 50, 90)
    expect(c.largura).toBeCloseTo(50)
    expect(c.altura).toBeCloseTo(100)
    expect(caixaGirada(100, 100, 45).largura).toBeCloseTo(141.42, 1)
  })

  it("decide a volta que vale", () => {
    expect(voltaEfetiva({ volta: null, livre: null }, "direita")).toBe("quadrado")
    expect(voltaEfetiva({ volta: null, livre: null }, null)).toBe("linha")
    expect(voltaEfetiva({ volta: null, livre: { x: 0, y: 0 } }, null)).toBe("frente")
    expect(voltaEfetiva({ volta: "linha", livre: { x: 0, y: 0 } }, null)).toBe("frente")
    expect(voltaEfetiva({ volta: "atras", livre: null }, "direita")).toBe("atras")
  })

  it("escreve o filtro em CSS", () => {
    expect(filtroCss(null)).toBe("")
    expect(filtroCss({ brilho: 120, contraste: 100, saturacao: 0, cinza: 0, sepia: 30, opacidade: 50 })).toBe("brightness(120%) saturate(0%) sepia(30%)")
  })
})

describe("tamanho do arquivo de imagem", () => {
  it("lê PNG, GIF, JPEG, WebP, BMP e SVG", () => {
    const png = bytes([0x89], "PNG", [13, 10, 26, 10, 0, 0, 0, 13], "IHDR", [0, 0, 1, 0x2c, 0, 0, 0, 0xc8])
    expect(dimensoesDaImagem(png)).toEqual({ largura: 300, altura: 200 })
    expect(dimensoesDaImagem(bytes("GIF89a", [0x40, 1, 0xf0, 0]))).toEqual({ largura: 320, altura: 240 })
    const jpeg = bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x01, 0xe0, 0x02, 0x80, 3, 0, 0, 0, 0])
    expect(dimensoesDaImagem(jpeg)).toEqual({ largura: 640, altura: 480 })
    const vp8x = bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8X", [10, 0, 0, 0, 0, 0, 0, 0], [99, 0, 0, 49, 0, 0])
    expect(dimensoesDaImagem(vp8x)).toEqual({ largura: 100, altura: 50 })
    const bmp = new Uint8Array(30)
    bmp.set([0x42, 0x4d])
    new DataView(bmp.buffer).setInt32(18, 64, true)
    new DataView(bmp.buffer).setInt32(22, -32, true)
    expect(dimensoesDaImagem(bmp)).toEqual({ largura: 64, altura: 32 })
    expect(dimensoesDaImagem(new TextEncoder().encode("<svg xmlns='x' viewBox='0 0 24 12'></svg>"))).toEqual({ largura: 24, altura: 12 })
    expect(dimensoesDaImagem(new TextEncoder().encode("<svg width=\"40px\" height=\"30\"/>"))).toEqual({ largura: 40, altura: 30 })
    expect(dimensoesDaImagem(bytes("nada"))).toBeNull()
  })
})

describe("formas", () => {
  it("desenha todas as formas num SVG que cabe no destino de uma imagem do Markdown", () => {
    for (const info of FORMAS) {
      const svg = svgDaForma(formaPadrao(info.tipo), info.largura, info.altura)
      expect(svg, info.tipo).toMatch(/^<svg [^>]*width='\d+' height='\d+'/)
      expect(svg, info.tipo).not.toMatch(/NaN|undefined|Infinity/)
      const src = srcDaForma(formaPadrao(info.tipo), info.largura, info.altura)
      expect(src, info.tipo).toMatch(/^data:image\/svg\+xml,%3Csvg/)
      expect(src, info.tipo).not.toMatch(/[\s()<>"#]/)
      expect(decodeURIComponent(src.slice(19)), info.tipo).toBe(svg)
      // XML bem formado: um atributo repetido na mesma marca faz o navegador recusar a imagem inteira.
      for (const tamanho of [[info.largura, info.altura], [160, 18], [40, 28]]) {
        for (const marca of svgDaForma(formaPadrao(info.tipo), tamanho[0], tamanho[1]).match(/<[a-z]+[^>]*>/gu) ?? []) {
          const nomes = [...marca.matchAll(/\s([a-z-]+)=/gu)].map(m => m[1])
          expect(new Set(nomes).size, `${info.tipo}: ${marca}`).toBe(nomes.length)
        }
      }
    }
  })

  it("lê o desenho do auxiliar só com valores válidos", () => {
    expect(lerForma({ tipo: "estrela", preenchimento: "#FF0000", contorno: "vermelho", espessura: 30 })).toEqual({
      tipo: "estrela", preenchimento: "#ff0000", contorno: null, espessura: 12,
    })
    expect(lerForma({ tipo: "dragão" })).toBeNull()
  })

  it("vai e volta pelo .md (SVG embutido) e pelo auxiliar (o desenho)", () => {
    const forma = { tipo: "seta-direita", preenchimento: "#123456", contorno: null, espessura: 0 }
    const src = srcDaForma(lerForma(forma)!, 150, 80)
    const par = abrirPar("Antes\n\n![Seta|150x80](placeholder.png)\n")
    const doc = comImagem(par.doc, { src, wiki: false, forma, camada: 2, volta: "frente", livre: { x: 20, y: 30 } })
    const salvo = salvarPar(doc, par.fonte, par.aux)
    expect(salvo.md).toBe(`Antes\n\n![Seta|150x80](${src})\n`)
    // o auxiliar não repete o SVG: o átomo entra pelo hash do endereço
    expect(salvo.aux).not.toContain("svg")
    const reaberto = abrirPar(salvo.md, salvo.aux)
    let imagem: Node | undefined
    reaberto.doc.descendants(n => { if (n.type.name === "imagem") imagem = n })
    expect(imagem!.attrs).toMatchObject({ src, alt: "Seta", largura: 150, altura: 80, forma, camada: 2, volta: "frente", livre: { x: 20, y: 30 } })
  })
})

describe("imagens no par", () => {
  it("guarda recorte, giro, espelho, borda, sombra e filtro no auxiliar sem mexer no .md", () => {
    const md = "Texto.\n\n![[mapa.png|direita|300]]\n"
    const par = abrirPar(md)
    const visual = { recorte: { cima: 0.1, baixo: 0, esquerda: 0, direita: 0.2 }, giro: 15, espelhar: "h", borda: { cor: "#7a5c1e", largura: 2 },
      sombra: true, filtro: { brilho: 110, contraste: 100, saturacao: 100, cinza: 100, sepia: 0, opacidade: 100 }, mascara: "elipse", volta: "acima-abaixo" }
    const salvo = salvarPar(comImagem(par.doc, visual), par.fonte, par.aux)
    expect(salvo.md).toBe(md)
    let imagem: Node | undefined
    abrirPar(salvo.md, salvo.aux).doc.descendants(n => { if (n.type.name === "imagem") imagem = n })
    expect(imagem!.attrs).toMatchObject({ src: "mapa.png", posicao: "direita", largura: 300, ...visual })
  })
})

describe("caixas de texto", () => {
  it("lê o quadro com padrões e limites", () => {
    const q = lerQuadro({ largura: 1000, forma: "balao", fundo: null, contorno: "#00FF00", cauda: "cima-direita", livre: { x: 10, y: 20 }, volta: "quadrado" })
    expect(q).toMatchObject({ largura: 400, forma: "balao", fundo: null, contorno: "#00ff00", cauda: "cima-direita", livre: { x: 10, y: 20 }, volta: "quadrado", posicao: "direita" })
    expect(lerQuadro(undefined).forma).toBe("retangulo")
  })

  it("vai e volta como callout `[!quadro]`, com o desenho no auxiliar", () => {
    const md = `> [!${TIPO_QUADRO}]\n> Uma caixa com texto.\n\nDepois.\n`
    const par = abrirPar(md)
    const caixa = par.doc.firstChild!
    expect(caixa.type.name).toBe("caixa")
    const quadro = { largura: 50, forma: "balao", cauda: "baixo-direita", livre: { x: 30, y: 40 } }
    const doc = par.doc.copy(par.doc.content.replaceChild(0, caixa.type.create({ ...caixa.attrs, quadro }, caixa.content)))
    const salvo = salvarPar(doc, par.fonte, par.aux)
    expect(salvo.md).toBe(md)
    expect(abrirPar(salvo.md, salvo.aux).doc.firstChild!.attrs.quadro).toEqual(quadro)
  })

  it("desenha o contorno de cada forma de caixa", () => {
    for (const forma of ["retangulo", "arredondado", "balao", "pensamento"] as const) {
      for (const cauda of ["baixo-esquerda", "cima-direita"] as const) {
        const d = caminhoDoQuadro({ forma, cauda }, 200, 100)
        expect(d, forma).toMatch(/^M[\d.,-]+/)
        expect(d, forma).not.toMatch(/NaN|undefined/)
      }
    }
    expect(caminhoDoQuadro({ forma: "nenhuma", cauda: "baixo-esquerda" }, 10, 10)).toBe("")
  })
})

it("o esquema aceita uma imagem com os atributos novos", () => {
  expect(() => esquema.nodes.imagem.create({ src: "a.png", giro: 30, forma: formaPadrao("elipse") })).not.toThrow()
})
