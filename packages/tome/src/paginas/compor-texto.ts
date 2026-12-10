import { analisar, quebrar, type Analise, type Faixa, type Linha, type Paragrafo } from "./linhas"
import type { Hifenizador } from "./hifenizar"
import type { Medidor } from "./medir"
import type { BlocoTexto } from "./modelo"
import type { LinhaPosta } from "./resultado"

type TextoPreparado = {
  paragrafo: Paragrafo
  analise: Analise
  porLargura: Map<number, Linha[]>
  ajustados: Map<number, { paragrafo: Paragrafo; analise: Analise }>
  maiorImagem: number
}

export class CompositorDeTexto {
  private preparados = new WeakMap<BlocoTexto, TextoPreparado>()

  constructor(private medidor: Medidor, private hifenizador: Hifenizador | null) {}

  private preparar(bloco: BlocoTexto): TextoPreparado {
    const pronto = this.preparados.get(bloco)
    if (pronto) return pronto
    const paragrafo: Paragrafo = {
      texto: bloco.texto, trechos: bloco.trechos, alinhamento: bloco.estilo.alinhamento,
      hifenizar: bloco.estilo.hifenizar, recuo: bloco.estilo.recuo, capitular: bloco.capitular,
    }
    const maiorImagem = bloco.trechos.reduce((w, t) => Math.max(w, t.imagem ? t.largura ?? 0 : 0), 0)
    const item: TextoPreparado = { paragrafo, analise: analisar(paragrafo, this.medidor, this.hifenizador),
      porLargura: new Map(), ajustados: new Map(), maiorImagem }
    this.preparados.set(bloco, item)
    return item
  }

  private ajustar(pronto: TextoPreparado, largura: number) {
    if (pronto.maiorImagem <= largura) return pronto
    const existente = pronto.ajustados.get(largura)
    if (existente) return existente
    const paragrafo = { ...pronto.paragrafo, trechos: pronto.paragrafo.trechos.map(t =>
      t.imagem && t.largura !== undefined && t.largura > largura ? { ...t, largura } : t) }
    const novo = { paragrafo, analise: analisar(paragrafo, this.medidor, this.hifenizador) }
    pronto.ajustados.set(largura, novo)
    return novo
  }

  linhas(bloco: BlocoTexto, largura: number, de = 0, k = 0): Linha[] {
    const pronto = this.preparar(bloco)
    const { paragrafo, analise } = this.ajustar(pronto, largura)
    const { porLargura } = pronto
    let linhas = porLargura.get(largura)
    if (!linhas) {
      linhas = quebrar(paragrafo, analise, this.medidor, () => ({ x: 0, largura }))
      porLargura.set(largura, linhas)
    }
    if (de === 0 && k === 0) return linhas
    if (linhas[k]?.de === de) return linhas.slice(k)
    // O parágrafo já pode ter passado por uma coluna de outra largura.
    return quebrar(paragrafo, analise, this.medidor, () => ({ x: 0, largura }), de, k)
  }

  linhaEm(bloco: BlocoTexto, largura: number, de: number, k: number, faixa?: Faixa): Linha {
    const pronto = this.preparar(bloco)
    if (!faixa) {
      const linhas = pronto.porLargura.get(largura) ?? this.linhas(bloco, largura)
      if (linhas[k]?.de === de) return linhas[k]
    }
    const { paragrafo, analise } = this.ajustar(pronto, faixa?.largura ?? largura)
    return quebrar(paragrafo, analise, this.medidor, () => faixa ?? { x: 0, largura }, de, k, 1)[0]
  }

  /** Fluxo sem quebras de coluna, usado nas células e nas notas. */
  empilhar(blocos: readonly BlocoTexto[], x: number, largura: number): { linhas: LinhaPosta[]; altura: number } {
    let y = 0, depois = 0
    const linhas: LinhaPosta[] = []
    for (const bloco of blocos) {
      if (linhas.length) y += Math.max(depois, bloco.estilo.antes)
      const { esquerda, direita } = bloco.estilo
      for (const linha of this.linhas(bloco, Math.max(0, largura - esquerda - direita))) {
        const altura = alturaDaLinha(bloco, linha)
        linhas.push({ bloco, linha: moverLinha(linha, x + esquerda), y, altura })
        y += altura
      }
      depois = bloco.estilo.depois
    }
    return { linhas, altura: y }
  }
}

export function moverLinha(linha: Linha, x: number): Linha {
  if (!x) return linha
  return { ...linha, x: linha.x + x, pecas: linha.pecas.map(peca => ({ ...peca, x: peca.x + x })) }
}


export function alturaDaImagem(bloco: BlocoTexto, peca: Linha["pecas"][number]): number {
  const trecho = bloco.trechos[peca.trecho]
  return trecho.imagem && trecho.largura ? trecho.imagem.altura * peca.largura / trecho.largura : 0
}

export function alturaDaLinha(bloco: BlocoTexto, linha: Linha): number {
  return linha.pecas.reduce((h, p) => Math.max(h, alturaDaImagem(bloco, p)), bloco.estilo.entrelinha)
}
