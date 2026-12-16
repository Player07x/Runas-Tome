/**
 * Células mescladas. O `.md` guarda a tabela do Markdown inteira, com uma célula vazia em cada posição coberta por
 * uma mesclada (o Obsidian mostra a tabela sem mesclar). O `colspan` e o `rowspan` ficam no auxiliar. No documento
 * aberto, as posições cobertas não têm célula: é a forma que o editor e o motor de páginas usam.
 */
import { Fragment, type Node } from "prosemirror-model"

/** Uma mesclagem passa de 1 só com um inteiro; o teto evita que um auxiliar estranho crie uma grade enorme. */
export const extensao = (v: unknown): number => typeof v === "number" && Number.isInteger(v) && v > 1 ? Math.min(v, 256) : 1

export type CelulaNaGrade = { celula: Node; linha: number; coluna: number; colspan: number; rowspan: number }
export type Grade = {
  colunas: number
  /** As células de cada linha do documento, com a coluna onde começam. */
  linhas: CelulaNaGrade[][]
  /** As posições (`linha:coluna`) cobertas por uma célula mesclada, sem a própria. */
  cobertas: Set<string>
}

/** A grade de uma tabela já na forma do documento (as posições cobertas sem célula). */
export function grade(tabela: Node): Grade {
  const ocupadas = new Set<string>(), cobertas = new Set<string>()
  const linhas: CelulaNaGrade[][] = []
  const total = tabela.childCount
  let colunas = 0
  tabela.forEach((linha, _o, r) => {
    const fila: CelulaNaGrade[] = []
    let c = 0
    linha.forEach(celula => {
      while (ocupadas.has(r + ":" + c)) c++
      const colspan = extensao(celula.attrs.colspan), rowspan = Math.min(extensao(celula.attrs.rowspan), total - r)
      fila.push({ celula, linha: r, coluna: c, colspan, rowspan })
      for (let i = 0; i < rowspan; i++) for (let j = 0; j < colspan; j++) {
        ocupadas.add(r + i + ":" + (c + j))
        if (i || j) cobertas.add(r + i + ":" + (c + j))
      }
      c += colspan
      colunas = Math.max(colunas, c)
    })
    linhas.push(fila)
  })
  return { colunas, linhas, cobertas }
}

const vazia = (celula: Node) => celula.textContent === "" && !celula.firstChild?.childCount

/**
 * Passa uma tabela lida do `.md` (uma célula em cada posição, com o `colspan` e o `rowspan` do auxiliar) para a forma
 * do documento: tira as células cobertas. Uma mesclagem que cobriria texto, ou outra mesclagem, volta a 1×1, porque
 * o texto nunca some por causa do auxiliar.
 */
export function mesclarTabela(tabela: Node): Node {
  let algum = false
  tabela.forEach(l => l.forEach(c => { if (extensao(c.attrs.colspan) > 1 || extensao(c.attrs.rowspan) > 1) algum = true }))
  if (!algum) return tabela
  const linhas: Node[][] = []
  tabela.forEach(l => { const fila: Node[] = []; l.forEach(c => fila.push(c)); linhas.push(fila) })
  const tirar = new Set<string>()
  const ajustadas = new Map<string, Node>()
  for (let r = 0; r < linhas.length; r++) {
    for (let c = 0; c < linhas[r].length; c++) {
      if (tirar.has(r + ":" + c)) continue
      const celula = linhas[r][c]
      const cs = extensao(celula.attrs.colspan), rs = Math.min(extensao(celula.attrs.rowspan), linhas.length - r)
      if (cs === 1 && rs === 1) continue
      const alvo: string[] = []
      let cabe = true
      for (let i = 0; i < rs && cabe; i++) for (let j = 0; j < cs; j++) {
        if (!i && !j) continue
        const k = r + i + ":" + (c + j), outra = linhas[r + i][c + j]
        if (!outra || tirar.has(k) || !vazia(outra) || extensao(outra.attrs.colspan) > 1 || extensao(outra.attrs.rowspan) > 1) { cabe = false; break }
        alvo.push(k)
      }
      if (cabe) for (const k of alvo) tirar.add(k)
      else ajustadas.set(r + ":" + c, celula.type.create({ ...celula.attrs, colspan: 1, rowspan: 1 }, celula.content, celula.marks))
    }
  }
  const novas = linhas.map((fila, r) => fila.flatMap((celula, c) => tirar.has(r + ":" + c) ? [] : [ajustadas.get(r + ":" + c) ?? celula]))
  const resultado: Node[] = []
  tabela.forEach((linha, _o, r) => resultado.push(linha.copy(Fragment.fromArray(novas[r]))))
  return tabela.copy(Fragment.fromArray(resultado))
}

/** `mesclarTabela` em todas as tabelas do documento. */
export function mesclarTabelas(doc: Node): Node {
  const andar = (no: Node): Node => {
    if (no.type.name === "tabela") return mesclarTabela(no)
    if (no.isTextblock || no.isLeaf) return no
    let mudou = false
    const filhos: Node[] = []
    no.forEach(f => { const g = andar(f); if (g !== f) mudou = true; filhos.push(g) })
    return mudou ? no.copy(Fragment.fromArray(filhos)) : no
  }
  return andar(doc)
}

/**
 * As linhas da tabela como o `.md` as escreve: em cada linha, uma entrada por coluna, com a célula que começa ali ou
 * null para uma posição coberta ou que falta.
 */
export function linhasDoMarkdown(tabela: Node, minimo = 0): (Node | null)[][] {
  const g = grade(tabela)
  const colunas = Math.max(minimo, g.colunas)
  return g.linhas.map(fila => {
    const saida: (Node | null)[] = Array(colunas).fill(null)
    for (const c of fila) saida[c.coluna] = c.celula
    return saida
  })
}

// ---------- aparência (o que vem do auxiliar é conferido aqui: um auxiliar estranho não quebra a página) ----------

export type LadoBorda = boolean | string
export type BordasCelula = { cima?: LadoBorda; baixo?: LadoBorda; esquerda?: LadoBorda; direita?: LadoBorda }
export const LADOS = ["cima", "baixo", "esquerda", "direita"] as const
export type Lado = (typeof LADOS)[number]
export const ESTILOS_TABELA = ["grade", "listrada", "destaque", "simples", "sem-bordas"] as const
export type EstiloTabela = (typeof ESTILOS_TABELA)[number]
export type AlinhamentoVertical = "topo" | "meio" | "base"

/** Só cores em hexadecimal (#rgb, #rrggbb, com ou sem transparência). */
export const cor = (v: unknown): string | null => typeof v === "string" && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) ? v : null
export const estiloDaTabela = (v: unknown): EstiloTabela | null => (ESTILOS_TABELA as readonly unknown[]).includes(v) ? v as EstiloTabela : null
export const verticalDaCelula = (v: unknown): AlinhamentoVertical | null => v === "topo" || v === "meio" || v === "base" ? v : null

export function bordasDaCelula(v: unknown): BordasCelula | null {
  if (!v || typeof v !== "object") return null
  const out: BordasCelula = {}
  for (const lado of LADOS) {
    const x = (v as Record<string, unknown>)[lado]
    if (typeof x === "boolean") out[lado] = x
    else if (cor(x)) out[lado] = cor(x)!
  }
  return Object.keys(out).length ? out : null
}

/**
 * As larguras das colunas como frações da largura disponível (a coluna da página), ou null se não servirem para
 * `colunas` colunas. A soma fica em até 1: passando disso, as frações diminuem na mesma proporção.
 */
export function largurasDaTabela(v: unknown, colunas: number): number[] | null {
  if (!Array.isArray(v) || v.length !== colunas || !colunas) return null
  if (!v.every(x => typeof x === "number" && Number.isFinite(x) && x > 0)) return null
  const total = (v as number[]).reduce((a, b) => a + b, 0)
  return total > 1 ? (v as number[]).map(x => x / total) : [...(v as number[])]
}
