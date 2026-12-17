import type { Peca } from "./linhas"
import type { Medidor } from "./medir"
import type { BlocoTexto } from "./modelo"
import type { Composicao } from "./paginar"
import { linhasDaPagina, type LinhaPosta, type Retangulo } from "./resultado"

export type Posicao = { chave: object; deslocamento: number; afinidade?: "anterior" | "seguinte" }
export type Coordenadas = { pagina: number; x: number; y: number; altura: number }

const grafemas = new Intl.Segmenter("pt-BR", { granularity: "grapheme" })
const posicaoDe = (bloco: BlocoTexto, offset: number) => bloco.posicoes?.[offset] ?? offset
const distancia = (v: number, de: number, ate: number) => Math.max(0, de - v, v - ate)

function fimVisivel(l: LinhaPosta): number {
  if (l.linha.fim === "fim") return l.linha.ate
  const texto = l.bloco.texto.slice(l.linha.de, l.linha.ate).replace(/[ \n]+$/u, "")
  return l.linha.de + texto.length
}

function xNaPeca(l: LinhaPosta, p: Peca, offset: number, medidor: Medidor): number {
  if (offset <= p.de) return p.x
  const trecho = l.bloco.trechos[p.trecho]
  const visivel = Math.min(p.ate, fimVisivel(l))
  const texto = l.bloco.texto.slice(p.de, Math.min(visivel, offset))
  const extra = (texto.match(/ /g)?.length ?? 0) * l.linha.extra
  if (offset >= visivel || p.capitular || trecho.rotulo !== undefined || trecho.largura !== undefined) {
    return p.x + p.largura + extra
  }
  return p.x + medidor.largura(texto.replace(/\u00ad/g, ""), trecho.fonte) + extra
}

function xNaLinha(l: LinhaPosta, offset: number, medidor: Medidor): number {
  const p = l.linha.pecas.find(p => p.ate >= offset) ?? l.linha.pecas.at(-1)
  return p ? xNaPeca(l, p, offset, medidor) : l.linha.x
}

function offsetNoX(l: LinhaPosta, x: number, medidor: Medidor): number {
  const fim = fimVisivel(l)
  if (x >= xNaLinha(l, fim, medidor)) return fim
  let melhor = l.linha.de, distanciaMelhor = Infinity
  for (const p of l.linha.pecas) {
    const ate = Math.min(p.ate, fim)
    const texto = l.bloco.texto.slice(p.de, ate)
    for (const deslocamento of [p.de, ...Array.from(grafemas.segment(texto), g => p.de + g.index + g.segment.length)]) {
      if (deslocamento > fim) continue
      const d = Math.abs(x - xNaPeca(l, p, deslocamento, medidor))
      if (d < distanciaMelhor) {
        melhor = deslocamento
        distanciaMelhor = d
      }
    }
  }
  return melhor
}

/** Coordenadas em px da página indicada pelo seu número físico (começa em 1). */
export function posicaoNoPonto(composicao: Composicao, pagina: number, x: number, y: number, medidor: Medidor): Posicao | null {
  const p = composicao.paginas[pagina - 1]
  if (!p) return null
  // A coordenada horizontal decide a coluna mesmo se outra coluna tiver texto mais perto na vertical.
  const bandas = p.bandas.flatMap(b => b.colunas.map(c => ({ c, b })))
  const coluna = bandas.sort((a, b) => {
    const d = ({ c }: typeof a) => Math.hypot(distancia(x, c.x, c.x + c.largura), distancia(y, c.y, c.y + c.altura))
    return d(a) - d(b)
  })[0]?.c
  const dentro = (r: Retangulo) => x >= r.x && x <= r.x + r.largura && y >= r.y && y <= r.y + r.altura
  const todas = p.bandas.flatMap(b => b.colunas)
  // Dentro de uma caixa de texto, o clique vai ao texto dela (a de cima, se houver mais de uma).
  const quadro = todas.flatMap(c => c.quadros).filter(q => dentro(q) && q.linhas.length).sort((a, b) => (a.bloco.camada ?? 0) - (b.bloco.camada ?? 0)).at(-1)
  // Um objeto com posição livre pode estar em qualquer coluna; o que fica atrás do texto só vale onde não há texto.
  const objetos = todas.flatMap(c => [...c.imagens, ...c.reguas]).filter(dentro)
  const objeto = !quadro && objetos.find(r => r.bloco.tipo === "regua" || r.bloco.volta !== "atras")
  if (objeto) return { chave: objeto.bloco.chave, deslocamento: x < objeto.x + objeto.largura / 2 ? 0 : 1 }
  const candidatos = quadro ? quadro.linhas : coluna ? [
    ...coluna.linhas,
    ...coluna.tabela.flatMap(l => l.celulas.flatMap(c => c.linhas)),
    ...coluna.notas.flatMap(n => n.linhas),
  ] : []
  const linhas = candidatos.length ? candidatos : linhasDaPagina(p)
  let maisProxima: LinhaPosta | undefined, melhor = Infinity
  for (const l of linhas) {
    const dy = distancia(y, l.y, l.y + l.altura)
    const dx = distancia(x, l.linha.x, l.linha.x + l.linha.largura)
    const d = Math.hypot(dx, dy)
    if (d < melhor || d === melhor && l.y > (maisProxima?.y ?? -Infinity)) { melhor = d; maisProxima = l }
  }
  const atras = !quadro && melhor > 0 && objetos.find(r => r.bloco.tipo === "imagem" && r.bloco.volta === "atras")
  if (atras) return { chave: atras.bloco.chave, deslocamento: x < atras.x + atras.largura / 2 ? 0 : 1 }
  if (!maisProxima) return null
  const offset = offsetNoX(maisProxima, x, medidor)
  return { chave: maisProxima.bloco.chave, deslocamento: posicaoDe(maisProxima.bloco, offset),
    afinidade: offset === maisProxima.linha.de ? "seguinte" : "anterior" }
}

export function coordenadasDe(composicao: Composicao, posicao: Posicao, medidor: Medidor): Coordenadas | null {
  let primeira: Coordenadas | null = null
  for (const pagina of composicao.paginas) {
    for (const banda of pagina.bandas) for (const coluna of banda.colunas) {
      const objeto = [...coluna.imagens, ...coluna.reguas].find(r => r.bloco.chave === posicao.chave)
      if (objeto) return { pagina: pagina.numero, x: objeto.x + (posicao.deslocamento > 0 ? objeto.largura : 0),
        y: objeto.y, altura: objeto.altura }
    }
    for (const l of linhasDaPagina(pagina)) {
      if (l.bloco.chave !== posicao.chave || l.repetida) continue
      const de = posicaoDe(l.bloco, l.linha.de), ate = posicaoDe(l.bloco, l.linha.ate)
      if (posicao.deslocamento < de || posicao.deslocamento > ate) continue
      let offset = l.linha.de
      while (offset < l.linha.ate && posicaoDe(l.bloco, offset) < posicao.deslocamento) offset++
      const coords = { pagina: pagina.numero, x: xNaLinha(l, offset, medidor), y: l.y, altura: l.altura }
      if (posicao.afinidade !== "seguinte" || offset === l.linha.de || offset < l.linha.ate) return coords
      primeira ??= coords
    }
  }
  return primeira
}
