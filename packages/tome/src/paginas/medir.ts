/**
 * Medir texto. O compositor nunca pergunta ao navegador onde a linha quebra: ele mede palavras e decide. Quem mede é
 * um `Medidor`, para o mesmo compositor rodar no navegador (canvas, as mesmas fontes da tela e do PDF) e nos testes
 * do Node (um medidor de largura fixa por letra).
 *
 * Tudo em px do CSS (96 por polegada), que é a unidade da tela e do `printToPDF`.
 */

export type Metricas = { ascendente: number; descendente: number }

export interface Medidor {
  /** Largura do texto desenhado na fonte (`font` do CSS, por exemplo `italic 700 14px "EB Garamond"`). */
  largura(texto: string, fonte: string): number
  /** Altura acima e abaixo da linha de base, para pôr a capitular e alinhar fontes diferentes. */
  metricas(fonte: string): Metricas
}

export const PX_POR_MM = 96 / 25.4
export const PX_POR_PT = 96 / 72
export const mm = (v: number): number => v * PX_POR_MM
export const pt = (v: number): number => v * PX_POR_PT

/**
 * Guarda as larguras já medidas, por fonte. Um livro repete as mesmas palavras milhares de vezes, e medir no canvas é
 * a parte cara de compor. O limite evita crescer sem fim numa sessão longa.
 */
export function comCache(base: Medidor, limite = 200_000): Medidor {
  const larguras = new Map<string, Map<string, number>>()
  const metricas = new Map<string, Metricas>()
  let total = 0
  return {
    largura(texto, fonte) {
      let porFonte = larguras.get(fonte)
      if (!porFonte) { porFonte = new Map(); larguras.set(fonte, porFonte) }
      let w = porFonte.get(texto)
      if (w === undefined) {
        w = base.largura(texto, fonte)
        if (total >= limite) { larguras.clear(); total = 0; porFonte = new Map(); larguras.set(fonte, porFonte) }
        porFonte.set(texto, w)
        total++
      }
      return w
    },
    metricas(fonte) {
      let m = metricas.get(fonte)
      if (!m) { m = base.metricas(fonte); metricas.set(fonte, m) }
      return m
    },
  }
}

/** Medidor do navegador: o canvas mede com o mesmo motor de fontes que desenha a tela. Espere as fontes carregarem. */
export function medidorCanvas(): Medidor {
  const ctx = document.createElement("canvas").getContext("2d")
  if (!ctx) throw new Error("O navegador não deu um canvas 2D para medir o texto.")
  let atual = ""
  const usar = (fonte: string) => { if (fonte !== atual) { ctx.font = fonte; atual = fonte } }
  return comCache({
    largura(texto, fonte) { usar(fonte); return ctx.measureText(texto).width },
    metricas(fonte) {
      usar(fonte)
      const m = ctx.measureText("Hg")
      return { ascendente: m.fontBoundingBoxAscent, descendente: m.fontBoundingBoxDescent }
    },
  })
}

/** O tamanho em px de uma fonte do CSS (`700 14px "EB Garamond"` → 14). */
export function tamanhoDaFonte(fonte: string): number {
  const m = /([\d.]+)px/.exec(fonte)
  return m ? Number(m[1]) : 16
}
