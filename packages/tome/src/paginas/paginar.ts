import { encherColuna, inicioDe, type Cursor, type Exclusao, type Interrupcao } from "./colunas"
import { CompositorDeTexto } from "./compor-texto"
import { hifenizadorPt, type Hifenizador } from "./hifenizar"
import { mm, type Medidor } from "./medir"
import type { Bloco, Faixas, Livro, ModeloPagina, Numeracao, Secao } from "./modelo"
import type { BandaPosta, ColunaPosta, FaixaPosta, Pagina, Retangulo } from "./resultado"
import { CompositorDeTabelas } from "./tabelas"

type Plano = { faixas: { secao: Secao; de: number; ate: number }[]; blocos: Bloco[] }
type Entrada = { secao: number; cursor: Cursor; direita?: boolean }
type PaginaBruta = {
  entrada: Entrada
  proxima: Entrada
  bandas: BandaPosta[]
  vazia: boolean
  primeira: boolean
  consultouAte: number
  titulos: string[]
}
type BandaComposta = {
  banda: BandaPosta
  cursor: Cursor
  altura: number
  por: Interrupcao
  consultouAte: number
}
export type Composicao = {
  paginas: Pagina[]
  /** Páginas do corpo recompostas e reaproveitadas. Cabeçalhos dependem também da contagem final. */
  recompostas: number
  reaproveitadas: number
}
type Memoria = { plano: Plano; brutas: PaginaBruta[]; titulo: string; total: string; antes: number; capitulos: string[] }

const ENTRE_SECOES = mm(3)

/**
 * Os objetos com posição livre na página que o texto contorna. Eles valem para a página toda (também para o texto
 * antes do parágrafo deles e para as outras colunas), por isso a página é composta de novo sabendo onde estão.
 */
function exclusoesDaPagina(bandas: readonly BandaPosta[]): Exclusao[] {
  const out: Exclusao[] = []
  for (const banda of bandas) for (const coluna of banda.colunas) {
    for (const o of [...coluna.imagens, ...coluna.quadros]) {
      const { livre, volta, margem } = o.bloco
      if (!livre || (volta !== "quadrado" && volta !== "acima-abaixo")) continue
      out.push({ lado: volta === "quadrado" ? "livre" : "bloqueia", margem, caixa: { x: o.x, y: o.y, largura: o.largura, altura: o.altura } })
    }
  }
  return out
}
const mesmasExclusoes = (a: readonly Exclusao[], b: readonly Exclusao[]) => a.length === b.length &&
  a.every((e, i) => e.lado === b[i].lado && e.margem === b[i].margem && e.caixa.x === b[i].caixa.x && e.caixa.y === b[i].caixa.y &&
    e.caixa.largura === b[i].caixa.largura && e.caixa.altura === b[i].caixa.altura)

function preparar(livro: Livro): Plano {
  if (livro.secoes.length === 1) {
    const [secao] = livro.secoes
    const blocos = secao.blocos.slice()
    return { faixas: [{ secao, de: 0, ate: blocos.length }], blocos }
  }
  const blocos: Bloco[] = []
  const faixas = livro.secoes.map(secao => {
    const de = blocos.length
    for (const bloco of secao.blocos) blocos.push(bloco)
    return { secao, de, ate: blocos.length }
  })
  return { faixas, blocos }
}

function larguraDaPagina(modelo: ModeloPagina, numero: number) {
  const { externa, interna } = modelo.margens
  return {
    x: modelo.espelhada && numero % 2 === 0 ? externa : interna,
    largura: Math.max(0, modelo.largura - interna - externa),
  }
}
const comparaCursor = (a: Cursor, b: Cursor) => a.i - b.i || a.k - b.k || a.de - b.de
const mesmaEntrada = (a: Entrada, b: Entrada) =>
  a.secao === b.secao && a.direita === b.direita && comparaCursor(a.cursor, b.cursor) === 0 &&
  a.cursor.fezQuebra === b.cursor.fezQuebra && a.cursor.margem === b.cursor.margem

export class Paginador {
  private texto: CompositorDeTexto
  private tabelas: CompositorDeTabelas
  private memorias = new WeakMap<Composicao, Memoria>()
  /** As exclusões da página que está sendo composta (`exclusoesDaPagina`). */
  private exclusoes: readonly Exclusao[] = []

  constructor(medidor: Medidor, hifenizador: Hifenizador | null = hifenizadorPt()) {
    this.texto = new CompositorDeTexto(medidor, hifenizador)
    this.tabelas = new CompositorDeTabelas(this.texto, medidor)
  }

  compor(livro: Livro): Composicao {
    return this.gerar(livro, preparar(livro))
  }

  recompor(livro: Livro, anterior: Composicao): Composicao {
    const plano = preparar(livro), memoria = this.memorias.get(anterior)
    if (!memoria || !mesmasSecoes(plano, memoria.plano) || memoria.antes !== antesDe(livro)) return this.gerar(livro, plano)
    const novos = plano.blocos, velhos = memoria.plano.blocos
    let de = 0, sufixo = 0
    while (de < novos.length && de < velhos.length && novos[de] === velhos[de]) de++
    // Uma passagem de bloco entre seções muda a largura e as quebras, mesmo com a mesma sequência de nós.
    for (let s = 1; s < plano.faixas.length; s++) {
      const a = plano.faixas[s].de, b = memoria.plano.faixas[s].de
      if (a !== b) de = Math.min(de, a, b)
    }
    while (sufixo < novos.length - de && sufixo < velhos.length - de &&
      novos[novos.length - 1 - sufixo] === velhos[velhos.length - 1 - sufixo]) sufixo++
    if (de === novos.length && de === velhos.length) {
      return this.concluir(livro, plano, memoria.brutas, 0, anterior)
    }

    // O corte pode ter consultado uma fatia que acabou na página seguinte. A dependência inclui essa consulta.
    let inicio = memoria.brutas.findIndex(p => p.consultouAte >= de || p.proxima.cursor.i >= de)
    if (inicio < 0) inicio = Math.max(0, memoria.brutas.length - 1)
    const delta = novos.length - velhos.length
    const corteVelho = velhos.length - sufixo, corteNovo = novos.length - sufixo
    const secoesNoSufixoIguais = plano.faixas.every((a, s) => {
      const b = memoria.plano.faixas[s]
      return Math.max(corteNovo, a.de) === Math.max(corteNovo, b.de + delta) &&
        Math.max(corteNovo, a.ate) === Math.max(corteNovo, b.ate + delta)
    })
    return this.gerar(livro, plano, inicio ? memoria.brutas.slice(0, inicio) : [], (entrada, indice) => {
      const candidata = memoria.brutas[indice]
      if (!candidata || !secoesNoSufixoIguais || entrada.cursor.i < corteNovo ||
        candidata.entrada.cursor.i < corteVelho || candidata.bandas.some(banda => banda.equilibrada)) return null
      if (!mesmaEntrada(delta ? moverEntrada(candidata.entrada, delta) : candidata.entrada, entrada)) return null
      const resto = memoria.brutas.slice(indice)
      if (!delta) return resto
      return resto.map(p => ({
        ...p, entrada: moverEntrada(p.entrada, delta), proxima: moverEntrada(p.proxima, delta),
        consultouAte: p.consultouAte + delta,
      }))
    }, anterior)
  }

  private gerar(livro: Livro, plano: Plano, prefixo: PaginaBruta[] = [],
    aproveitar?: (entrada: Entrada, indice: number) => PaginaBruta[] | null, anterior?: Composicao): Composicao {
    const brutas = [...prefixo]
    let entrada: Entrada = prefixo.at(-1)?.proxima ?? { secao: 0, cursor: inicioDe(0) }
    let recompostas = 0
    while (entrada.secao < plano.faixas.length) {
      const resto = aproveitar?.(entrada, brutas.length)
      if (resto) { brutas.push(...resto); break }
      const pagina = this.pagina(plano, entrada, antesDe(livro) + brutas.length + 1)
      brutas.push(pagina)
      recompostas++
      entrada = pagina.proxima
    }
    return this.concluir(livro, plano, brutas, recompostas, anterior)
  }

  private banda(plano: Plano, cursorInicial: Cursor, ate: number, modelo: ModeloPagina,
    caixa: Retangulo, largo: boolean, tabelaInteiraAte?: number): BandaComposta {
    const n = largo ? 1 : Math.max(1, Math.floor(modelo.colunas))
    const vao = n > 1 ? Math.min(modelo.vao, caixa.largura / (n - 1)) : 0
    const largura = (caixa.largura - (n - 1) * vao) / n
    const colunas: ColunaPosta[] = []
    let cursor = cursorInicial, por: Interrupcao = "cheia", altura = 0, consultouAte = cursor.i - 1
    for (let i = 0; i < n; i++) {
      const retangulo = { ...caixa, x: caixa.x + (largura + vao) * i, largura }
      const col = encherColuna({ inicio: cursor, ate, largo, caixa: retangulo, modelo, blocos: plano.blocos,
        texto: this.texto, tabelas: this.tabelas, tabelaInteiraAte, exclusoes: this.exclusoes })
      colunas.push(col.coluna)
      consultouAte = Math.max(consultouAte, col.consultouAte)
      altura = Math.max(altura, col.ocupada)
      cursor = col.cursor
      por = col.por
      if (por !== "cheia" && por !== "coluna") break
      if (cursor.i >= ate) { por = "fim"; break }
    }
    return { banda: { colunas, equilibrada: false, fio: n > 1 ? modelo.linhaEntreColunas : null },
      cursor, por, altura, consultouAte }
  }

  private equilibrar(plano: Plano, cursor: Cursor, ate: number, modelo: ModeloPagina, caixa: Retangulo,
    melhor: BandaComposta): BandaComposta {
    const alvo = melhor.cursor
    let min = 0, max = caixa.altura
    let consultou = melhor.consultouAte
    // Como no Word, o equilíbrio corta entre os blocos: uma tabela que cabe numa coluna inteira não se parte.
    const inteira = caixa.altura
    // Tentativas que transbordam a primeira fatia ainda avançam o cursor, mas não cabem no intervalo.
    for (let i = 0; i < 20 && max - min > 0.01; i++) {
      const altura = (min + max) / 2
      const prova = this.banda(plano, cursor, ate, modelo, { ...caixa, altura }, false, inteira)
      consultou = Math.max(consultou, prova.consultouAte)
      if (comparaCursor(prova.cursor, alvo) >= 0 && prova.altura <= altura + 1e-6) {
        max = altura
        melhor = prova
      } else min = altura
    }
    // A menor altura exata obtida pelo empilhamento evita deslocar o bloco largo por um erro de arredondamento.
    const exata = this.banda(plano, cursor, ate, modelo, { ...caixa, altura: melhor.altura }, false, inteira)
    if (comparaCursor(exata.cursor, alvo) >= 0 && exata.altura <= melhor.altura + 1e-6) melhor = exata
    return { ...melhor, consultouAte: Math.max(consultou, exata.consultouAte), banda: { ...melhor.banda, equilibrada: true } }
  }

  private pagina(plano: Plano, entrada: Entrada, numero: number): PaginaBruta {
    this.exclusoes = []
    let pagina = this.comporPagina(plano, entrada, numero)
    // Poucas voltas: o texto que desvia pode levar o parágrafo do objeto para a página seguinte, e aí o objeto sai.
    for (let i = 0; i < 3; i++) {
      const achadas = exclusoesDaPagina(pagina.bandas)
      if (mesmasExclusoes(achadas, this.exclusoes)) break
      this.exclusoes = achadas
      pagina = this.comporPagina(plano, entrada, numero)
    }
    this.exclusoes = []
    return pagina
  }

  private comporPagina(plano: Plano, entrada: Entrada, numero: number): PaginaBruta {
    const original = plano.faixas[entrada.secao]
    const primeira = entrada.cursor.i === original.de && entrada.cursor.k === 0 && !entrada.cursor.fezQuebra
    if ((entrada.direita || primeira && original.secao.comeca === "direita") && numero % 2 === 0) {
      return { entrada, proxima: entrada, bandas: [], titulos: [], vazia: true, primeira, consultouAte: entrada.cursor.i - 1 }
    }
    let y = original.secao.modelo.margens.cima, cursor = entrada.cursor, s = entrada.secao
    let consultouAte = cursor.i - 1
    const bandas: BandaPosta[] = [], titulos: string[] = []
    const fechar = (proxima: Entrada): PaginaBruta => ({ entrada, proxima, bandas, titulos,
      vazia: false, primeira, consultouAte })
    while (s < plano.faixas.length) {
      const { secao, ate } = plano.faixas[s], modelo = secao.modelo
      const limite = modelo.altura - modelo.margens.baixo
      if (cursor.i >= ate) {
        const posterior = plano.faixas[++s]
        if (!posterior) return fechar({ secao: s, cursor: inicioDe(ate) })
        const outro = posterior.secao.modelo
        cursor = inicioDe(posterior.de)
        if (posterior.secao.comeca !== "continua" || outro.largura !== modelo.largura ||
          outro.altura !== modelo.altura || y >= outro.altura - outro.margens.baixo) return fechar({ secao: s, cursor })
        // Uma seção que emenda na mesma página (outras colunas) fica separada da de cima por um respiro.
        y = Math.max(bandas.length ? y + ENTRE_SECOES : y, outro.margens.cima)
        if (y >= outro.altura - outro.margens.baixo) return fechar({ secao: s, cursor })
        continue
      }
      if (bandas.length && y >= limite) return fechar({ secao: s, cursor })
      const largo = !!plano.blocos[cursor.i].largo
      const caixa = { ...larguraDaPagina(modelo, numero), y, altura: Math.max(0, limite - y) }
      let b = this.banda(plano, cursor, ate, modelo, caixa, largo)
      const terminou = b.por === "banda" || b.por === "fim"
      consultouAte = Math.max(consultouAte, b.consultouAte)
      if (!largo && modelo.colunas > 1 && (b.por === "banda" || b.por === "fim" && secao.equilibrar)) {
        b = this.equilibrar(plano, cursor, ate, modelo, caixa, b)
        consultouAte = Math.max(consultouAte, b.consultouAte)
      } else if (terminou && b.altura < caixa.altura &&
        (largo || b.por === "banda" || plano.faixas[s + 1]?.secao.comeca === "continua")) {
        const ajustada = this.banda(plano, cursor, ate, modelo, { ...caixa, altura: b.altura }, largo)
        if (comparaCursor(ajustada.cursor, b.cursor) >= 0) b = ajustada
        consultouAte = Math.max(consultouAte, ajustada.consultouAte)
      }
      if (b.altura || comparaCursor(b.cursor, cursor) !== 0 && terminou) {
        bandas.push(b.banda)
        for (const coluna of b.banda.colunas) for (const { bloco, linha } of coluna.linhas) {
          if (bloco.titulo && linha.k === 0) titulos.push(bloco.texto)
        }
      }
      cursor = b.cursor
      y += b.altura
      if (!terminou && cursor.i < ate) {
        return fechar({ secao: s, cursor, ...(b.por === "direita" ? { direita: true } : {}) })
      }
    }
    return fechar({ secao: s, cursor })
  }

  private concluir(livro: Livro, plano: Plano, brutas: PaginaBruta[], recompostas: number, anterior?: Composicao): Composicao {
    const antes = antesDe(livro)
    let ultimaSecao = -1, numero = antes, capitulo = ""
    const memoria = anterior && this.memorias.get(anterior)
    const titulo = livro.titulo ?? ""
    const total = String(livro.paginasDoLivro ?? antes + brutas.length)
    const mesmoLivro = memoria?.titulo === titulo && memoria.total === total && memoria.brutas.length === brutas.length
    const capitulos: string[] = []
    const paginas = brutas.map((p, indice): Pagina => {
      const { secao } = plano.faixas[p.entrada.secao], modelo = secao.modelo
      const fisico = antes + indice + 1
      const lado = fisico % 2 ? "impar" : "par"
      if (p.vazia) {
        numero++
        return { numero: fisico, rotulo: "", modelo, vazia: true, bandas: [], cabecalho: [], rodape: [] }
      }
      if (p.entrada.secao !== ultimaSecao) {
        numero = secao.numeracao?.reiniciar ?? numero + 1
        capitulo = secao.titulo ?? capitulo
        ultimaSecao = p.entrada.secao
      } else numero++
      const rotulo = formatarNumero(numero, secao.numeracao)
      const capituloNaPagina = p.titulos[0] ?? capitulo
      capitulo = p.titulos.at(-1) ?? capitulo
      const pronta = anterior?.paginas[indice]
      const mesmoCorpo = pronta?.bandas === p.bandas && pronta.modelo === modelo && pronta.rotulo === rotulo
      if (!modelo.cabecalho && !modelo.rodape) {
        if (mesmoCorpo) return pronta
        return { numero: fisico, rotulo, modelo, vazia: false, bandas: p.bandas, cabecalho: [], rodape: [] }
      }
      capitulos[indice] = capituloNaPagina
      // Uma página reaproveitada também mantém as faixas se os valores dos seus campos são os mesmos.
      if (mesmoCorpo && mesmoLivro && memoria.brutas[indice] === p && memoria.capitulos[indice] === capituloNaPagina) return pronta
      const valores: Record<string, string> = {
        livro: titulo, capitulo: capituloNaPagina, pagina: rotulo, paginas: total,
      }
      const cabecalho = p.primeira && secao.semCabecalhoNaPrimeira ? [] :
        montarFaixa(modelo.cabecalho?.[lado], modelo.fonteCabecalho, modelo, fisico, modelo.margens.cima / 2, valores)
      const rodape = montarFaixa(modelo.rodape?.[lado], modelo.fonteRodape, modelo, fisico, modelo.altura - modelo.margens.baixo / 2, valores)
      return { numero: fisico, rotulo, modelo, vazia: false, bandas: p.bandas, cabecalho, rodape }
    })
    const resultado = { paginas, recompostas, reaproveitadas: brutas.length - recompostas }
    this.memorias.set(resultado, { plano, brutas, titulo, total, antes, capitulos })
    return resultado
  }
}

/** As folhas antes deste documento no livro: um inteiro de 0 em diante. */
const antesDe = (livro: Livro) => Number.isSafeInteger(livro.paginasAntes) && livro.paginasAntes! > 0 ? livro.paginasAntes! : 0

const moverEntrada = (e: Entrada, delta: number): Entrada => ({ ...e, cursor: { ...e.cursor, i: e.cursor.i + delta } })
function mesmasSecoes(a: Plano, b: Plano): boolean {
  return a.faixas.length === b.faixas.length && a.faixas.every(({ secao: s }, i) => {
    const outra = b.faixas[i].secao
    return s.chave === outra.chave && s.modelo === outra.modelo && s.comeca === outra.comeca &&
      s.titulo === outra.titulo && s.semCabecalhoNaPrimeira === outra.semCabecalhoNaPrimeira &&
      s.equilibrar === outra.equilibrar && s.numeracao?.formato === outra.numeracao?.formato &&
      s.numeracao?.reiniciar === outra.numeracao?.reiniciar
  })
}

const ROMANOS = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
  [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const

function formatarNumero(n: number, numeracao?: Numeracao | null): string {
  if (!numeracao || numeracao.formato === "arabico" || !Number.isSafeInteger(n) || n < 1 || n > 3999) return String(n)
  let texto = ""
  for (const [valor, letra] of ROMANOS) {
    texto += letra.repeat(Math.floor(n / valor))
    n %= valor
  }
  return numeracao.formato === "romano" ? texto.toLowerCase() : texto
}

function montarFaixa(faixas: Faixas | undefined, fonte: string, modelo: ModeloPagina, numero: number, y: number,
  valores: Record<string, string>): FaixaPosta[] {
  if (!faixas) return []
  const { x, largura } = larguraDaPagina(modelo, numero)
  return (["esquerda", "centro", "direita"] as const).flatMap(alinhamento => {
    const texto = faixas[alinhamento]?.replace(/\{(livro|capitulo|pagina|paginas)\}/g, (_, chave: string) => valores[chave])
    if (!texto) return []
    return [{ texto, fonte, x: x + (alinhamento === "centro" ? largura / 2 : alinhamento === "direita" ? largura : 0),
      y, alinhamento }]
  })
}
