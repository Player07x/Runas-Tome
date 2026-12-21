import { closeHistory } from "prosemirror-history"
import type { Command } from "prosemirror-state"
import { lerEstilos, type PaginaTema } from "../nucleo/estilos"

const paginasLidas = new WeakMap<object, PaginaTema | undefined>()
/** A página do tema do documento (`tomeEstilos.tema.pagina`), lida uma vez por versão do tema. */
export function paginaDoTema(tomeEstilos: unknown): PaginaTema | undefined {
  if (typeof tomeEstilos !== "object" || tomeEstilos === null) return undefined
  if (!paginasLidas.has(tomeEstilos)) paginasLidas.set(tomeEstilos, lerEstilos(tomeEstilos).tema.pagina)
  return paginasLidas.get(tomeEstilos)
}

/**
 * Configurar página: grava a página no tema do documento (vai ao auxiliar com o resto do tema). `undefined` volta ao
 * modelo do manual. É um passo só no desfazer.
 */
export function definirPagina(pagina: PaginaTema | undefined): Command {
  return (estado, dispatch) => {
    const config = lerEstilos(estado.doc.attrs.tomeEstilos)
    const tema = { ...config.tema }
    if (pagina) tema.pagina = pagina
    else delete tema.pagina
    dispatch?.(closeHistory(estado.tr).setDocAttribute("tomeEstilos", lerEstilos({ ...config, tema })))
    return true
  }
}
