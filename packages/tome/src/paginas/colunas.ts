import { alturaDaLinha, moverLinha, type CompositorDeTexto } from "./compor-texto"
import { moverTabela } from "./tabelas"
import type { CompositorDeTabelas } from "./tabelas"
import { caixaGirada } from "../nucleo/imagens"
import { mm } from "./medir"
import type { Bloco, BlocoImagem, BlocoQuadro, BlocoTexto, ModeloPagina, NotaRodape } from "./modelo"
import type { ColunaPosta, ImagemPosta, LinhaPosta, LinhaTabelaPosta, QuadroPosto, ReguaPosta, Retangulo } from "./resultado"

export type Cursor = { i: number; de: number; k: number; fezQuebra?: boolean; margem?: number }
export const inicioDe = (i: number): Cursor => ({ i, de: 0, k: 0 })
export type Interrupcao = "fim" | "banda" | "coluna" | "pagina" | "direita" | "cheia"

type NotaComposta = { nota: NotaRodape; altura: number; linhas: LinhaPosta[] }
/**
 * Um lugar da folha que o texto contorna. `lado`: de que lado da coluna o objeto fica (o texto corre do outro);
 * `livre`: o texto corre do lado que tiver mais espaço; `bloqueia`: o texto para em cima e continua embaixo.
 */
export type Exclusao = { lado: "esquerda" | "direita" | "livre" | "bloqueia"; caixa: Retangulo; margem: number }
type Flutuante = Exclusao
type Fatia = {
  bloco: Bloco
  topo: number
  fim: number
  texto?: LinhaPosta
  imagem?: ImagemPosta
  quadro?: QuadroPosto
  /** O objeto não ocupa lugar no fluxo (atrás ou na frente do texto, ou com posição livre na página). */
  solto?: boolean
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
  /** Os lugares da folha que o texto contorna desde o começo da coluna (os objetos com posição livre na página). */
  exclusoes?: readonly Exclusao[]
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

/** Ao lado de um objeto que o texto contorna pelo lado com mais espaço, uma faixa mais estreita que isto fica vazia. */
const MINIMO_AO_LADO = mm(12)

/** O tamanho do objeto na folha: o da caixa girada da imagem, ou o da caixa de texto; maior que a coluna, encolhe. */
function tamanhoDoObjeto(bloco: BlocoImagem | BlocoQuadro, caixa: Retangulo, solto: boolean) {
  if (bloco.tipo === "quadro") {
    const largura = solto ? bloco.largura : Math.min(caixa.largura, bloco.largura)
    return { largura, altura: 0, quadro: { largura, altura: 0 } }
  }
  const giro = bloco.visual?.giro ?? 0
  const girada = giro ? caixaGirada(bloco.largura, bloco.altura, giro) : { largura: bloco.largura, altura: bloco.altura }
  const escala = girada.largura > 0 ? solto ? 1 : Math.min(1, caixa.largura / girada.largura) : 0
  return { largura: girada.largura * escala, altura: girada.altura * escala, quadro: { largura: bloco.largura * escala, altura: bloco.altura * escala } }
}

function faixaDaLinha(bloco: BlocoTexto, caixa: Retangulo, y: number, flutuantes: readonly Flutuante[]) {
  const esquerda = caixa.x + bloco.estilo.esquerda, direita = caixa.x + caixa.largura - bloco.estilo.direita
  const h = bloco.estilo.entrelinha
  for (;;) {
    let x = esquerda, limite = direita, descer = Infinity, minimo = 0
    for (const f of flutuantes) {
      const inicio = f.caixa.x - f.margem, fim = f.caixa.x + f.caixa.largura + f.margem
      // Um objeto em outra coluna (posição livre na página) não estreita esta.
      if (y + h <= f.caixa.y - (f.lado === "esquerda" || f.lado === "direita" ? 0 : f.margem) || y >= fimFlutuante(f) || fim <= x || inicio >= limite) continue
      let lado = f.lado
      if (lado === "livre") { lado = inicio - x >= limite - fim ? "direita" : "esquerda"; minimo = MINIMO_AO_LADO }
      if (lado === "esquerda") x = Math.max(x, fim)
      else if (lado === "direita") limite = Math.min(limite, inicio)
      else limite = x
      descer = Math.min(descer, fimFlutuante(f))
    }
    if (limite - x > minimo || !Number.isFinite(descer)) {
      return { y, x, largura: Math.max(0, limite - x), muda: x !== esquerda || limite !== direita }
    }
    y = descer
  }
}

export function encherColuna(o: Opcoes): ColunaComposta {
  const { caixa, modelo, blocos, texto, tabelas } = o
  const fatias: Fatia[] = [], notas: NotaComposta[] = [], flutuantes: Flutuante[] = [...o.exclusoes ?? []]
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
    } else if (b.tipo === "imagem" || b.tipo === "quadro") {
      const volta = b.volta ?? (b.flutua ? "quadrado" : "linha")
      const solto = !!b.livre || volta === "atras" || volta === "frente"
      const tamanho = tamanhoDoObjeto(b, caixa, !!b.livre)
      let altura = tamanho.altura, linhasDoQuadro: LinhaPosta[] = []
      if (b.tipo === "quadro") {
        // O texto da caixa é composto na largura dela, sem quebras de coluna; a caixa cresce com ele.
        const dentro = texto.empilhar(b.blocos, 0, Math.max(1, tamanho.largura - 2 * b.preenchimento))
        altura = Math.max(b.altura ?? 0, dentro.altura + 2 * b.preenchimento)
        linhasDoQuadro = dentro.linhas
      }
      // Objetos no fluxo passam por baixo das exclusões. Uma nova flutuante também espera a anterior.
      if (!b.livre) topo = Math.max(topo, fimFlutuantes)
      const lado = b.flutua ?? b.alinhamento
      const sobra = caixa.largura - tamanho.largura
      const ret: Retangulo = b.livre ? { x: b.livre.x, y: b.livre.y, largura: tamanho.largura, altura }
        : { x: caixa.x + (lado === "centro" ? sobra / 2 : lado === "direita" ? sobra : 0), y: topo, largura: tamanho.largura, altura }
      const flutua: Flutuante | undefined = !b.livre && volta === "quadrado"
        ? { caixa: ret, lado: b.flutua ?? (b.alinhamento === "centro" ? "livre" : b.alinhamento), margem: b.margem } : undefined
      f = { bloco: b, topo: solto && b.livre ? y : topo, fim: solto ? y : flutua ? topo : topo + altura, flutua, solto }
      if (b.tipo === "imagem") f.imagem = { ...ret, bloco: b, quadro: tamanho.quadro }
      else f.quadro = { ...ret, bloco: b, linhas: linhasDoQuadro.map(l => ({ ...l, linha: moverLinha(l.linha, ret.x + b.preenchimento), y: l.y + ret.y + b.preenchimento })) }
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
    // O texto ao lado de uma flutuante começa rente ao alto dela: o espaço depois dela vale embaixo (na exclusão).
    if (!f.solto) margem = proximo.i === i || f.flutua ? 0 : depoisDe(b)
    cursor = proximo
    const proximoBloco = blocos[proximo.i]
    if (b.moldura?.manterJunto && b.moldura.id === proximoBloco?.moldura?.id && proximo.i < o.ate) fimPermitido = false
    if (fimPermitido) corte = estado()
  }
  return sair("fim")
}

function materializar(caixa: Retangulo, modelo: ModeloPagina, fatias: readonly Fatia[], notas: readonly NotaComposta[]): ColunaPosta {
  const c: ColunaPosta = { ...caixa, linhas: [], imagens: [], quadros: [], reguas: [], tabela: [], molduras: [], marcadores: [], notas: [] }
  let moldura: ColunaPosta["molduras"][number] | undefined, fim = caixa.y
  const vistos = new Set<Bloco>()
  for (const f of fatias) {
    const objeto = f.imagem ?? f.quadro
    const inferior = Math.max(f.fim, objeto && !f.solto ? objeto.y + objeto.altura : f.fim)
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
    if (f.quadro) c.quadros.push(f.quadro)
    if (f.regua) c.reguas.push(f.regua)
    if (f.tabela) c.tabela.push(...f.tabela)
    if (f.solto) continue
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
