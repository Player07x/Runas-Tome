import { analisar, quebrar, type Analise, type Faixa, type Linha, type Paragrafo } from "./linhas"
import type { Hifenizador } from "./hifenizar"
import type { Medidor } from "./medir"
import type { BlocoTexto } from "./modelo"
import type { LinhaPosta } from "./resultado"

type Variante = { paragrafo: Paragrafo; analise?: Analise }

type TextoPreparado = Variante & {
  porLargura: Map<number, Linha[]>
  ajustados: Map<number, Variante>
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
    const item: TextoPreparado = { paragrafo, porLargura: new Map(), ajustados: new Map(), maiorImagem }
    this.preparados.set(bloco, item)
    return item
  }

  private ajustar(pronto: TextoPreparado, largura: number): Variante {
    if (pronto.maiorImagem <= largura) return pronto
    const existente = pronto.ajustados.get(largura)
    if (existente) return existente
    const paragrafo = { ...pronto.paragrafo, trechos: pronto.paragrafo.trechos.map(t =>
      t.imagem && t.largura !== undefined && t.largura > largura ? { ...t, largura } : t) }
    const novo = { paragrafo }
    pronto.ajustados.set(largura, novo)
    return novo
  }

  linhas(bloco: BlocoTexto, largura: number, de = 0, k = 0): Linha[] {
    const pronto = this.preparar(bloco)
    const { porLargura } = pronto
    let linhas = porLargura.get(largura)
    if (!linhas) {
      const { paragrafo, analise } = this.ajustar(pronto, largura)
      // As linhas de largura fixa bastam para continuar na mesma largura.
      linhas = quebrar(paragrafo, analise ?? analisar(paragrafo, this.medidor, this.hifenizador), this.medidor,
        () => ({ x: 0, largura }))
      porLargura.set(largura, linhas)
    }
    if (de === 0 && k === 0) return linhas
    if (linhas[k]?.de === de) return linhas.slice(k)
    // Só as retomadas em outra largura e as exclusões reutilizam a análise completa.
    const variacao = this.ajustar(pronto, largura)
    return quebrar(variacao.paragrafo, this.analisarVariacao(variacao), this.medidor, () => ({ x: 0, largura }), de, k)
  }

  temLinhasRestantes(bloco: BlocoTexto, largura: number, de: number, k: number, minimo: number): boolean {
    const linhas = this.linhas(bloco, largura)
    if (linhas[k]?.de === de) return linhas.length - k >= minimo
    return this.linhas(bloco, largura, de, k).length >= minimo
  }

  linhaEm(bloco: BlocoTexto, largura: number, de: number, k: number, faixa?: Faixa): Linha {
    const pronto = this.preparar(bloco)
    if (!faixa) {
      const linhas = pronto.porLargura.get(largura) ?? this.linhas(bloco, largura)
      if (linhas[k]?.de === de) return linhas[k]
    }
    const variacao = this.ajustar(pronto, faixa?.largura ?? largura)
    return quebrar(variacao.paragrafo, this.analisarVariacao(variacao), this.medidor, () => faixa ?? { x: 0, largura }, de, k, 1)[0]
  }

  private analisarVariacao(variacao: Variante): Analise {
    return variacao.analise ??= analisar(variacao.paragrafo, this.medidor, this.hifenizador)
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

// A mesma linha costuma voltar à mesma coluna nas recomposições de uma página.
const linhasMovidas = new WeakMap<Linha, { x: number; linha: Linha }>()

export function moverLinha(linha: Linha, x: number): Linha {
  if (!x) return linha
  const pronta = linhasMovidas.get(linha)
  if (pronta?.x === x) return pronta.linha
  const movida = { ...linha, x: linha.x + x, pecas: linha.pecas.map(peca => ({ ...peca, x: peca.x + x })) }
  linhasMovidas.set(linha, { x, linha: movida })
  return movida
}


export function alturaDaImagem(bloco: BlocoTexto, peca: Linha["pecas"][number]): number {
  const trecho = bloco.trechos[peca.trecho]
  return trecho.imagem && trecho.largura ? trecho.imagem.altura * peca.largura / trecho.largura : 0
}

export function alturaDaLinha(bloco: BlocoTexto, linha: Linha): number {
  return linha.pecas.reduce((h, p) => Math.max(h, alturaDaImagem(bloco, p)), bloco.estilo.entrelinha)
}
