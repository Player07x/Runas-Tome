import { Decoration } from "prosemirror-view"
import type { Node } from "prosemirror-model"
import { alturaDaImagem } from "../paginas/compor-texto"
import { tamanhoDaFonte } from "../paginas/medir"
import { desenharQuadro, detalhesDoQuadro } from "../paginas/objetos"
import { vestirCelula } from "../paginas/pintar"
import { aparenciaDaCelula, type TonsDaTabela } from "../paginas/tabelas"
import { linhasDaPagina, type FaixaPosta, type ImagemPosta, type LinhaPosta, type Pagina, type Retangulo } from "../paginas/resultado"
import type { Peca } from "../paginas/linhas"
import type { Composicao } from "../paginas/paginar"

export const VAO = 16
/**
 * `ocupa`: o bloco tem a largura do objeto (o parágrafo da célula ocupa a célula; o sumário, a tabela dele), para o
 * clique e o realce da seleção.
 */
type Parte = { linhas: LinhaPosta[]; objeto?: Retangulo; imagem?: ImagemPosta; ocupa?: boolean }
/**
 * `x`: onde a folha começa no palco. O palco tem a largura da folha mais larga, e cada folha fica no meio dele: uma
 * seção em retrato entre páginas em paisagem fica centralizada (regra 9 do AGENTS.md). Tudo da página (linhas,
 * objetos, cliques) está em px da folha; somar `x` dá o px do palco.
 */
export type Folha = { pagina: Pagina; topo: number; x: number; base: number; partes: Map<Node, Parte>; fundo: string }
type PartePosta = Parte & { folha: Folha }
export type Caixa = { topo: number; esquerda: number; altura: number; largura?: number; partes: PartePosta[] }
type Mudancas = { folhas: Folha[]; caixas: Caixas; mudaram: Set<Node>; redesenhar: Set<Node>; altura: number }
const PARTES_DO_INDICE = 64

/** Compartilha os mapas intactos entre transações, sem copiar o índice inteiro a cada tecla. */
class Caixas {
  private chaves: { particoes: WeakMap<Node, number>; proxima: number }
  private mapas: Map<Node, Caixa>[]

  constructor(anterior?: Caixas) {
    this.chaves = anterior?.chaves ?? { particoes: new WeakMap(), proxima: 0 }
    this.mapas = anterior ? anterior.mapas.slice() : Array.from({ length: PARTES_DO_INDICE }, () => new Map())
  }

  get(no: Node): Caixa | undefined {
    const i = this.chaves.particoes.get(no)
    return i === undefined ? undefined : this.mapas[i].get(no)
  }

  *[Symbol.iterator]() { for (const mapa of this.mapas) yield* mapa }

  atualizar(nos: Iterable<Node>, calcular: (no: Node, anterior?: Caixa) => Caixa | undefined) {
    const copiados = new Set<number>()
    for (const no of nos) {
      let i = this.chaves.particoes.get(no)
      const anterior = i === undefined ? undefined : this.mapas[i].get(no)
      const caixa = calcular(no, anterior)
      if (caixa === anterior) continue
      if (i === undefined) {
        // Os blocos próximos entram juntos, de modo que uma página afeta poucos mapas.
        i = Math.floor(this.chaves.proxima++ / 192) % PARTES_DO_INDICE
        this.chaves.particoes.set(no, i)
      }
      if (!copiados.has(i)) { this.mapas[i] = new Map(this.mapas[i]); copiados.add(i) }
      if (caixa) this.mapas[i].set(no, caixa)
      else this.mapas[i].delete(no)
    }
  }
}
const px = (n: number) => `${n}px`
const arredondar = (n: number) => Math.round(n * 1000) / 1000

function alturaPosta(linha: LinhaPosta): number {
  const capitular = linha.linha.k === 0 && linha.bloco.capitular
  return capitular ? Math.max(linha.altura, tamanhoDaFonte(capitular.fonte) * 0.9) : linha.altura
}

function montarFolha(pagina: Pagina, topo: number, x: number): Folha {
  const partes = new Map<Node, Parte>()
  const obter = (chave: object) => {
    const no = chave as Node
    let parte = partes.get(no)
    if (!parte) { parte = { linhas: [] }; partes.set(no, parte) }
    return parte
  }
  let base = pagina.modelo.altura
  // O texto gerado (o sumário, a nota escrita na chamada) não tem parágrafo no documento do editor: o papel o pinta.
  // A inclusão (`![[Nota]]` sozinho na linha) ocupa o lugar do texto da nota: o parágrafo dela fica por cima, para o
  // clique e a seleção.
  const ocupar = (dono: object, r: Retangulo) => {
    const p = obter(dono), o = p.objeto
    p.objeto = o ? { x: Math.min(o.x, r.x), y: Math.min(o.y, r.y), largura: Math.max(o.x + o.largura, r.x + r.largura) - Math.min(o.x, r.x),
      altura: Math.max(o.y + o.altura, r.y + r.altura) - Math.min(o.y, r.y) } : { ...r }
    p.ocupa = true
    base = Math.max(base, r.y + r.altura)
  }
  for (const linha of linhasDaPagina(pagina)) {
    if (!linha.repetida && !linha.bloco.gerado) {
      obter(linha.bloco.chave).linhas.push(linha)
      base = Math.max(base, linha.y + alturaPosta(linha))
    }
  }
  for (const banda of pagina.bandas) for (const coluna of banda.colunas) {
    for (const l of coluna.linhas) if (l.bloco.incluidoDe) ocupar(l.bloco.incluidoDe, { x: l.linha.x, y: l.y, largura: Math.max(1, coluna.x + coluna.largura - l.linha.x), altura: alturaPosta(l) })
    for (const t of coluna.tabela) if (t.bloco.incluidoDe) ocupar(t.bloco.incluidoDe, { x: t.x, y: t.y, largura: t.largura, altura: t.altura })
  }
  for (const banda of pagina.bandas) for (const coluna of banda.colunas) {
    for (const imagem of coluna.imagens) {
      const p = obter(imagem.bloco.chave)
      p.objeto = p.imagem = imagem
      base = Math.max(base, imagem.y + imagem.altura)
    }
    for (const regua of coluna.reguas) {
      obter(regua.bloco.chave).objeto = regua
      base = Math.max(base, regua.y + regua.altura)
    }
    for (const t of coluna.tabela) if (!t.repetida && t.bloco.semBordas) {
      // O sumário: o bloco ocupa as linhas da tabela gerada.
      const p = obter(t.bloco.chave), o = p.objeto
      const fim = Math.max(o ? o.y + o.altura : 0, t.y + t.altura)
      p.objeto = o ? { x: Math.min(o.x, t.x), y: Math.min(o.y, t.y), largura: Math.max(o.x + o.largura, t.x + t.largura) - Math.min(o.x, t.x), altura: fim - Math.min(o.y, t.y) }
        : { x: t.x, y: t.y, largura: t.largura, altura: t.altura }
      p.ocupa = true
      base = Math.max(base, fim)
    }
    for (const t of coluna.tabela) if (!t.repetida) for (const celula of t.celulas) {
      const paragrafo = celula.celula.blocos[0]
      if (!paragrafo || paragrafo.gerado) continue
      const p = obter(paragrafo.chave)
      p.objeto = { x: celula.x, y: celula.y, largura: celula.largura, altura: celula.altura }
      p.ocupa = true
    }
  }
  // O papel pode ser reaproveitado mesmo quando mudam as linhas de texto de uma coluna.
  const detalhes: unknown[] = [topo, pagina.modelo.largura, pagina.modelo.altura, pagina.modelo.corPapel, pagina.modelo.corTexto, pagina.cabecalho, pagina.rodape]
  for (const banda of pagina.bandas) for (const [i, c] of banda.colunas.entries()) {
    if (i && banda.fio) detalhes.push(c.x, c.y, c.altura, banda.fio, banda.colunas[i - 1].largura)
    for (const m of c.molduras) detalhes.push(m.x, m.y, m.largura, m.altura, m.moldura.fundo, m.moldura.borda, m.moldura.bordaEsquerda)
    for (const q of c.quadros) detalhes.push(...detalhesDoQuadro(q))
    for (const t of c.tabela) for (const celula of t.celulas) {
      detalhes.push(celula.x, celula.y, celula.largura, celula.altura, JSON.stringify(aparenciaDaCelula(t, celula, TONS)))
      if (t.repetida || celula.celula.blocos[0]?.gerado) for (const l of celula.linhas) detalhes.push(l.y, l.altura, l.linha.x, l.linha.pecas)
    }
    for (const m of c.marcadores) detalhes.push(m.texto, m.fonte, m.x, m.y, m.altura)
    for (const l of c.linhas) if (l.bloco.gerado) detalhes.push(l.y, l.altura, l.linha.x, l.linha.pecas)
    for (const n of c.notas) if (n.nota.naLinha) for (const l of n.linhas) detalhes.push(l.y, l.altura, l.linha.x, l.linha.pecas)
    if (c.fioNotas) detalhes.push(c.fioNotas)
  }
  return { pagina, topo, x, base: topo + base, partes, fundo: JSON.stringify(detalhes) }
}

function caixaDe(partes: PartePosta[]): Caixa {
  let topo = Infinity, esquerda = Infinity, fim = 0, largura: number | undefined
  for (const parte of partes) {
    if (parte.ocupa && parte.objeto) largura = parte.objeto.largura
    const base = parte.folha.topo, x = parte.folha.x
    for (const linha of parte.linhas) {
      topo = Math.min(topo, base + linha.y)
      esquerda = Math.min(esquerda, x + linha.linha.x)
      fim = Math.max(fim, base + linha.y + alturaPosta(linha))
    }
    if (parte.objeto) {
      topo = Math.min(topo, base + parte.objeto.y)
      esquerda = Math.min(esquerda, x + parte.objeto.x)
      fim = Math.max(fim, base + parte.objeto.y + parte.objeto.altura)
    }
  }
  return { topo, esquerda, altura: fim - topo, largura, partes: partes.sort((a, b) => a.folha.topo - b.folha.topo) }
}

// O paginador refaz cabeçalho e rodapé a cada composição; iguais, a folha anterior serve.
const mesmaFaixa = (a: FaixaPosta[], b: FaixaPosta[]) => a === b || a.length === b.length && a.every((f, i) =>
  f.texto === b[i].texto && f.fonte === b[i].fonte && f.x === b[i].x && f.y === b[i].y && f.alinhamento === b[i].alinhamento)

/**
 * A ordem do grupo entre os outros: o que tem uma imagem atrás do texto fica por baixo dos outros grupos, e o que tem
 * uma na frente, por cima. A camada da imagem ordena os do mesmo lado. Null: a ordem do documento.
 */
export function camadaDoGrupo(caixas: Iterable<Caixa | undefined>): number | null {
  let camada: number | null = null
  for (const caixa of caixas) for (const parte of caixa?.partes ?? []) {
    const b = parte.imagem?.bloco
    if (!b || b.volta !== "atras" && b.volta !== "frente") continue
    const c = Math.max(-9, Math.min(9, Math.round(b.camada ?? 0)))
    const z = b.volta === "frente" ? 10 + c : -10 + c
    if (camada === null || z > camada) camada = z
  }
  return camada
}

export function geometria(composto: Composicao, anterior?: Mudancas): Mudancas {
  const antigas = anterior?.folhas ?? []
  const folhas: Folha[] = []
  const candidatas = new Set<Node>(), novos = new Map<Node, PartePosta[]>()
  let topo = 0
  const maior = composto.paginas.reduce((m, p) => Math.max(m, p.modelo.largura), 0)
  composto.paginas.forEach((pagina, i) => {
    const a = antigas[i]
    const x = Math.round((maior - pagina.modelo.largura) / 2)
    if (a?.topo === topo && a.x === x && (a.pagina === pagina || a.pagina.bandas === pagina.bandas && a.pagina.modelo === pagina.modelo &&
      a.pagina.rotulo === pagina.rotulo && mesmaFaixa(a.pagina.cabecalho, pagina.cabecalho) &&
      mesmaFaixa(a.pagina.rodape, pagina.rodape))) {
      folhas.push(a)
    } else {
      const folha = montarFolha(pagina, topo, x)
      folhas.push(folha)
      for (const [no, parte] of folha.partes) {
        let postas = novos.get(no)
        if (!postas) { postas = []; novos.set(no, postas) }
        postas.push({ ...parte, folha })
        candidatas.add(no)
      }
    }
    topo += pagina.modelo.altura + VAO
  })
  antigas.forEach((f, i) => { if (f !== folhas[i]) for (const no of f.partes.keys()) candidatas.add(no) })
  const caixas = new Caixas(anterior?.caixas)
  const mudaram = new Set<Node>(), redesenhar = new Set<Node>()
  caixas.atualizar(candidatas, (no, antiga) => {
    const intactas = antiga?.partes.filter(p => p.folha === folhas[p.folha.pagina.numero - 1]) ?? []
    const partes = intactas.concat(novos.get(no) ?? [])
    const caixa = partes.length ? caixaDe(partes) : undefined
    const mudouDesenho = caixa && antiga ? !mesmoDesenho(caixa, antiga) : caixa !== antiga
    if (mudouDesenho) redesenhar.add(no)
    if (mudouDesenho || caixa?.topo !== antiga?.topo || caixa?.esquerda !== antiga?.esquerda || caixa?.altura !== antiga?.altura ||
      caixa?.largura !== antiga?.largura) mudaram.add(no)
    return caixa
  })
  return { folhas, caixas, mudaram, redesenhar, altura: topo }
}

function mesmoDesenho(a: Caixa, b: Caixa): boolean {
  if (a.partes.length !== b.partes.length) return false
  // Um bloco que muda de coluna pode manter as mesmas decorações, relativas à sua origem.
  return a.partes.every((p, i) => {
    const q = b.partes[i]
    const y1 = p.folha.topo - a.topo, y2 = q.folha.topo - b.topo
    // O x de cada parte na caixa: o da folha menos a esquerda da caixa.
    const dx1 = p.folha.x - a.esquerda, dx2 = q.folha.x - b.esquerda
    const mesmaAbscissa = dx1 === dx2
    if (p.imagem || q.imagem) {
      if (!p.imagem || !q.imagem || p.imagem.x + dx1 !== q.imagem.x + dx2 ||
        p.imagem.y + y1 !== q.imagem.y + y2 || p.imagem.largura !== q.imagem.largura || p.imagem.altura !== q.imagem.altura ||
        p.imagem.quadro.largura !== q.imagem.quadro.largura || p.imagem.quadro.altura !== q.imagem.quadro.altura ||
        p.imagem.bloco.volta !== q.imagem.bloco.volta) return false
    }
    return p.linhas.length === q.linhas.length && p.linhas.every((l, k) => {
      const m = q.linhas[k], x = l.linha, y = m.linha
      return l.bloco === m.bloco && l.y + y1 === m.y + y2 && l.altura === m.altura &&
        (x === y && mesmaAbscissa || x.extra === y.extra && x.pecas.length === y.pecas.length && x.pecas.every((p, j) => {
          const q = y.pecas[j]
          const mesmoX = mesmaAbscissa ? p.x === q.x : arredondar(p.x + dx1) === arredondar(q.x + dx2)
          return p.de === q.de && p.ate === q.ate && mesmoX && p.largura === q.largura && p.hifen === q.hifen
        }))
    })
  })
}

// Cores do Markdown (`<span style="color:…">`) como o pintor do motor aceita: hexadecimal, nome ou rgb()/hsl().
// A cor entra num texto de `style`, então só passam esses formatos, sem `;`, `:` nem `url(`.
const COR = /^(?:#[0-9a-f]{3,8}|[a-z]{3,24}|(?:rgb|rgba|hsl|hsla)\([\d\s.,%/+-]+\))$/i

function estiloDaPeca(posta: LinhaPosta, p: Peca, y: number, origemX = 0): string {
  const trecho = posta.bloco.trechos[p.trecho]
  const fonte = p.capitular ? posta.bloco.capitular?.fonte ?? trecho.fonte : trecho.fonte
  let resultado = `left:${px(arredondar(p.x - origemX))};top:${px(arredondar(y + (trecho.deslocamento ?? 0)))};font:${fonte};line-height:${p.capitular ? "0.85" : px(posta.altura)}`
  if (posta.linha.extra) resultado += `;word-spacing:${px(arredondar(posta.linha.extra))}`
  if (trecho.cor && COR.test(trecho.cor)) resultado += `;color:${trecho.cor}`
  if (trecho.marcas?.length) {
    // Links também, como no PDF (`pintar.ts`): a peça é posicionada, e o sublinhado do span do link não chega nela.
    const sublinhado = trecho.marcas.includes("sublinhado") || trecho.marcas.includes("link") || trecho.marcas.includes("link_cofre")
    const tachado = trecho.marcas.includes("tachado")
    if (sublinhado || tachado) resultado += ";text-decoration-line:" + (sublinhado && tachado ? "underline line-through" : sublinhado ? "underline" : "line-through")
    if (trecho.marcas.includes("destaque")) resultado += ";background-color:var(--highlight, light-dark(#ffe586, #655220))"
  }
  if (trecho.imagem) {
    resultado += `;width:${px(p.largura)};height:${px(alturaDaImagem(posta.bloco, p))}`
    // Girada, a imagem tem o quadro no meio da caixa que ocupa na linha.
    const q = trecho.imagem.quadro, escala = trecho.largura ? p.largura / trecho.largura : 1
    if (q) resultado += `;--tq-l:${px(arredondar(q.largura * escala))};--tq-a:${px(arredondar(q.altura * escala))}`
  }
  return resultado
}

// A chave diz tudo o que a decoração desenha. Com ela, a vista mantém as decorações que não mudaram.
const especificacao = (tipo: string, attr: { class: string; style: string }) =>
  ({ tome: true, inclusiveEnd: true, chave: `${tipo}|${attr.class}|${attr.style}` })

export function decorar(caixa: Caixa, no: Node, pos: number): Decoration[] {
  const resultado: Decoration[] = []
  if (!no.inlineContent) return resultado
  for (const parte of caixa.partes) {
    for (const posta of parte.linhas) {
      for (const peca of posta.linha.pecas) {
        const { bloco } = posta
        const de = bloco.posicoes?.[peca.de] ?? peca.de
        const ate = bloco.posicoes?.[peca.ate] ?? peca.ate
        if (ate <= de || de < 0 || ate > no.content.size) continue
        const inicio = pos + 1 + de, fim = pos + 1 + ate
        const attr = {
          class: peca.hifen ? "tome-peca tome-hifen" : "tome-peca",
          style: estiloDaPeca(posta, peca, parte.folha.topo + posta.y - caixa.topo, caixa.esquerda - parte.folha.x),
        }
        // Marcas de texto e átomos usam posições da mesma linha. Um átomo deve manter o seu próprio nó DOM.
        const filho = bloco.trechos[peca.trecho].rotulo !== undefined || bloco.trechos[peca.trecho].imagem ||
          peca.texto.includes("\n") ? no.childAfter(de) : null
        if (filho?.node?.isAtom && !filho.node.isText && filho.offset === de && filho.node.nodeSize === ate - de) {
          // O rótulo (o número da nota) vem da composição: a vista da chamada o lê na decoração.
          const rotulo = bloco.trechos[peca.trecho].rotulo
          const spec = especificacao("no", attr)
          resultado.push(Decoration.node(inicio, fim, attr, rotulo === undefined ? spec : { ...spec, rotulo, chave: spec.chave + "|" + rotulo }))
        } else resultado.push(Decoration.inline(inicio, fim, attr, especificacao("linha", attr)))
      }
    }
    if (parte.imagem && no.firstChild) {
      const img = parte.imagem
      // O quadro (antes do giro) fica no meio da caixa. Atrás e na frente do texto, a imagem sai da ordem do grupo.
      const camada = img.bloco.volta === "atras" ? ";z-index:-1" : img.bloco.volta === "frente" ? ";z-index:1" : ""
      const attr = {
        class: "tome-peca", style: `left:${px(parte.folha.x + img.x - caixa.esquerda)};top:${px(parte.folha.topo + img.y - caixa.topo)};width:${px(img.largura)};height:${px(img.altura)}` +
          `;--tq-l:${px(arredondar(img.quadro.largura))};--tq-a:${px(arredondar(img.quadro.altura))}${camada}`,
      }
      resultado.push(Decoration.node(pos + 1, pos + 1 + no.firstChild.nodeSize, attr, especificacao("no", attr)))
    }
  }
  return resultado
}

function retangulo(doc: Document, r: Retangulo, classe: string): HTMLElement {
  const el = doc.createElement("div")
  el.className = classe
  Object.assign(el.style, { left: px(r.x), top: px(r.y), width: px(r.largura), height: px(r.altura) })
  return el
}

/** As cores das tabelas no editor: as do papel do tema. */
const TONS: TonsDaTabela = {
  linha: "var(--tome-linha-papel)", faixa: "color-mix(in srgb, currentColor 7%, transparent)",
  destaque: "color-mix(in srgb, currentColor 12%, transparent)",
}

export function desenharFolha(doc: Document, folha: Folha): HTMLElement {
  const { pagina } = folha
  const el = retangulo(doc, { x: folha.x, y: folha.topo, largura: pagina.modelo.largura, altura: pagina.modelo.altura }, "tome-papel")
  if (pagina.modelo.corPapel) el.style.backgroundColor = pagina.modelo.corPapel
  if (pagina.modelo.corTexto) el.style.color = pagina.modelo.corTexto
  for (const banda of pagina.bandas) for (const [i, coluna] of banda.colunas.entries()) {
    if (i > 0 && banda.fio) {
      const a = banda.colunas[i - 1]
      const fio = retangulo(doc, { x: (a.x + a.largura + coluna.x) / 2, y: coluna.y, largura: 1, altura: coluna.altura }, "tome-forma")
      fio.style.backgroundColor = banda.fio
      el.append(fio)
    }
    for (const m of coluna.molduras) {
      const forma = retangulo(doc, m, "tome-forma")
      if (m.moldura.fundo) forma.style.backgroundColor = m.moldura.fundo
      if (m.moldura.borda) forma.style.border = `1px solid ${m.moldura.borda}`
      if (m.moldura.bordaEsquerda) forma.style.borderLeft = `1px solid ${m.moldura.bordaEsquerda}`
      el.append(forma)
    }
    for (const q of coluna.quadros) {
      const fundo = desenharQuadro(doc, q, "tome-quadro")
      if (fundo) el.append(fundo)
    }
    for (const t of coluna.tabela) for (const celula of t.celulas) {
      const aparencia = aparenciaDaCelula(t, celula, TONS)
      if (aparencia.fundo || aparencia.cima || aparencia.baixo || aparencia.esquerda || aparencia.direita) {
        const forma = retangulo(doc, celula, t.repetida ? "tome-forma tome-celula tome-repetida" : "tome-forma tome-celula")
        // O cabeçalho que a tabela repete na continuação fica tracejado no editor; o clique nele leva ao original.
        vestirCelula(forma, aparencia, t.repetida)
        el.append(forma)
      }
      if (t.repetida || celula.celula.blocos[0]?.gerado) for (const l of celula.linhas) for (const p of l.linha.pecas) {
        const peca = doc.createElement("span")
        peca.className = (p.hifen ? "tome-peca tome-hifen" : "tome-peca") + (t.repetida ? " tome-repetida" : "")
        peca.style.cssText = estiloDaPeca(l, p, l.y)
        peca.textContent = l.bloco.trechos[p.trecho].rotulo ?? p.texto
        el.append(peca)
      }
    }
    // O texto de uma nota incluída: gerado, pintado no papel como o sumário.
    for (const l of coluna.linhas) if (l.bloco.gerado) for (const p of l.linha.pecas) {
      const peca = doc.createElement("span")
      peca.className = p.hifen ? "tome-peca tome-hifen" : "tome-peca"
      peca.style.cssText = estiloDaPeca(l, p, l.y)
      peca.textContent = l.bloco.trechos[p.trecho].rotulo ?? p.texto
      el.append(peca)
    }
    for (const n of coluna.notas) if (n.nota.naLinha) for (const l of n.linhas) for (const p of l.linha.pecas) {
      const peca = doc.createElement("span")
      peca.className = p.hifen ? "tome-peca tome-hifen" : "tome-peca"
      peca.style.cssText = estiloDaPeca(l, p, l.y)
      peca.textContent = l.bloco.trechos[p.trecho].rotulo ?? p.texto
      el.append(peca)
    }
    for (const m of coluna.marcadores) {
      const marcador = doc.createElement("span")
      marcador.className = "tome-forma"
      Object.assign(marcador.style, { left: px(m.x - 4), top: px(m.y), font: m.fonte, lineHeight: px(m.altura), transform: "translateX(-100%)" })
      marcador.textContent = m.texto
      el.append(marcador)
    }
    if (coluna.fioNotas) el.append(retangulo(doc, coluna.fioNotas, "tome-forma tome-fio"))
  }
  for (const faixa of [...pagina.cabecalho, ...pagina.rodape]) {
    const linha = doc.createElement("span")
    linha.className = "tome-forma"
    Object.assign(linha.style, {
      left: px(faixa.x), top: px(faixa.y), font: faixa.fonte,
      transform: `translate(${faixa.alinhamento === "centro" ? "-50%" : faixa.alinhamento === "direita" ? "-100%" : "0"}, -50%)`,
    })
    linha.textContent = faixa.texto
    el.append(linha)
  }
  return el
}
