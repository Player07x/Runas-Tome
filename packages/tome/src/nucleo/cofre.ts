/**
 * O capítulo guardado no cofre do Codex (fase 5). O `.md` fica onde a pessoa quiser; o auxiliar fica em
 * `.runas/tome/<id>.json`, e a propriedade `tome: <id>` do `.md` liga os dois. Aqui moram as regras que o Codex e o
 * Tome precisam seguir iguais: o caminho do auxiliar, o formato do id e a gravação do par com o id já no `.md`.
 *
 * Quem lê e grava os arquivos continua sendo o Codex (AGENTS.md, regra 3): estas funções só recebem e devolvem texto.
 */
import type { Node } from "prosemirror-model"
import { escreverAuxiliar, idDoAuxiliar, lerAuxiliar, salvarPar, vincularAuxiliar, type Par } from "./par"
import { hash } from "./texto"

/** A pasta dos auxiliares no cofre. É a única pasta do Tome; a sincronização do Codex leva só ela. */
export const PASTA_DOS_AUXILIARES = ".runas/tome/"

/** O id que liga o `.md` ao auxiliar: letras sem acento, algarismos, `-` e `_`, até 64. Vira nome de arquivo. */
const ID = /^[A-Za-z0-9_-]{1,64}$/

export const idValido = (id: string): boolean => ID.test(id)

/** O caminho do auxiliar no cofre, relativo à raiz. */
export function caminhoDoAuxiliar(id: string): string {
  if (!idValido(id)) throw new Error(`id de auxiliar inválido: ${id}`)
  return `${PASTA_DOS_AUXILIARES}${id}.json`
}

/**
 * O id de um caminho de auxiliar, ou null se o caminho não for um auxiliar. Cópias de conflito
 * (`<id>.sync-conflict-….json`) e arquivos em subpastas não são auxiliares.
 */
export function idDoCaminho(caminho: string): string | null {
  if (!caminho.startsWith(PASTA_DOS_AUXILIARES) || !caminho.endsWith(".json")) return null
  const id = caminho.slice(PASTA_DOS_AUXILIARES.length, -".json".length)
  return idValido(id) ? id : null
}

const LETRAS = "abcdefghijklmnopqrstuvwxyz0123456789"

/**
 * Um id novo, com 12 letras e algarismos sorteados (62 bits): dois aparelhos que criam capítulos ao mesmo tempo não
 * escolhem o mesmo. `emUso` diz se o cofre já tem esse id; nesse caso sorteia de novo.
 */
export function novoIdDoAuxiliar(emUso: (id: string) => boolean = () => false): string {
  for (let tentativa = 0; tentativa < 100; tentativa++) {
    const bytes = new Uint8Array(12)
    globalThis.crypto.getRandomValues(bytes)
    let id = ""
    for (const b of bytes) id += LETRAS[b % LETRAS.length]
    if (!emUso(id)) return id
  }
  throw new Error("Não deu para sortear um id livre para o auxiliar.")
}

export type CapituloGravado = {
  /** O `.md`, já com a propriedade `tome`. */
  md: string
  /** O texto do auxiliar. */
  aux: string
  id: string
  /** Onde gravar o auxiliar, relativo à raiz do cofre. */
  caminhoDoAuxiliar: string
  /** O id é novo: o `.md` não tinha um, ou o dele já era de outro capítulo (uma cópia do arquivo). */
  idNovo: boolean
}

export type OpcoesDeGravacao = {
  /**
   * Se outro `.md` do cofre já usa este id. Quem copia um capítulo no gerenciador de arquivos copia a propriedade
   * `tome` junto, e os dois passariam a gravar o mesmo auxiliar. A cópia salva no Tome ganha um id só dela.
   */
  idDeOutro?: (id: string) => boolean
}

/**
 * Salva o capítulo para o cofre: o `.md` com a propriedade `tome` e o auxiliar ligado a ele. O `md` do auxiliar é o
 * do `.md` final, já com o id: ao abrir de novo, o par volta sem reancorar.
 */
export function gravarCapitulo(doc: Node, par: Pick<Par, "fonte" | "aux">, opcoes: OpcoesDeGravacao = {}): CapituloGravado {
  const salvo = salvarPar(doc, par.fonte, par.aux)
  const atual = idDoAuxiliar(salvo.md)
  const idNovo = !atual || !idValido(atual) || (opcoes.idDeOutro?.(atual) ?? false)
  const id = idNovo ? novoIdDoAuxiliar(opcoes.idDeOutro) : atual
  if (!idNovo) return { md: salvo.md, aux: salvo.aux, id, caminhoDoAuxiliar: caminhoDoAuxiliar(id), idNovo }
  // Só a linha `tome` muda no `.md`; os blocos (e o texto de cada um) ficam iguais, então basta trocar o hash do `.md`.
  const md = vincularAuxiliar(salvo.md, id)
  const aux = lerAuxiliar(salvo.aux)
  if (!aux) throw new Error("O auxiliar que acabou de ser salvo não pôde ser lido.")
  return { md, aux: escreverAuxiliar({ ...aux, md: hash(md) }), id, caminhoDoAuxiliar: caminhoDoAuxiliar(id), idNovo }
}
