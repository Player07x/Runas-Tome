import { describe, expect, it } from "vitest"
import { coordenadasDe, posicaoNoPonto } from "./cursor"
import { analisar, quebrar } from "./linhas"
import type { Medidor } from "./medir"
import type { Bloco, BlocoTabela, BlocoTexto, EstiloParagrafo, ModeloPagina, Secao } from "./modelo"
import { Paginador } from "./paginar"
import { linhasDaPagina } from "./resultado"

const fixo: Medidor = {
  largura: texto => [...texto].length,
  metricas: () => ({ ascendente: 7, descendente: 3 }),
}

const modelo: ModeloPagina = {
  largura: 12, altura: 50, colunas: 1, vao: 2, espelhada: false,
  margens: { interna: 0, externa: 0, cima: 0, baixo: 0 },
  fonteCabecalho: "10px serif", fonteRodape: "10px serif",
  notas: { antes: 2, fio: 1 },
}

function texto(t: string, estilo: Partial<EstiloParagrafo> = {}, opcoes: Partial<BlocoTexto> = {}): BlocoTexto {
  return {
    chave: {}, tipo: "texto", texto: t,
    trechos: t.length ? [{ de: 0, ate: t.length, fonte: "10px serif" }] : [],
    estilo: {
      entrelinha: 10, antes: 0, depois: 0, recuo: 0, esquerda: 0, direita: 0, alinhamento: "esquerda",
      hifenizar: false, viuvas: 1, orfas: 1, manterComProximo: false, manterJunto: false, ...estilo,
    },
    ...opcoes,
  }
}
const secao = (blocos: readonly Bloco[], m: Partial<ModeloPagina> = {}, s: Partial<Secao> = {}): Secao =>
  ({ chave: {}, modelo: { ...modelo, ...m }, blocos, comeca: "continua", equilibrar: false, semCabecalhoNaPrimeira: true, ...s })
const compor = (...secoes: Secao[]) => new Paginador(fixo, null).compor({ secoes })
const linha = (n: number) => Array.from({ length: n }, (_, i) => String.fromCharCode(97 + i)).join("\n")
const porBloco = (composicao: ReturnType<typeof compor>, bloco: BlocoTexto) =>
  composicao.paginas.map(p => linhasDaPagina(p).filter(l => l.bloco === bloco))

describe("Quebra de linhas", () => {
  it("hifeniza, justifica e conserva os limites dos trechos", () => {
    const b = texto("aa abacaxi zz")
    const p = { ...b, alinhamento: "justificado" as const, hifenizar: true, recuo: 0 }
    const analise = analisar(p, fixo, palavra => palavra === "abacaxi" ? [3] : [])
    const ls = quebrar(p, analise, fixo, () => ({ x: 0, largura: 8 }))
    expect(ls[0].fim).toBe("hifen")
    expect(ls[0].extra).toBe(1)
    expect(ls[0].pecas.some(peca => peca.hifen)).toBe(true)
    expect(ls.map(l => [l.de, l.ate])).toEqual([[0, 6], [6, 13]])
    expect(ls.every(l => l.natural <= l.largura)).toBe(true)
  })

  it("só mostra o hífen discreto no corte", () => {
    const b = texto("abc\u00addefg")
    const p = { ...b, alinhamento: "esquerda" as const, hifenizar: false, recuo: 0 }
    const a = analisar(p, fixo, null)
    expect(quebrar(p, a, fixo, () => ({ x: 0, largura: 8 }))[0].natural).toBe(7)
    const ls = quebrar(p, a, fixo, () => ({ x: 0, largura: 4 }))
    expect(ls.map(l => l.natural)).toEqual([4, 4])
    expect(ls[0].fim).toBe("hifen")
  })

  it("reserva espaço para a capitular e avança com um parágrafo de uma letra", () => {
    const capitular = { linhas: 2, fonte: "30px serif", largura: 3 }
    const b = texto("A\nmm\nn", {}, { capitular })
    const ls = porBloco(compor(secao([b])), b)[0]
    expect(ls.map(l => l.linha.pecas.at(-1)?.x)).toEqual([3, 3, 0])
    expect(ls[0].linha.pecas[0]).toMatchObject({ texto: "A", capitular: true })
    const unico = texto("A", {}, { capitular })
    expect(porBloco(compor(secao([unico])), unico)[0][0].linha.ate).toBe(1)
  })

  it("parte uma palavra longa sem partir o emoji e respeita a quebra explícita", () => {
    const b = texto("a😀bcdef\nx")
    const ls = porBloco(compor(secao([b], { largura: 3 })), b)[0]
    expect(ls.map(l => l.linha.fim)).toEqual(["emergencia", "emergencia", "forcada", "fim"])
    expect(ls.map(l => l.linha.pecas.map(p => p.texto).join(""))).toEqual(["a😀b", "cde", "f\n", "x"])
    expect(ls.every(l => l.linha.natural <= 3)).toBe(true)
  })
})

describe("Paginação", () => {
  it("desloca as órfãs e deixa as três viúvas juntas", () => {
    const b = texto(linha(7), { orfas: 3, viuvas: 3 })
    const r = compor(secao([texto(linha(3)), b]))
    expect(porBloco(r, b).map(ls => ls.length)).toEqual([0, 4, 3])
  })

  it("leva o título com as órfãs do parágrafo seguinte", () => {
    const titulo = texto("Título", { manterComProximo: true, manterJunto: true })
    const paragrafo = texto(linha(4), { orfas: 3, viuvas: 3 })
    const r = compor(secao([texto(linha(2)), titulo, paragrafo]))
    expect(porBloco(r, titulo).map(ls => ls.length)).toEqual([0, 1])
    expect(porBloco(r, paragrafo).map(ls => ls.length)).toEqual([0, 4])
  })

  it("colapsa margens e conserva a margem quando a quebra é explícita", () => {
    const a = texto("a", { antes: 9, depois: 5 })
    const b = texto("b", { antes: 7, depois: 8 })
    const c = texto("c", { antes: 4 })
    const forca: Bloco = { chave: {}, tipo: "quebra", de: "pagina" }
    const r = compor(secao([a, b, forca, c]))
    expect(linhasDaPagina(r.paginas[0]).map(l => l.y)).toEqual([0, 17])
    expect(linhasDaPagina(r.paginas[1]).map(l => l.y)).toEqual([8])
    expect(porBloco(compor(secao([a, b, c], { altura: 35 })), c)[1][0].y).toBe(0)
  })

  it("avança uma coluna, uma página e a próxima página ímpar", () => {
    const a = texto("a"), b = texto("b", {}, { quebraAntes: "coluna" })
    const c = texto("c", {}, { quebraAntes: "pagina" }), d = texto("d", {}, { quebraAntes: "direita" })
    const r = compor(secao([a, b, c, d], { largura: 22, colunas: 2 }))
    expect(r.paginas.map(p => linhasDaPagina(p).map(l => l.bloco.texto))).toEqual([["a", "b"], ["c"], ["d"]])
    expect(porBloco(r, b)[0][0].linha.x).toBe(12)
    const soImpar = compor(secao([a, d]))
    expect(soImpar.paginas.map(p => p.vazia)).toEqual([false, true, false])
  })

  it("equilibra antes do bloco largo e na última banda", () => {
    const largo = texto("Faixa", {}, { largo: true })
    const r = compor(secao([texto(linha(8)), largo, texto(linha(5))], { colunas: 2, largura: 22, altura: 120 }, { equilibrar: true }))
    const bandas = r.paginas[0].bandas
    expect(bandas.map(b => b.colunas.map(c => c.linhas.length))).toEqual([[4, 4], [1], [3, 2]])
    expect(bandas[1].colunas[0]).toMatchObject({ y: 40, largura: 22 })
    expect(bandas.map(b => b.equilibrada)).toEqual([true, false, true])
  })

  it("reserva a nota no pé da coluna que recebe a chamada", () => {
    const n = { rotulo: "1", blocos: [texto("nota")] }
    const b = texto(linha(7), {}, { notas: new Map([[10, n]]) })
    const r = compor(secao([b], { largura: 22, colunas: 2, altura: 60 }))
    const [a, c] = r.paginas[0].bandas[0].colunas
    expect(a.linhas).toHaveLength(5)
    expect(a.notas).toHaveLength(0)
    expect(c.notas[0].nota).toBe(n)
    expect(c.fioNotas).toMatchObject({ y: 47, x: 12 })
    expect(c.notas[0].y).toBe(50)
  })

  it("repete o cabeçalho e conserva a primeira linha de dados com ele", () => {
    const t: BlocoTabela = {
      chave: {}, tipo: "tabela", linhas: Array.from({ length: 5 }, (_, i) => ({
        celulas: [{ blocos: [texto(String(i))], colspan: 1, cabecalho: i === 0 }],
      })), cabecalhos: 1, repetirCabecalho: true, larguraToda: false, preenchimento: 1, antes: 0, depois: 0,
    }
    const r = compor(secao([texto(linha(2)), t], { largura: 22, colunas: 2, altura: 36 }))
    const filas = r.paginas.flatMap(p => p.bandas.flatMap(b => b.colunas.map(c => c.tabela.map(l => [l.indice, l.repetida]))))
    expect(filas).toEqual([[], [[0, false], [1, false], [2, false]], [[0, true], [3, false], [4, false]]])
    expect(r.paginas[1].bandas[0].colunas[0].tabela[0].largura).toBe(3)
  })

  it("no equilíbrio, não parte a tabela que cabe inteira numa coluna", () => {
    const t: BlocoTabela = {
      chave: {}, tipo: "tabela", linhas: Array.from({ length: 5 }, (_, i) => ({
        celulas: [{ blocos: [texto(String(i))], colspan: 1, cabecalho: i === 0 }],
      })), cabecalhos: 1, repetirCabecalho: true, larguraToda: false, preenchimento: 1, antes: 0, depois: 0,
    }
    // Duas linhas de texto e uma tabela de 60 px: equilibrada em duas colunas, a tabela iria metade para cada lado.
    const s = secao([texto(linha(2)), t], { largura: 22, colunas: 2, altura: 200 }, { equilibrar: true })
    const r = compor(s)
    const colunas = r.paginas[0].bandas[0].colunas
    expect(colunas.map(c => c.tabela.map(l => [l.indice, l.repetida]))).toEqual([[], [[0, false], [1, false], [2, false], [3, false], [4, false]]])
    expect(r.paginas[0].bandas[0].equilibrada).toBe(true)
    // Sem equilibrar, a primeira coluna enche antes: o texto e a tabela ficam juntos nela.
    const cheia = compor({ ...s, equilibrar: false }).paginas[0].bandas[0].colunas
    expect(cheia[0].tabela).toHaveLength(5)
    expect(cheia[1]?.tabela ?? []).toHaveLength(0)
  })

  it("põe a célula que desce nas linhas de baixo e não separa essas linhas numa quebra", () => {
    // Linha 1: "x" desce até a linha 2, que só tem a célula da segunda coluna. Três letras em "x" a forçam a crescer.
    const t: BlocoTabela = {
      chave: {}, tipo: "tabela", cabecalhos: 0, repetirCabecalho: false, larguraToda: false, preenchimento: 1, antes: 0, depois: 0,
      linhas: [
        { celulas: [{ blocos: [texto("a")], colspan: 1, cabecalho: false }, { blocos: [texto("b")], colspan: 1, cabecalho: false }] },
        { celulas: [{ blocos: [texto(linha(3))], colspan: 1, rowspan: 2, coluna: 0, cabecalho: false }, { blocos: [texto("c")], colspan: 1, coluna: 1, cabecalho: false }] },
        { celulas: [{ blocos: [texto("d")], colspan: 1, coluna: 1, cabecalho: false }] },
      ],
    }
    const r = compor(secao([texto(linha(2)), t], { altura: 45 }))
    const filas = r.paginas.map(p => p.bandas[0].colunas[0].tabela)
    // 20 de texto + 12 da primeira linha: as duas ligadas (32 de altura) não cabem no resto da página.
    expect(filas.map(f => f.map(l => l.indice))).toEqual([[0], [1, 2]])
    const [l1, l2] = filas[1]
    expect(l1.alcance).toBe(3)
    expect(l1.celulas[0]).toMatchObject({ x: 0, altura: 32 })
    expect(l1.altura + l2.altura).toBe(32)
    expect(l2.celulas[0].x).toBe(l1.celulas[1].x)
  })

  it("contorna a flutuante e põe a régua abaixo da exclusão", () => {
    const figura: Bloco = { tipo: "imagem", chave: {}, src: "", alt: "", largura: 3, altura: 15,
      alinhamento: "esquerda", flutua: "esquerda", antes: 0, depois: 0, margem: 1 }
    const b = texto(linha(3))
    const regua: Bloco = { tipo: "regua", chave: {}, antes: 0, depois: 0 }
    const r = compor(secao([figura, b, regua]))
    expect(porBloco(r, b)[0].map(l => l.linha.x)).toEqual([4, 4, 0])
    expect(r.paginas[0].bandas[0].colunas[0].reguas[0].y).toBe(30)
  })

  it("aumenta a altura só da linha da imagem e reduz a imagem à largura disponível", () => {
    const b = texto("a\n￼\nb", {}, { trechos: [
      { de: 0, ate: 2, fonte: "10px serif" },
      { de: 2, ate: 3, fonte: "10px serif", largura: 20, imagem: { src: "", alt: "", altura: 40 } },
      { de: 3, ate: 5, fonte: "10px serif" },
    ] })
    const r = compor(secao([b], { altura: 100 }))
    expect(porBloco(r, b)[0].map(l => l.altura)).toEqual([10, 24, 10])
    expect(porBloco(r, b)[0][1].linha.pecas[0].largura).toBe(12)
  })

  it("segue o primeiro título da página, troca margens e reinicia em romano", () => {
    const m: Partial<ModeloPagina> = {
      largura: 20, altura: 35, espelhada: true, margens: { cima: 5, baixo: 0, interna: 3, externa: 2 },
      cabecalho: { impar: { direita: "i {capitulo}" }, par: { esquerda: "p {capitulo}" } },
      rodape: { impar: { direita: "{pagina} de {paginas}" }, par: { esquerda: "{pagina} de {paginas}" } },
    }
    const a = secao([texto(linha(3)), texto("Novo", {}, { titulo: { nivel: 1 } }), texto("Outro", {}, { titulo: { nivel: 2 } })], m)
    const b = secao([texto(linha(4))], m, { comeca: "direita", numeracao: { reiniciar: 4, formato: "romano" } })
    const r = compor(a, b)
    expect(r.paginas.map(p => p.rotulo)).toEqual(["1", "2", "iv", "v"])
    expect(r.paginas[0].cabecalho).toHaveLength(0)
    expect(r.paginas[1].cabecalho[0]).toMatchObject({ texto: "p Novo", x: 2, y: 2.5 })
    expect(r.paginas[2].rodape[0]).toMatchObject({ texto: "iv de 4", x: 18 })
    expect(r.paginas[3].cabecalho[0].texto).toBe("p Outro")
  })
})

describe("Livro em capítulos", () => {
  const m: Partial<ModeloPagina> = {
    largura: 20, altura: 35, espelhada: true, margens: { cima: 5, baixo: 0, interna: 3, externa: 2 },
    rodape: { impar: { direita: "{pagina} de {paginas}" }, par: { esquerda: "{pagina} de {paginas}" } },
  }

  it("continua a numeração, o lado e a margem espelhada depois das folhas dos capítulos anteriores", () => {
    const p = new Paginador(fixo, null)
    const r = p.compor({ secoes: [secao([texto(linha(4))], m)], paginasAntes: 3, paginasDoLivro: 9 })
    expect(r.paginas.map(x => [x.numero, x.rotulo])).toEqual([[4, "4"], [5, "5"]])
    // A página 4 é par: o rodapé fica à esquerda e a margem interna à direita.
    expect(r.paginas[0].rodape[0]).toMatchObject({ texto: "4 de 9", x: 2 })
    expect(r.paginas[1].rodape[0]).toMatchObject({ texto: "5 de 9", x: 18 })
  })

  it("um capítulo na página ímpar, depois de um número ímpar de folhas, ganha a folha em branco", () => {
    const r = new Paginador(fixo, null).compor({ secoes: [secao([texto("a")], m, { comeca: "direita" })], paginasAntes: 1 })
    expect(r.paginas.map(x => [x.numero, x.vazia])).toEqual([[2, true], [3, false]])
    expect(r.paginas[1].rodape[0].texto).toBe("3 de 3")
  })

  it("recompor só com o total do livro novo reaproveita as folhas e troca o rodapé", () => {
    const p = new Paginador(fixo, null), s = secao([texto(linha(4))], m)
    const antes = p.compor({ secoes: [s], paginasAntes: 2 })
    const depois = p.recompor({ secoes: [s], paginasAntes: 2, paginasDoLivro: 12 }, antes)
    expect(depois.recompostas).toBe(0)
    expect(depois.paginas.map(x => x.rodape[0].texto)).toEqual(["3 de 12", "4 de 12"])
    // Com outras folhas antes, o lado muda: compõe de novo.
    expect(p.recompor({ secoes: [s], paginasAntes: 3 }, antes).recompostas).toBe(2)
  })
})

describe("Cursor", () => {
  it("leva o toque no branco à direita da última linha ao seu fim e retorna as coordenadas", () => {
    const b = texto("A última\nlinha")
    const r = compor(secao([b]))
    const p = posicaoNoPonto(r, 1, 11, 15, fixo)
    expect(p).toEqual({ chave: b.chave, deslocamento: b.texto.length, afinidade: "anterior" })
    expect(coordenadasDe(r, p!, fixo)).toEqual({ pagina: 1, x: 5, y: 10, altura: 10 })
  })
})

describe("Recomposição", () => {
  it("reaproveita o prefixo e o sufixo depois de uma edição que conserva a altura", () => {
    const blocos = Array.from({ length: 400 }, () => texto("palavra"))
    const s = secao(blocos)
    const p = new Paginador(fixo, null)
    const anterior = p.compor({ secoes: [s] })
    const novos = [...blocos]
    novos[200] = texto("palavras")
    const livro = { secoes: [{ ...s, blocos: novos }] }
    const novo = p.recompor(livro, anterior)
    expect(novo.paginas).toEqual(p.compor(livro).paginas)
    expect(novo.recompostas).toBeLessThanOrEqual(2)
    expect(novo.reaproveitadas).toBeGreaterThan(70)
  })

  it("reaproveita as faixas das páginas enquanto livro, capítulo e total de páginas são iguais", () => {
    const m: Partial<ModeloPagina> = {
      cabecalho: { impar: { direita: "{livro} {capitulo}" }, par: { esquerda: "{livro} {capitulo}" } },
      rodape: { impar: { direita: "{pagina} de {paginas}" }, par: { esquerda: "{pagina} de {paginas}" } },
    }
    const blocos = [texto("Capítulo", {}, { titulo: { nivel: 1 } }), ...Array.from({ length: 12 }, () => texto(linha(5)))]
    const s = secao(blocos, m, { semCabecalhoNaPrimeira: false })
    const paginador = new Paginador(fixo, null)
    const inicial = paginador.compor({ titulo: "Livro", secoes: [s] })
    const editados = [...blocos]
    editados[1] = texto("a\nb\nc\nd\nz")
    const livro = { titulo: "Livro", secoes: [{ ...s, blocos: editados }] }
    const editado = paginador.recompor(livro, inicial)
    expect(editado.paginas.at(-1)).toBe(inicial.paginas.at(-1))
    const renomeado = paginador.recompor({ ...livro, titulo: "Outro livro" }, editado)
    expect(renomeado.paginas.at(-1)?.cabecalho[0].texto).toBe("Outro livro Capítulo")
    editados[0] = texto("Outro", {}, { titulo: { nivel: 1 } })
    const capitulo = paginador.recompor({ ...livro, secoes: [{ ...s, blocos: [...editados] }] }, editado)
    expect(capitulo.paginas.at(-1)?.cabecalho[0].texto).toBe("Livro Outro")
    const maior = paginador.recompor({ ...livro, secoes: [{ ...s, blocos: [...blocos, texto(linha(5))] }] }, inicial)
    expect(maior.paginas[1].rodape[0].texto).toBe(`2 de ${inicial.paginas.length + 1}`)
  })

  it("coincide com a composição completa após 300 edições repetíveis", () => {
    let estado = 58214
    const sortear = (n: number) => { estado = (Math.imul(1664525, estado) + 1013904223) >>> 0; return estado % n }
    const criar = (): BlocoTexto => {
      const n = 1 + sortear(7), modo = sortear(13)
      return texto(linha(n), { depois: sortear(3), viuvas: 2, orfas: 2, manterComProximo: modo === 2 },
        { largo: modo === 0, quebraAntes: modo === 1 ? "coluna" : null })
    }
    let blocos = Array.from({ length: 48 }, criar)
    const s = secao(blocos, { largura: 22, colunas: 2, altura: 80 }, { equilibrar: true })
    const p = new Paginador(fixo, null)
    let anterior = p.compor({ secoes: [s] })
    for (let i = 0; i < 300; i++) {
      blocos = [...blocos]
      const lugar = sortear(blocos.length + 1)
      switch (sortear(4)) {
        case 0: blocos.splice(lugar, 0, criar()); break
        case 1: blocos.splice(lugar, 1); break
        case 2: blocos.splice(lugar, 1, criar()); break
        case 3: {
          const [b] = blocos.splice(lugar, 1)
          if (b) blocos.splice(sortear(blocos.length + 1), 0, b)
          break
        }
      }
      const livro = { secoes: [{ ...s, blocos }] }
      const novo = p.recompor(livro, anterior)
      expect(novo.paginas, `edição ${i}`).toEqual(p.compor(livro).paginas)
      anterior = novo
    }
  })
})
