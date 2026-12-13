import { alturaDaLinha, moverLinha, type CompositorDeTexto } from "./compor-texto"
import { moverTabela } from "./tabelas"
import type { CompositorDeTabelas } from "./tabelas"
import type { Bloco, BlocoImagem, BlocoTexto, ModeloPagina, NotaRodape } from "./modelo"
import type { ColunaPosta, ImagemPosta, LinhaPosta, LinhaTabelaPosta, ReguaPosta, Retangulo } from "./resultado"

export type Cursor = { i: number; de: number; k: number; fezQuebra?: boolean; margem?: number }
export const inicioDe = (i: number): Cursor => ({ i, de: 0, k: 0 })
export type Interrupcao = "fim" | "banda" | "coluna" | "pagina" | "direita" | "cheia"

type NotaComposta = { nota: NotaRodape; altura: number; linhas: LinhaPosta[] }
type Flutuante = { lado: "esquerda" | "direita"; caixa: ImagemPosta; margem: number }
type Fatia = {
  bloco: Bloco
  topo: number
  fim: number
  texto?: LinhaPosta
  imagem?: ImagemPosta
  flutua?: Flutuante
  regua?: ReguaPosta
  tabela?: LinhaTabelaPosta[]
}
type Corte = { cursor: Cursor; fatias: number; notas: number; ocupada: number }
type Opcoes = {
  inicio: Cursor
  blocos: readonly Bloco[]
  ate: number
  largo: boolean
  caixa: Retangulo
  modelo: ModeloPagina
  texto: CompositorDeTexto
  tabelas: CompositorDeTabelas
  /**
   * Altura da coluna inteira, quando a coluna está sendo equilibrada (mais baixa do que a página permite): uma tabela
   * que cabe nessa altura não é partida, e o equilíbrio corta antes ou depois dela.
   */
  tabelaInteiraAte?: number
}
export type ColunaComposta = {
  coluna: ColunaPosta
  cursor: Cursor
  por: Interrupcao
  ocupada: number
  consultouAte: number
}

const EPS = 1e-6
const fimFlutuante = ({ caixa, margem }: Flutuante) => caixa.y + caixa.altura + margem
const antesDe = (b: Exclude<Bloco, { tipo: "quebra" }>) => b.tipo === "texto" ? b.estilo.antes : b.antes
const depoisDe = (b: Exclude<Bloco, { tipo: "quebra" }>) => b.tipo === "texto" ? b.estilo.depois : b.depois

function caixaDaImagem(bloco: BlocoImagem, caixa: Retangulo, y: number, lado = bloco.alinhamento): ImagemPosta {
  const largura = Math.min(caixa.largura, Math.max(0, bloco.largura))
  const altura = bloco.largura > 0 ? bloco.altura * largura / bloco.largura : 0
  const sobra = caixa.largura - largura
  const x = caixa.x + (lado === "centro" ? sobra / 2 : lado === "direita" ? sobra : 0)
  return { bloco, x, y, largura, altura }
}

function faixaDaLinha(bloco: BlocoTexto, caixa: Retangulo, y: number, flutuantes: readonly Flutuante[]) {
  const esquerda = caixa.x + bloco.estilo.esquerda, direita = caixa.x + caixa.largura - bloco.estilo.direita
  const h = bloco.estilo.entrelinha
  for (;;) {
    let x = esquerda, limite = direita, descer = Infinity
    for (const f of flutuantes) {
      if (y + h <= f.caixa.y || y >= fimFlutuante(f)) continue
      if (f.lado === "esquerda") x = Math.max(x, f.caixa.x + f.caixa.largura + f.margem)
      else limite = Math.min(limite, f.caixa.x - f.margem)
      descer = Math.min(descer, fimFlutuante(f))
    }
    if (limite > x || !Number.isFinite(descer)) {
      return { y, x, largura: Math.max(0, limite - x), muda: x !== esquerda || limite !== direita }
    }
    y = descer
  }
}

export function encherColuna(o: Opcoes): ColunaComposta {
  const { caixa, modelo, blocos, texto, tabelas } = o
  const fatias: Fatia[] = [], notas: NotaComposta[] = [], flutuantes: Flutuante[] = []
  const notasVistas = new Set<NotaRodape>()
  let cursor = o.inicio, y = caixa.y, margem = cursor.margem ?? 0, fimFlutuantes = y
  let reserva = 0, consultouAte = cursor.i - 1
  let corte: Corte | undefined
  const altura = (n: number, fim: number) => Math.max(0, fim - caixa.y) + n
  const estado = (): Corte => ({ cursor, fatias: fatias.length, notas: notas.length, ocupada: altura(reserva, Math.max(y, fimFlutuantes)) })
  const sair = (por: Interrupcao, salvo = estado()): ColunaComposta => ({
    por, cursor: salvo.cursor, ocupada: salvo.ocupada, consultouAte,
    coluna: materializar(caixa, modelo, fatias.slice(0, salvo.fatias), notas.slice(0, salvo.notas)),
  })

  while (cursor.i < o.ate) {
    const i = cursor.i, b = blocos[i], primeiro = cursor.k === 0 && cursor.de === 0
    consultouAte = i
    if (!!b.largo !== o.largo) return sair("banda")
    if (primeiro && b.quebraAntes && !cursor.fezQuebra) {
      cursor = { ...cursor, fezQuebra: true, margem }
      return sair(b.quebraAntes)
    }
    if (b.tipo === "quebra") {
      cursor = { ...inicioDe(i + 1), margem }
      return sair(b.de)
    }

    const espaco = primeiro && (fatias.length || cursor.margem !== undefined) ? Math.max(margem, antesDe(b)) : 0
    let topo = y + espaco, proximo = inicioDe(i + 1)
    let f: Fatia
    let fimPermitido = true
    let novas: NotaComposta[] | undefined
    let candidatas: Set<NotaRodape> | undefined
    const acrescentarNotas = ({ bloco, linha }: LinhaPosta) => {
      if (!bloco.notas) return
      for (const [de, nota] of bloco.notas) {
        if (de < linha.de || de >= linha.ate || notasVistas.has(nota) || candidatas?.has(nota)) continue
        candidatas ??= new Set()
        novas ??= []
        candidatas.add(nota)
        novas.push({ nota, ...texto.empilhar(nota.blocos, caixa.x, caixa.largura) })
      }
    }
    if (b.tipo === "texto") {
      const alvo = faixaDaLinha(b, caixa, topo, flutuantes)
      topo = alvo.y
      const larguraPadrao = Math.max(0, caixa.largura - b.estilo.esquerda - b.estilo.direita)
      const linha = texto.linhaEm(b, larguraPadrao, cursor.de, cursor.k, alvo.muda ? { x: 0, largura: alvo.largura } : undefined)
      const h = alturaDaLinha(b, linha)
      const fato = { bloco: b, linha: moverLinha(linha, alvo.x), y: topo, altura: h }
      f = { bloco: b, topo, fim: topo + h, texto: fato }
      if (linha.ate < b.texto.length) {
        proximo = { i, de: linha.ate, k: cursor.k + 1 }
        fimPermitido = !b.estilo.manterJunto && proximo.k >= b.estilo.orfas &&
          texto.temLinhasRestantes(b, larguraPadrao, proximo.de, proximo.k, b.estilo.viuvas)
      } else if (b.estilo.manterComProximo && i + 1 < o.ate) fimPermitido = false
      acrescentarNotas(fato)
    } else if (b.tipo === "tabela") {
      topo = Math.max(topo, fimFlutuantes)
      const linhas = tabelas.linhas(b, caixa.largura)
      const n = Math.min(linhas.length, Math.max(0, b.cabecalhos))
      const linha = cursor.k
      const inteira = linha === 0 && o.tabelaInteiraAte !== undefined &&
        linhas.reduce((total, fila) => total + fila.altura, 0) <= o.tabelaInteiraAte + EPS
      let ate = inteira ? linhas.length : linha === 0 ? Math.min(linhas.length, n + 1) : linha + 1
      // Linhas ligadas por uma célula que desce (rowspan) vão juntas para a mesma coluna.
      for (let k = linha; k < ate; k++) ate = Math.min(linhas.length, Math.max(ate, linhas[k].alcance))
      const repetidas = linha && b.repetirCabecalho && !fatias.length ? linhas.slice(0, n) : []
      const postas: LinhaTabelaPosta[] = []
      let fim = topo
      for (const fila of [...repetidas, ...linhas.slice(linha, ate)]) {
        postas.push(moverTabela(fila, caixa.x, fim, fila.indice < linha))
        fim += fila.altura
      }
      for (const fila of postas) if (!fila.repetida) {
        for (const celula of fila.celulas) for (const linha of celula.linhas) acrescentarNotas(linha)
      }
      if (ate < linhas.length) proximo = { i, de: 0, k: ate }
      f = { bloco: b, topo, fim, tabela: postas }
    } else if (b.tipo === "imagem") {
      // Objetos de bloco passam por baixo das exclusões. Uma nova flutuante também espera a anterior.
      topo = Math.max(topo, fimFlutuantes)
      const imagem = caixaDaImagem(b, caixa, topo, b.flutua ?? b.alinhamento)
      const flutua = b.flutua ? { caixa: imagem, lado: b.flutua, margem: b.margem } : undefined
      f = { bloco: b, topo, fim: flutua ? topo : topo + imagem.altura, imagem, flutua }
    } else {
      topo = Math.max(topo, fimFlutuantes)
      const regua = { bloco: b, x: caixa.x, y: topo, largura: caixa.largura, altura: 1 }
      f = { bloco: b, topo, fim: topo + regua.altura, regua }
    }
    const reservaNova = novas ? novas.reduce((total, nota) => total + nota.altura, reserva) +
      (!notas.length ? modelo.notas.antes + modelo.notas.fio : 0) : reserva
    const fimNovo = f.flutua ? fimFlutuante(f.flutua) : fimFlutuantes
    if (fatias.length && altura(reservaNova, Math.max(f.fim, fimNovo)) > caixa.altura + EPS) {
      return sair("cheia", corte)
    }
    fatias.push(f)
    if (novas) for (const nota of novas) { notasVistas.add(nota.nota); notas.push(nota) }
    reserva = reservaNova
    if (f.flutua) { flutuantes.push(f.flutua); fimFlutuantes = fimNovo }
    y = f.fim
    margem = proximo.i === i ? 0 : depoisDe(b)
    cursor = proximo
    const proximoBloco = blocos[proximo.i]
    if (b.moldura?.manterJunto && b.moldura.id === proximoBloco?.moldura?.id && proximo.i < o.ate) fimPermitido = false
    if (fimPermitido) corte = estado()
  }
  return sair("fim")
}

function materializar(caixa: Retangulo, modelo: ModeloPagina, fatias: readonly Fatia[], notas: readonly NotaComposta[]): ColunaPosta {
  const c: ColunaPosta = { ...caixa, linhas: [], imagens: [], reguas: [], tabela: [], molduras: [], marcadores: [], notas: [] }
  let moldura: ColunaPosta["molduras"][number] | undefined, fim = caixa.y
  const vistos = new Set<Bloco>()
  for (const f of fatias) {
    const inferior = Math.max(f.fim, f.imagem ? f.imagem.y + f.imagem.altura : f.fim)
    fim = Math.max(fim, inferior)
    if (f.texto) {
      c.linhas.push(f.texto)
      const { bloco, linha, y, altura } = f.texto
      if (bloco.marcador && linha.k === 0 && !vistos.has(bloco)) {
        c.marcadores.push({ ...bloco.marcador, x: linha.x, y, altura })
        vistos.add(bloco)
      }
    }
    if (f.imagem) c.imagens.push(f.imagem)
    if (f.regua) c.reguas.push(f.regua)
    if (f.tabela) c.tabela.push(...f.tabela)
    if (!f.bloco.moldura) moldura = undefined
    else if (moldura?.moldura.id === f.bloco.moldura.id) moldura.altura = Math.max(moldura.altura, inferior - moldura.y)
    else {
      moldura = { ...caixa, y: f.topo, altura: inferior - f.topo, moldura: f.bloco.moldura }
      c.molduras.push(moldura)
    }
  }
  if (notas.length) {
    const { antes, fio, corFio } = modelo.notas
    const altura = notas.reduce((total, nota) => total + nota.altura, antes + fio)
    let y = Math.max(fim, caixa.y + caixa.altura - altura)
    c.fioNotas = { x: caixa.x, y, largura: caixa.largura / 3, altura: fio, cor: corFio }
    y += fio + antes
    for (const nota of notas) {
      const linhas = nota.linhas.map(l => ({ ...l, y: l.y + y }))
      c.notas.push({ nota: nota.nota, x: caixa.x, y, largura: caixa.largura, altura: nota.altura, linhas })
      for (const l of linhas) if (l.bloco.marcador && l.linha.k === 0) c.marcadores.push({ ...l.bloco.marcador, x: l.linha.x, y: l.y, altura: l.altura })
      y += nota.altura
    }
  }
  return c
}
