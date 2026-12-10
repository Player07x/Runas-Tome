/**
 * Hifenização em português, com o mesmo pacote e os mesmos padrões do Codex (hyphen 1.14.1). Devolve onde a palavra
 * pode ser partida; o compositor decide se parte.
 */
import { hyphenateSync } from "hyphen/pt"

/** Índices da palavra onde cabe um hífen (a parte de cima termina antes do índice). */
export type Hifenizador = (palavra: string) => readonly number[]

const SHY = "­"
const NENHUM: readonly number[] = []

/** Palavras com menos letras não se partem (o mesmo limite da fase 0). */
export const MINIMO_PARA_HIFENIZAR = 6

export function hifenizadorPt(): Hifenizador {
  const cache = new Map<string, readonly number[]>()
  return palavra => {
    if (palavra.length < MINIMO_PARA_HIFENIZAR) return NENHUM
    let pontos = cache.get(palavra)
    if (!pontos) {
      const h = hyphenateSync(palavra, { hyphenChar: SHY, minWordLength: MINIMO_PARA_HIFENIZAR })
      const out: number[] = []
      let i = 0
      for (const c of h) { if (c === SHY) out.push(i); else i++ }
      pontos = out.length ? out : NENHUM
      if (cache.size > 50_000) cache.clear()
      cache.set(palavra, pontos)
    }
    return pontos
  }
}
