/**
 * A fusão do auxiliar para a sincronização entre aparelhos. O `.md` continua com a fusão em três vias que o Codex já
 * faz no texto; esta junta a formatação, bloco por bloco, sobre o `.md` já fundido.
 *
 * Os três auxiliares (o da última versão comum, o nosso e o deles) são reancorados no `.md` fundido, como se ele
 * tivesse mudado fora do Tome. Depois disso os três descrevem os mesmos blocos, na mesma ordem, e cada formatação é
 * fundida em três vias: o que só um lado mudou entra; o que os dois mudaram igual entra; o que os dois mudaram
 * diferente é conflito, e fica o nosso. Assim, mudanças em blocos diferentes (ou em partes diferentes do mesmo bloco)
 * se somam.
 *
 * - Atributos do bloco (estilo, alinhamento…): um por um.
 * - Trechos formatados: como conjuntos. Entra o que os dois têm e o que um lado acrescentou; sai o que um lado tirou.
 * - Átomos (a volta do texto numa imagem) e quem contém o bloco (a célula): cada um inteiro.
 *
 * Os ids dos blocos seguem o nosso lado. Se os dois lados criaram o mesmo id para blocos diferentes, o deles ganha um
 * id novo.
 */
import { FORMATO, reancorar, type AtomoAux, type Auxiliar, type BlocoAux, type Trecho } from "./auxiliar"
import { lerMarkdown } from "./markdown/ler"
import { escreverAuxiliar, lerAuxiliar } from "./par"
import { hash } from "./texto"

export type Conflito = {
  /** O id do bloco no resultado, ou null para o que o auxiliar guarda fora dos blocos. */
  bloco: string | null
  /** O que os dois lados mudaram diferente: `attrs.estilo`, `contem`, `atomo imagem …` ou a chave de fora dos blocos. */
  campo: string
}

export type Fundido = {
  /** O texto do auxiliar fundido, para o `.md` fundido. */
  aux: string
  /** Onde os dois lados mudaram a mesma coisa de jeitos diferentes. Ficou o nosso; quem chamou pode avisar. */
  conflitos: Conflito[]
}

type Lado = { blocos: (BlocoAux | null)[]; extra: Record<string, unknown> }

const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Em três vias: o que só um lado mudou, ou o nosso se os dois mudaram diferente. */
function tresVias<T>(base: T, nosso: T, deles: T): { valor: T; conflito: boolean } {
  if (igual(nosso, deles) || igual(deles, base)) return { valor: nosso, conflito: false }
  if (igual(nosso, base)) return { valor: deles, conflito: false }
  return { valor: nosso, conflito: true }
}

/** Fundir objetos chave por chave. Chave com valor undefined some. */
function porChave(base: Record<string, unknown>, nosso: Record<string, unknown>, deles: Record<string, unknown>, conflito: (chave: string) => void) {
  const out: Record<string, unknown> = {}
  const chaves = [...new Set([...Object.keys(nosso), ...Object.keys(deles), ...Object.keys(base)])]
  for (const k of chaves) {
    const r = tresVias(base[k], nosso[k], deles[k])
    if (r.conflito) conflito(k)
    if (r.valor !== undefined && r.valor !== null) out[k] = r.valor
  }
  return out
}

/** Fundir listas como conjuntos, pela chave de cada item: fica o que os dois têm e o que um lado acrescentou. */
function conjunto<T>(base: T[], nosso: T[], deles: T[], chave: (x: T) => string): T[] {
  const b = new Set(base.map(chave)), n = new Set(nosso.map(chave)), d = new Set(deles.map(chave))
  const out: T[] = []
  const vistos = new Set<string>()
  for (const x of [...nosso, ...deles]) {
    const k = chave(x)
    if (vistos.has(k)) continue
    vistos.add(k)
    // tirado de um lado e mantido no outro: sai
    if ((n.has(k) && d.has(k)) || !b.has(k)) out.push(x)
  }
  return out
}

/** O auxiliar reancorado no documento fundido: a formatação de cada bloco de texto, ou null se o lado não a tinha. */
function reancorado(texto: string | null, doc: ReturnType<typeof lerMarkdown>["doc"]): Lado | null {
  const aux = texto ? lerAuxiliar(texto) : null
  if (!aux) return null
  const ids = new Set(aux.blocos.map(b => b.id))
  const r = reancorar(aux, doc)
  const { formato: _f, md: _m, blocos: _b, ...extra } = r.aux
  // o bloco que o reancorar criou (id que o lado não tinha) não tem formatação desse lado
  return { blocos: r.aux.blocos.map(b => (ids.has(b.id) ? b : null)), extra }
}

const chaveTrecho = (t: Trecho) => JSON.stringify([t.pos, t.exato, t.marcas])
const chaveAtomo = (a: AtomoAux) => JSON.stringify([a.tipo, a.chave, a.ordem])

/**
 * Funde os auxiliares de um capítulo que mudou em dois aparelhos. `md` é o `.md` já fundido; `base`, `nosso` e
 * `deles` são os textos dos auxiliares (null se o lado não tinha auxiliar, ou se ele não é desta versão).
 */
export function fundirAuxiliares(md: string, base: string | null, nosso: string | null, deles: string | null): Fundido {
  const { doc } = lerMarkdown(md)
  const vazio: Lado = { blocos: [], extra: {} }
  const ladoBase = reancorado(base, doc) ?? vazio, ladoNosso = reancorado(nosso, doc) ?? vazio, ladoDeles = reancorado(deles, doc) ?? vazio
  const conflitos: Conflito[] = []
  const pendentes: { campo: string; j: number }[] = []
  const extra = porChave(ladoBase.extra, ladoNosso.extra, ladoDeles.extra, campo => conflitos.push({ bloco: null, campo }))
  const n = Math.max(ladoBase.blocos.length, ladoNosso.blocos.length, ladoDeles.blocos.length)
  const fundidos: Omit<BlocoAux, "id">[] = []
  const quem: (BlocoAux | null)[][] = []
  for (let j = 0; j < n; j++) {
    const b = ladoBase.blocos[j] ?? null, o = ladoNosso.blocos[j] ?? null, d = ladoDeles.blocos[j] ?? null
    const algum = o ?? d ?? b
    // todos os lados que existem reancoraram no mesmo documento: a assinatura do bloco é a mesma
    const assinatura = algum ? { hash: algum.hash, n: algum.n, palavras: algum.palavras } : null
    const novo: Omit<BlocoAux, "id"> = assinatura ?? { hash: "", n: 0, palavras: "" }
    const conflito = (campo: string) => pendentes.push({ campo, j })
    const attrs = porChave(b?.attrs ?? {}, o?.attrs ?? {}, d?.attrs ?? {}, k => conflito(`attrs.${k}`))
    if (Object.keys(attrs).length) novo.attrs = attrs
    const contem = tresVias(b?.contem ?? null, o?.contem ?? null, d?.contem ?? null)
    if (contem.conflito) conflito("contem")
    if (contem.valor?.length) novo.contem = contem.valor
    const trechos = conjunto(b?.trechos ?? [], o?.trechos ?? [], d?.trechos ?? [], chaveTrecho).sort((x, y) => x.pos - y.pos)
    if (trechos.length) novo.trechos = trechos
    const atomos: AtomoAux[] = []
    const porAtomo = (l: BlocoAux | null) => new Map((l?.atomos ?? []).map(a => [chaveAtomo(a), a]))
    const ab = porAtomo(b), ao = porAtomo(o), ad = porAtomo(d)
    for (const k of new Set([...ao.keys(), ...ad.keys(), ...ab.keys()])) {
      const r = tresVias(ab.get(k)?.attrs ?? null, ao.get(k)?.attrs ?? null, ad.get(k)?.attrs ?? null)
      const a = ao.get(k) ?? ad.get(k) ?? ab.get(k)!
      if (r.conflito) conflito(`atomo ${a.tipo} ${a.chave}`)
      if (r.valor) atomos.push({ ...a, attrs: r.valor })
    }
    if (atomos.length) novo.atomos = atomos
    fundidos.push(novo)
    quem.push([o, d, b])
  }
  // os ids: o do nosso lado, depois o deles, depois o da base; repetido ou ausente ganha um novo
  const todos = [ladoBase, ladoNosso, ladoDeles].flatMap(l => l.blocos.map(x => Number(x?.id.slice(1)) || 0))
  let proximo = Math.max(0, ...todos)
  const usados = new Set<string>()
  const ids = quem.map(lados => {
    const id = lados.find(l => l && !usados.has(l.id))?.id
    if (id) usados.add(id)
    return id ?? null
  })
  const blocos: BlocoAux[] = fundidos.map((f, j) => {
    let id = ids[j]
    if (!id) {
      do id = `b${++proximo}`
      while (usados.has(id))
      usados.add(id)
    }
    return { id, ...f }
  })
  for (const p of pendentes) conflitos.push({ bloco: blocos[p.j].id, campo: p.campo })
  const aux: Auxiliar = { ...extra, formato: FORMATO, md: hash(md), blocos }
  return { aux: escreverAuxiliar(aux), conflitos }
}
