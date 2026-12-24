import type { Node } from "prosemirror-model"
import { catalogoEstilos, folhaDaPagina, lerEstilos, lerSecao, type Colunas, type EstilosDocumento, type FaixasTema, type FonteTema, type MarcaSecao, type PaginaTema } from "../nucleo/estilos"
import { esquema } from "../nucleo/esquema"
import { bordasDaCelula, cor, estiloDaTabela, grade, largurasDaTabela, verticalDaCelula } from "../nucleo/tabelas"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { separarCampos, tipoDaFicha, type CampoFicha, type TipoFicha } from "../nucleo/fichas"
import { caixaGirada, lerVisual, VISUAL_PADRAO, voltaEfetiva, type Recorte, type VisualImagem } from "../nucleo/imagens"
import { lerQuadro, TIPO_QUADRO } from "../nucleo/formas"
import { ATOMO, type Alinhamento, type Trecho } from "./linhas"
import { mm, pt, type Medidor } from "./medir"
import type { Bloco, BlocoImagem, BlocoQuadro, BlocoTabela, BlocoTexto, CelulaTabela, ModeloPagina, Moldura, NotaRodape, Secao } from "./modelo"
import { linhasDaPagina, type Pagina } from "./resultado"

const FAMILIA_CORPO = '"EB Garamond", Georgia, serif'
const FAMILIA_TITULO = '"Cinzel", Georgia, serif'
/** A família com a substituta: sem a fonte instalada, o texto sai em Georgia (ou Arial, numa fonte sem serifa). */
const familiaDoTema = (f: FonteTema) =>
  JSON.stringify(f) + (/mono|code|console/i.test(f) ? ", monospace" : f === "Arial" || f === "Geist" || /sans|grotesk|hyperlegible|^(inter|roboto|ubuntu|noto sans|open sans|lato|helvetica|verdana|tahoma|segoe ui)\b/i.test(f) ? ", Arial, sans-serif" : ", Georgia, serif")
const SIMBOLOS = new Set(["•", "◦", "▪", "–"])
const ESPACO_LISTA = mm(5)
const ESPACO_CAIXA = mm(3)
const nos = esquema.nodes

export const modeloManual: ModeloPagina = {
  largura: mm(210), altura: mm(297),
  margens: { cima: mm(18), baixo: mm(18), interna: mm(18), externa: mm(18) },
  colunas: 2, vao: mm(6), espelhada: false, linhaEntreColunas: "var(--line, #bea56f)",
  notas: { antes: mm(1), fio: 1, corFio: "var(--line, #bea56f)" },
  fonteCabecalho: `400 ${pt(9)}px ${FAMILIA_TITULO}`,
  fonteRodape: `400 ${pt(9)}px ${FAMILIA_CORPO}`,
}

const modelosDaPagina = new WeakMap<PaginaTema, WeakMap<ModeloPagina, ModeloPagina>>()
/** Nas páginas pares de um livro espelhado, o que fica do lado de fora da página troca de lado. */
const espelharFaixas = (f: FaixasTema): FaixasTema => ({ esquerda: f.direita, centro: f.centro, direita: f.esquerda })

/**
 * O modelo da página do tema (Configurar página): a folha, as margens, o espelhamento e as faixas do cabeçalho e do
 * rodapé sobre `base` (o modelo do manual). O mesmo tema dá sempre o mesmo objeto, porque o paginador reaproveita as
 * páginas de uma seção só quando o modelo é o mesmo.
 */
export function modeloDaPagina(p: PaginaTema | undefined, base: ModeloPagina = modeloManual): ModeloPagina {
  if (!p) return base
  let porBase = modelosDaPagina.get(p)
  if (!porBase) modelosDaPagina.set(p, porBase = new WeakMap())
  let modelo = porBase.get(base)
  if (modelo) return modelo
  const folha = folhaDaPagina(p), espelhada = p.espelhada ?? base.espelhada
  const faixas = (f?: FaixasTema) => f ? { impar: f, par: espelhada ? espelharFaixas(f) : f } : null
  const m = p.margens
  modelo = {
    ...base, largura: mm(folha.largura), altura: mm(folha.altura), espelhada,
    margens: m ? { cima: mm(m.cima), baixo: mm(m.baixo), interna: mm(m.interna), externa: mm(m.externa) } : base.margens,
    cabecalho: faixas(p.cabecalho), rodape: faixas(p.rodape),
  }
  porBase.set(base, modelo)
  return modelo
}

/** A numeração das páginas do tema: o formato e o número da primeira página. */
export function numeracaoDaPagina(p: PaginaTema | undefined): Secao["numeracao"] {
  if (!p?.numeracao && !p?.inicio) return null
  return { formato: p.numeracao ?? "arabico", reiniciar: p.inicio ?? null }
}

/** As colunas de quem não escolheu nenhuma: as do modelo do manual (no editor estreito, sempre uma). */
export const COLUNAS_PADRAO: Colunas = { n: modeloManual.colunas, vao: 6, fio: true }
const FIO_COLUNAS = modeloManual.linhaEntreColunas ?? "var(--line, #bea56f)"

export type EstiloDocumento = {
  corpoPt?: number
  fonteCorpo?: string
  fonteTitulo?: string
  entrelinha?: number
  recuoEm?: number
  espacamentoLinhas?: number
  alinhamento?: Alinhamento
  hifenizar?: boolean
  capitularAutomatica?: boolean
  tabelaLarguraToda?: boolean
  dimensoesImagem?: (src: string) => { largura: number; altura: number } | undefined
  /**
   * O Markdown que uma inclusão (`![[Nota]]`, `![[Nota#Seção]]`, `![[Nota#^bloco]]`) mostra, já sem o frontmatter;
   * null ou undefined: a nota não existe. Sem a função (o Tome sozinho), a inclusão mostra só o nome do alvo.
   */
  inclusao?: (alvo: string) => string | null | undefined
}

/** O alvo da inclusão, se o parágrafo é só uma inclusão (`![[Nota]]` sozinho na linha): ela vira os blocos da nota. */
export function inclusaoSozinha(no: Node): string | null {
  if (no.type.name !== "paragrafo" || no.childCount !== 1) return null
  const filho = no.firstChild!
  return filho.type.name === "inclusao" ? String(filho.attrs.alvo ?? "") : null
}

/** Quantas inclusões dentro de inclusões o Tome segue (uma nota que inclui a si mesma pararia aqui). */
const PROFUNDIDADE_INCLUSAO = 3
const INCLUSAO_AUSENTE = "#8a5a4a"

type Contexto = {
  esquerda: number
  direita: number
  largo?: boolean
  moldura?: Moldura
  marcador?: string
  subtipo?: "nota" | "celula" | "cabecalho" | "caixa" | "quadro"
  alinhamento?: Alinhamento
  inicial?: boolean
  /** Dentro de uma ficha de RPG (`[!magia]`…): o título e os rótulos ganham a cor da ficha. */
  ficha?: TipoFicha | "statblock"
}
const NORMAL: Contexto = { esquerda: 0, direita: 0 }
const RECUO_SUMARIO = mm(4)
/** As cores da ficha no papel (o ouro do livro impresso do Codex). */
const FICHA_COR = "#7a5a1e", FICHA_SUAVE = "#6d655c", FICHA_FUNDO = "#f6efdf", FICHA_FIO = "#c9a86a"
/** O valor do campo como texto: sem `*`, `_` nem os colchetes dos links (`[[Nota|Nome]]` vira "Nome"). */
const semMarkdown = (s: string) => s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_=~`]/g, "").trim()

/** As opções do bloco do sumário que o Tome usa (as do plugin Automatic Table of Contents): título e níveis. */
export function opcoesDoSumario(texto: string): { titulo: string; min: number; max: number } {
  const o = { titulo: "Sumário", min: 1, max: 6 }
  for (const linha of texto.split("\n")) {
    const m = /^\s*(title|minLevel|maxLevel)\s*:\s*(.*?)\s*$/.exec(linha)
    if (!m) continue
    if (m[1] === "title") o.titulo = m[2].replace(/^(["'])(.*)\1$/, "$2")
    else {
      const n = Number(m[2])
      if (Number.isInteger(n) && n >= 1 && n <= 6) o[m[1] === "minLevel" ? "min" : "max"] = n
    }
  }
  if (o.max < o.min) o.max = o.min
  return o
}
/** `notas`: do que o bloco depende além do nó: a nota de cada chamada e o texto de cada referência. */
type EntradaCache = { contexto: Contexto; notas: readonly (NotaRodape | string | undefined)[]; bloco: BlocoTexto }
/** A nota de cada chamada: pelo rótulo do Markdown (`[^x]`) ou pelo próprio nó da chamada na linha (`^[...]`). */
type Notas = ReadonlyMap<string | Node, NotaRodape>
const RECUO_NOTA = mm(4)
type OutroCache = { contexto: Contexto; dependeDe: readonly BlocoTexto[]; bloco: Bloco }

const atributo = (n: Node, nome: string): unknown => n.attrs[nome]
/** A aparência da imagem, ou null quando ela é a do arquivo (a pintura fica mais simples). */
function visualDe(no: Node): VisualImagem | null {
  const v = lerVisual(no.attrs)
  return (Object.keys(v) as (keyof VisualImagem)[]).every(k => v[k] === VISUAL_PADRAO[k]) ? null : v
}
const cadeia = (v: unknown): string => typeof v === "string" ? v : ""
const positivo = (v: unknown): number | undefined => typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined
const deQuebra = (v: unknown): Bloco["quebraAntes"] => v === "pagina" || v === "coluna" || v === "direita" ? v : null
function medidaDeParagrafo(no: Node, nome: string, min: number, max: number): number | undefined {
  const medida = atributo(no, nome)
  return typeof medida === "number" && medida >= min && medida <= max ? medida : undefined
}

function alinhar(v: unknown): Alinhamento | undefined {
  if (v === "esquerda" || v === "centro" || v === "direita" || v === "justificado") return v
}
function mesmoContexto(a: Contexto, b: Contexto): boolean {
  return a.esquerda === b.esquerda && a.direita === b.direita && a.largo === b.largo && a.moldura === b.moldura &&
    a.marcador === b.marcador && a.subtipo === b.subtipo && a.alinhamento === b.alinhamento && a.inicial === b.inicial && a.ficha === b.ficha
}

export class ConversorDocumento {
  private cache = new WeakMap<Node, EntradaCache[]>()
  private topo = new WeakMap<Node, { inicial: boolean; notas: Notas; blocos: Bloco[] }>()
  private grupos = new WeakMap<Node, { inicial: boolean; restaInicial: boolean; notas: Notas; sumario: object | null; blocos: Bloco[] }>()
  private notasAtivas: Notas = new Map()
  private chaveDaSecao = {}
  /** As chaves das seções depois da primeira, pela ordem: estáveis entre composições para o paginador reaproveitar. */
  private chavesSecoes: object[] = []
  private modelosColunas = new WeakMap<ModeloPagina, Map<string, ModeloPagina>>()
  private molduras = new WeakMap<Node, Moldura>()
  private definicoes = new WeakMap<Node, NotaRodape>()
  private notasNaArvore = new WeakMap<Node, readonly Node[]>()
  private chamadasNaArvore = new WeakMap<Node, readonly Node[]>()
  /** Os títulos e os blocos com âncora (`^id`), na ordem do texto: os destinos do sumário e das referências. */
  private marcosNaArvore = new WeakMap<Node, readonly Node[]>()
  private geradoNaArvore = new WeakMap<Node, boolean>()
  /** Os títulos do capítulo, para o sumário, e a página de cada um na última composição. */
  private titulosAtivos: readonly Node[] = []
  private marcosAtivos: readonly Node[] = []
  /** O destino de cada referência (pelo alvo do link), refeito quando os marcos mudam. */
  private destinos = new Map<string, { no: Node; titulo: string } | null>()
  private paginasDosAlvos: ReadonlyMap<Node, string> = new Map()
  private temGerado = false
  /** Troca quando o sumário precisa ser refeito (títulos ou páginas mudaram). */
  private estadoGerado = {}
  private sumarios = new WeakMap<Node, { estado: object; contexto: Contexto; blocos: Bloco[]; ficticios: Map<string, Node> }>()
  private outros = new WeakMap<Node, OutroCache[]>()
  /** Os blocos de cada inclusão, pelo Markdown que ela mostrava: o mesmo texto reaproveita os blocos já medidos. */
  private inclusoes = new WeakMap<Node, { md: string | null; com: boolean; contexto: Contexto; blocos: Bloco[] }>()
  /** Cada chave dos blocos de uma inclusão, e o parágrafo do documento que a inclui. */
  private donos = new WeakMap<object, Node>()
  private profundidade = 0
  private estilo: Required<Omit<EstiloDocumento, "dimensoesImagem" | "inclusao">>
  private origemEstilos: unknown = null
  private tema: EstilosDocumento["tema"] = {}
  private estilosParagrafo = new Map(catalogoEstilos(lerEstilos(null), "paragrafo").map(e => [e.id, e]))
  private estilosCaractere = new Map(catalogoEstilos(lerEstilos(null), "caractere").map(e => [e.id, e]))
  private modelos = new WeakMap<ModeloPagina, ModeloPagina>()

  constructor(private medidor: Medidor, private opcoes: EstiloDocumento = {}) {
    this.estilo = {
      corpoPt: positivo(opcoes.corpoPt) ?? 10.5,
      fonteCorpo: opcoes.fonteCorpo ?? FAMILIA_CORPO,
      fonteTitulo: opcoes.fonteTitulo ?? FAMILIA_TITULO,
      entrelinha: positivo(opcoes.entrelinha) ?? 1.4,
      recuoEm: opcoes.recuoEm ?? 0,
      espacamentoLinhas: opcoes.espacamentoLinhas ?? (opcoes.recuoEm ? 0 : 0.5),
      alinhamento: opcoes.alinhamento ?? "justificado",
      hifenizar: opcoes.hifenizar ?? (opcoes.alinhamento === undefined || opcoes.alinhamento === "justificado"),
      capitularAutomatica: opcoes.capitularAutomatica ?? false,
      tabelaLarguraToda: opcoes.tabelaLarguraToda ?? true,
    }
  }

  secao(doc: Node, opcoes: Partial<Omit<Secao, "blocos">> = {}): Secao {
    return this.secaoDeGrupos([doc], opcoes)
  }

  secaoDeGrupos(grupos: readonly Node[], opcoes: Partial<Omit<Secao, "blocos">> = {},
    preferencias: unknown = grupos[0]?.attrs.tomeEstilos): Secao {
    this.prepararEstilos(preferencias)
    const pagina = this.tema.pagina
    const modelo = opcoes.modelo ?? modeloDaPagina(pagina)
    return {
      chave: opcoes.chave ?? this.chaveDaSecao, comeca: "continua", numeracao: numeracaoDaPagina(pagina),
      semCabecalhoNaPrimeira: pagina?.primeiraSemCabecalho ?? true, equilibrar: false, ...opcoes,
      modelo: this.modeloDoTema(modelo), blocos: this.blocosDosGrupos(grupos),
    }
  }

  /**
   * Como `secaoDeGrupos`, mas dividido nas seções: as colunas e a página do tema do documento valem do começo, e cada
   * bloco do topo com `secao` abre ali uma seção (contínua, ou numa página nova com a página dela). `umaColuna`: o
   * editor estreito ignora as colunas (mas não as seções). `modeloPara`: o modelo de uma página de seção (o editor
   * estreita a folha como faz com a do documento).
   */
  secoesDeGrupos(grupos: readonly Node[], opcoes: Partial<Omit<Secao, "blocos">> = {},
    preferencias: unknown = grupos[0]?.attrs.tomeEstilos, umaColuna = false,
    modeloPara: (pagina: PaginaTema) => ModeloPagina = p => modeloDaPagina(p)): Secao[] {
    const base = this.secaoDeGrupos(grupos, opcoes, preferencias)
    const modelo = (m: ModeloPagina, c: Colunas | undefined) => this.modeloComColunas(m, umaColuna ? { n: 1 } : c)
    const marcas = new Map<object, MarcaSecao>()
    for (const grupo of grupos) grupo.forEach(no => {
      const m = lerSecao(no.attrs.secao)
      if (m) marcas.set(no, m)
    })
    if (!marcas.size) return [{ ...base, modelo: modelo(base.modelo, this.tema.colunas) }]
    type Parte = { colunas: Colunas | undefined; comeca: Secao["comeca"]; pagina?: PaginaTema; blocos: Bloco[] }
    const partes: Parte[] = [{ colunas: this.tema.colunas, comeca: base.comeca, blocos: [] }]
    for (const bloco of base.blocos) {
      const m = marcas.get(bloco.chave)
      if (m) {
        marcas.delete(bloco.chave)
        const atual = partes.at(-1)!
        // No começo do capítulo a seção já abre numa página nova: só valem as colunas e a página.
        if (!atual.blocos.length) Object.assign(atual, { colunas: m.colunas ?? atual.colunas, pagina: m.pagina ?? atual.pagina })
        else partes.push({ colunas: m.colunas ?? atual.colunas, comeca: m.comeca ?? "continua", pagina: m.comeca ? m.pagina : atual.pagina, blocos: [] })
      }
      partes.at(-1)!.blocos.push(bloco)
    }
    // Como no Word: as colunas só se equilibram quando uma quebra de seção contínua termina a seção. No fim do
    // capítulo, a primeira coluna enche antes e a segunda recebe o que sobra.
    const equilibrar = (i: number) => i < partes.length - 1 && partes[i + 1].comeca === "continua"
    const folha = (p: Parte) => p.pagina ? modeloPara(p.pagina) : base.modelo
    return partes.map((p, i) => i === 0 ? { ...base, equilibrar: equilibrar(i), modelo: modelo(folha(p), p.colunas), blocos: p.blocos } : {
      ...base, chave: this.chavesSecoes[i - 1] ??= {}, comeca: p.comeca, semCabecalhoNaPrimeira: false, equilibrar: equilibrar(i),
      numeracao: p.pagina && p.comeca !== "continua" && (p.pagina.numeracao || p.pagina.inicio) ? numeracaoDaPagina(p.pagina)
        : base.numeracao ? { formato: base.numeracao.formato } : null,
      modelo: modelo(folha(p), p.colunas), blocos: p.blocos,
    })
  }

  private modeloComColunas(modelo: ModeloPagina, c: Colunas | undefined): ModeloPagina {
    if (!c) return modelo
    let mapa = this.modelosColunas.get(modelo)
    if (!mapa) this.modelosColunas.set(modelo, mapa = new Map())
    const k = c.n + "|" + (c.vao ?? "") + "|" + (c.fio ?? "")
    let pronto = mapa.get(k)
    if (!pronto) {
      pronto = { ...modelo, colunas: c.n, vao: c.vao === undefined ? modelo.vao : mm(c.vao),
        linhaEntreColunas: c.fio === undefined ? modelo.linhaEntreColunas : c.fio ? modelo.linhaEntreColunas ?? FIO_COLUNAS : null }
      mapa.set(k, pronto)
    }
    return pronto
  }

  blocos(doc: Node): Bloco[] {
    this.prepararEstilos(doc.attrs.tomeEstilos)
    return this.blocosDosGrupos([doc])
  }

  private prepararEstilos(preferencias: unknown) {
    if ((preferencias ?? null) === this.origemEstilos) return
    this.origemEstilos = preferencias ?? null
    const config = lerEstilos(preferencias)
    this.tema = config.tema
    this.estilosParagrafo = new Map(catalogoEstilos(config, "paragrafo").map(e => [e.id, e]))
    this.estilosCaractere = new Map(catalogoEstilos(config, "caractere").map(e => [e.id, e]))
    this.cache = new WeakMap()
    this.topo = new WeakMap()
    this.grupos = new WeakMap()
    this.definicoes = new WeakMap()
    this.sumarios = new WeakMap()
    this.outros = new WeakMap()
    this.inclusoes = new WeakMap()
    this.modelos = new WeakMap()
  }

  private modeloDoTema(modelo: ModeloPagina): ModeloPagina {
    if (!this.tema.papel && !this.tema.texto) return modelo
    let pronto = this.modelos.get(modelo)
    if (!pronto) {
      pronto = { ...modelo, corPapel: this.tema.papel ?? modelo.corPapel, corTexto: this.tema.texto ?? modelo.corTexto }
      this.modelos.set(modelo, pronto)
    }
    return pronto
  }

  private blocosDosGrupos(grupos: readonly Node[]): Bloco[] {
    const marcos: Node[] = []
    let temGerado = false
    for (const grupo of grupos) {
      for (const marco of this.marcos(grupo)) marcos.push(marco)
      if (this.contemGerado(grupo)) temGerado = true
    }
    if (marcos.length !== this.marcosAtivos.length || marcos.some((t, i) => t !== this.marcosAtivos[i])) {
      this.marcosAtivos = marcos
      this.titulosAtivos = marcos.filter(m => m.type === nos.titulo)
      this.destinos = new Map()
      this.estadoGerado = {}
    }
    this.temGerado = temGerado
    const definicoes = new Map<string, Node>()
    for (const grupo of grupos) for (const no of this.nosDeNota(grupo)) definicoes.set(cadeia(atributo(no, "rotulo")), no)
    // Como no Obsidian, as notas são numeradas na ordem da primeira chamada, seja qual for o rótulo do Markdown.
    const referencias = new Map<string | Node, NotaRodape>()
    let numero = 0
    for (const grupo of grupos) for (const chamada of this.chamadas(grupo)) {
      const rotulo = cadeia(atributo(chamada, "rotulo")), inline = atributo(chamada, "texto")
      if (typeof inline === "string") referencias.set(chamada, this.nota(chamada, String(++numero), inline))
      else if (!referencias.has(rotulo) && definicoes.has(rotulo)) referencias.set(rotulo, this.nota(definicoes.get(rotulo)!, String(++numero)))
    }
    if (referencias.size !== this.notasAtivas.size ||
      [...referencias].some(([rotulo, nota]) => this.notasAtivas.get(rotulo) !== nota)) this.notasAtivas = referencias
    const notas = this.notasAtivas
    const resultado: Bloco[] = []
    let inicial = true
    for (const grupo of grupos) {
      const pronto = this.blocosDoGrupo(grupo, inicial, notas)
      for (const bloco of pronto.blocos) resultado.push(bloco)
      inicial = pronto.restaInicial
    }
    return resultado
  }

  private blocosDoGrupo(doc: Node, inicial: boolean, notas: Notas) {
    const guardado = this.grupos.get(doc)
    const sumario = this.contemGerado(doc) ? this.estadoGerado : null
    if (guardado?.inicial === inicial && guardado.notas === notas && guardado.sumario === sumario) return guardado
    const entradaInicial = inicial
    const resultado: Bloco[] = []
    doc.forEach(no => {
      let pronto = this.topo.get(no)
      if (!pronto || pronto.inicial !== inicial || pronto.notas !== notas || this.contemGerado(no)) {
        const blocos: Bloco[] = []
        this.acrescentar(no, inicial ? { ...NORMAL, inicial: true } : NORMAL, notas, blocos)
        pronto = { inicial, notas, blocos }
        this.topo.set(no, pronto)
      }
      for (const bloco of pronto.blocos) resultado.push(bloco)
      if (inicial && no.type === nos.paragrafo && no.textContent.trim()) inicial = false
    })
    const grupo = { inicial: entradaInicial, restaInicial: inicial, notas, sumario, blocos: resultado }
    this.grupos.set(doc, grupo)
    return grupo
  }

  private nosDeNota(no: Node): readonly Node[] {
    const pronto = this.notasNaArvore.get(no)
    if (pronto) return pronto
    if (no.type === nos.nota) return [no]
    if (no.isTextblock || no.isLeaf) return []
    const resultado: Node[] = []
    no.forEach(filho => resultado.push(...this.nosDeNota(filho)))
    this.notasNaArvore.set(no, resultado)
    return resultado
  }

  /** As chamadas de nota fora das definições, na ordem do texto. */
  private chamadas(no: Node): readonly Node[] {
    const pronto = this.chamadasNaArvore.get(no)
    if (pronto) return pronto
    let resultado: Node[] = []
    if (no.type === nos.nota_ref) resultado = [no]
    else if (no.type !== nos.nota && !no.isLeaf) no.forEach(filho => resultado.push(...this.chamadas(filho)))
    if (!no.isLeaf) this.chamadasNaArvore.set(no, resultado)
    return resultado
  }

  private marcos(no: Node): readonly Node[] {
    if (no.isTextblock) return no.type === nos.titulo || atributo(no, "ancora") ? [no] : []
    if (no.isLeaf) return []
    const pronto = this.marcosNaArvore.get(no)
    if (pronto) return pronto
    const resultado: Node[] = []
    if (no.type !== nos.nota) no.forEach(filho => resultado.push(...this.marcos(filho)))
    this.marcosNaArvore.set(no, resultado)
    return resultado
  }

  /** O lugar a que o alvo de uma referência leva: um título (`#Título`, ou `#A#B`) ou um bloco com âncora (`#^id`). */
  private destino(alvo: string): { no: Node; titulo: string } | null {
    let pronto = this.destinos.get(alvo)
    if (pronto !== undefined) return pronto
    pronto = null
    const normal = (s: string) => s.replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR")
    if (alvo.startsWith("#^")) {
      const id = alvo.slice(2)
      let secao: Node | null = null
      for (const m of this.marcosAtivos) {
        if (m.type === nos.titulo) secao = m
        if (atributo(m, "ancora") === id) {
          pronto = { no: m, titulo: (m.type === nos.titulo ? m : secao)?.textContent ?? id }
          break
        }
      }
    } else {
      const nome = normal(alvo.slice(1).split("#").at(-1) ?? "")
      const t = this.titulosAtivos.find(t => normal(t.textContent) === nome)
      if (t) pronto = { no: t, titulo: t.textContent }
    }
    this.destinos.set(alvo, pronto)
    return pronto
  }

  /** O texto que a referência mostra: o título do destino, a página ou os dois. */
  private textoDaReferencia(no: Node): string {
    const alvo = cadeia(atributo(no, "alvo")), d = this.destino(alvo)
    const titulo = d?.titulo || alvo.replace(/^#\^?/, "")
    const pagina = (d && this.paginasDosAlvos.get(d.no)) || "?"
    const mostrar = atributo(no, "mostrar")
    return mostrar === "pagina" ? pagina : mostrar === "ambos" ? `${titulo}, p. ${pagina}` : titulo
  }

  /** Se há ali um sumário ou uma referência: o que muda quando os títulos ou as páginas mudam. */
  private contemGerado(no: Node): boolean {
    if (no.type === nos.sumario || no.type === nos.referencia || no.type === nos.inclusao) return true
    if (no.isLeaf) return false
    let pronto = this.geradoNaArvore.get(no)
    if (pronto === undefined) {
      pronto = false
      no.forEach(filho => { if (!pronto && this.contemGerado(filho)) pronto = true })
      this.geradoNaArvore.set(no, pronto)
    }
    return pronto
  }

  /**
   * Depois de compor, a página de cada título. Se mudou, o sumário é refeito, e quem compõe compõe de novo (o
   * sumário só muda o número, então o resto da composição se repete e o recompor para logo).
   */
  atualizarPaginas(composto: { paginas: readonly Pagina[] }): boolean {
    if (!this.temGerado) return false
    const alvo = new Set(this.marcosAtivos), paginas = new Map<Node, string>()
    for (const pagina of composto.paginas) for (const l of linhasDaPagina(pagina)) {
      const chave = l.bloco.chave as Node
      if (alvo.has(chave) && !paginas.has(chave)) paginas.set(chave, pagina.rotulo)
    }
    const antes = this.paginasDosAlvos
    if (paginas.size === antes.size && [...paginas].every(([t, p]) => antes.get(t) === p)) return false
    this.paginasDosAlvos = paginas
    this.estadoGerado = {}
    return true
  }

  /**
   * Um parágrafo fora do documento, para o texto que o Tome gera. A mesma posição com o mesmo texto reaproveita o nó
   * (e o bloco já medido); duas posições nunca dividem um bloco.
   */
  private ficticio(chave: string, texto: string, anteriores: ReadonlyMap<string, Node>, usados: Map<string, Node>): Node {
    let no = anteriores.get(chave)
    if (no?.textContent !== texto) no = nos.paragrafo.create(null, texto ? esquema.text(texto) : undefined)
    usados.set(chave, no)
    return no
  }

  private sumario(no: Node, c: Contexto): Bloco[] {
    const guardado = this.sumarios.get(no)
    if (guardado?.estado === this.estadoGerado && mesmoContexto(guardado.contexto, c)) return guardado.blocos
    const { titulo, min, max } = opcoesDoSumario(cadeia(atributo(no, "opcoes")))
    const usados = new Map<string, Node>()
    const gerar = (texto: string, contexto: Contexto) => {
      const bloco = this.texto(this.ficticio(String(usados.size), texto, guardado?.ficticios ?? new Map(), usados), contexto, new Map())
      bloco.gerado = true
      return bloco
    }
    const linhas: BlocoTabela["linhas"] = []
    if (titulo) linhas.push({ celulas: [{ blocos: [gerar(titulo, { ...NORMAL, subtipo: "caixa", alinhamento: "esquerda" })], colspan: 2, cabecalho: false }] })
    for (const t of this.titulosAtivos) {
      const nivel = positivo(atributo(t, "nivel")) ?? 1
      if (nivel < min || nivel > max) continue
      linhas.push({ celulas: [
        { blocos: [gerar(t.textContent, { ...NORMAL, alinhamento: "esquerda", esquerda: (nivel - min) * RECUO_SUMARIO })], colspan: 1, cabecalho: false },
        { blocos: [gerar(this.paginasDosAlvos.get(t) ?? "", { ...NORMAL, alinhamento: "direita" })], colspan: 1, cabecalho: false },
      ] })
    }
    const blocos: Bloco[] = [{
      chave: no, largo: c.largo, moldura: c.moldura, tipo: "tabela", linhas, cabecalhos: 0, repetirCabecalho: false,
      larguraToda: true, preenchimento: mm(0.8), antes: mm(2), depois: mm(2), semBordas: true,
    }]
    this.sumarios.set(no, { estado: this.estadoGerado, contexto: c, blocos, ficticios: usados })
    return blocos
  }

  /**
   * A nota (ou o trecho dela) incluída: o Markdown que o anfitrião dá vira blocos comuns, com tabelas, caixas e listas,
   * mas como texto gerado, sem cursor. As imagens da nota incluída ficam de fora (elas moram no editor, não no papel).
   * Sem a nota, uma linha diz o que falta. Os blocos se refazem quando o Markdown muda (`atualizarInclusoes`).
   */
  private inclusao(no: Node, alvo: string, c: Contexto): Bloco[] {
    const com = !!this.opcoes.inclusao
    const md = this.opcoes.inclusao?.(alvo) ?? null
    const guardado = this.inclusoes.get(no)
    if (guardado && guardado.md === md && guardado.com === com && mesmoContexto(guardado.contexto, c)) return guardado.blocos
    const dentro: Contexto = { ...c, inicial: false }
    let blocos: Bloco[] = []
    if (md !== null) {
      this.profundidade++
      try {
        lerMarkdown(md).doc.forEach(filho => this.acrescentar(filho, dentro, new Map(), blocos))
      } finally { this.profundidade-- }
      blocos = blocos.filter(b => b.tipo === "texto" || b.tipo === "tabela")
    }
    // Sem a nota (ou com uma nota só de imagens), uma linha no lugar: o parágrafo da inclusão precisa de um lugar na página.
    if (!blocos.length) {
      const nome = alvo.replace(/^#/, "") || "nota"
      const texto = !com ? `Incluído do cofre: ${nome}` : md === null ? `Nota incluída não encontrada: ${nome}` : `Incluído: ${nome}`
      blocos.push(this.texto(nos.paragrafo.create(null, esquema.text(texto, [
        esquema.marks.italico.create(), esquema.marks.estilo_texto.create({ cor: INCLUSAO_AUSENTE })])), { ...dentro, alinhamento: "esquerda" }, new Map()))
    }
    for (const b of blocos) this.marcarIncluido(b, no)
    this.inclusoes.set(no, { md, com, contexto: c, blocos })
    return blocos
  }

  private marcarIncluido(b: Bloco, dono: Node) {
    b.incluidoDe = dono
    this.donos.set(b.chave, dono)
    // Um título da nota incluída não vira o capítulo corrente do cabeçalho nem entra no sumário.
    if (b.tipo === "texto") Object.assign(b, { gerado: true, titulo: null })
    else if (b.tipo === "tabela") for (const linha of b.linhas) for (const celula of linha.celulas) for (const t of celula.blocos) {
      t.gerado = true
      this.donos.set(t.chave, dono)
    }
  }

  /** O parágrafo do documento que inclui o bloco desta chave, quando ele vem de uma inclusão. */
  donoDaInclusao(chave: object): Node | undefined { return this.donos.get(chave) }

  /** As notas incluídas mudaram no anfitrião: a próxima composição pergunta o Markdown de novo. */
  atualizarInclusoes(): void { this.estadoGerado = {} }

  /**
   * Os campos da ficha no papel, como no livro impresso do Codex: os rótulos óbvios somem ("3 PM · Feitiço"), a criatura
   * ganha a linha de atributos, e os outros campos saem com o rótulo em versalete. É texto gerado (sem cursor): clicar
   * seleciona os campos, que se editam no inspetor.
   */
  private camposDaFicha(no: Node, tipo: TipoFicha | "statblock", c: Contexto): Bloco {
    return this.blocoGuardado(no, c, () => {
      const lista = atributo(no, "campos")
      const campos = (Array.isArray(lista) ? lista : []).filter((x): x is CampoFicha =>
        !!x && typeof (x as CampoFicha).rotulo === "string" && typeof (x as CampoFicha).valor === "string")
      const { etiquetas, atributos, campos: outros } = separarCampos(tipo, campos.map(x => ({ rotulo: semMarkdown(x.rotulo), valor: semMarkdown(x.valor) })))
      const texto = (partes: { texto: string; rotulo?: boolean }[], contexto: Contexto, italico = false) => {
        const filhos = partes.filter(p => p.texto).map(p => esquema.text(p.texto, p.rotulo
          ? [esquema.marks.negrito.create(), esquema.marks.estilo_texto.create({ cor: FICHA_COR, versalete: true })]
          : italico ? [esquema.marks.italico.create(), esquema.marks.estilo_texto.create({ cor: FICHA_SUAVE })] : []))
        const bloco = this.texto(nos.paragrafo.create(null, filhos), contexto, new Map())
        bloco.gerado = true
        return bloco
      }
      // A tabela ocupa a caixa inteira; o texto dela recua como o título e o corpo da ficha.
      const base: Contexto = { ...c, subtipo: "celula", esquerda: ESPACO_CAIXA, direita: ESPACO_CAIXA, alinhamento: "esquerda" }
      const linhas: BlocoTabela["linhas"] = []
      const largura = Math.max(1, atributos.length)
      if (etiquetas.length) linhas.push({ celulas: [{ blocos: [texto([{ texto: etiquetas.join(" · ") }], base, true)], colspan: largura, cabecalho: false }] })
      if (atributos.length) linhas.push({ celulas: atributos.map(a => ({
        blocos: [texto([{ texto: a.rotulo, rotulo: true }, { texto: "\n" + a.valor }], { ...base, alinhamento: "centro" })], colspan: 1, cabecalho: false,
      })) })
      if (outros.length) linhas.push({ celulas: [{ blocos: [texto(outros.flatMap((campo, i) => [
        ...i ? [{ texto: " · " }] : [], { texto: campo.rotulo, rotulo: true }, { texto: " " + campo.valor }]), base)], colspan: largura, cabecalho: false }] })
      return {
        chave: no, largo: c.largo, moldura: c.moldura, tipo: "tabela", linhas, cabecalhos: 0, repetirCabecalho: false,
        larguraToda: true, preenchimento: mm(0.4), antes: 0, depois: mm(1.5), semBordas: true,
      }
    })
  }

  /**
   * A caixa de texto (`> [!quadro]`): o texto de dentro sai como parágrafos comuns, sem recuo, e a caixa vira um objeto
   * posto como uma imagem. Só o texto entra (parágrafos, títulos e listas); uma imagem ou tabela dentro dela não aparece.
   */
  private quadro(no: Node, c: Contexto, notas: Notas): Bloco {
    const q = lerQuadro(atributo(no, "quadro"))
    const dentro: Contexto = { esquerda: 0, direita: 0, subtipo: "quadro", inicial: false }
    const internos: Bloco[] = []
    no.forEach(filho => {
      if (filho.type === nos.ficha_campos || filho.type === nos.caixa_titulo && !filho.textContent.trim()) return
      if (filho.type === nos.caixa_titulo) internos.push(this.texto(filho, dentro, notas))
      else this.acrescentar(filho, dentro, notas, internos)
    })
    const textos = internos.filter((b): b is BlocoTexto => b.tipo === "texto")
    return this.blocoGuardado(no, c, (): BlocoQuadro => {
      // A caixa com posição livre fica em quadrado por padrão: o fundo dela é pintado no papel, sob todo o texto.
      const volta = voltaEfetiva({ volta: q.volta, livre: q.livre }, q.posicao)
      const valida = volta === "frente" ? "quadrado" : volta
      const livre = q.livre ? { x: mm(q.livre.x), y: mm(q.livre.y) } : null
      const ponta = q.forma === "balao" || q.forma === "pensamento" ? mm(5) : 0
      return {
        chave: no, largo: c.largo, moldura: c.moldura, tipo: "quadro", blocos: textos, largura: mm(q.largura),
        altura: q.altura ? mm(q.altura) : null, preenchimento: mm(q.margem), forma: q.forma, fundo: q.fundo, contorno: q.contorno,
        espessura: pt(q.espessura), cauda: q.cauda, alinhamento: q.posicao,
        flutua: valida === "quadrado" && q.posicao !== "centro" ? q.posicao : null, volta: valida, livre, camada: q.camada,
        antes: livre ? 0 : mm(3) + (q.cauda.startsWith("cima") ? ponta : 0), depois: livre ? 0 : mm(3) + (q.cauda.startsWith("baixo") ? ponta : 0),
        margem: mm(3) + ponta,
      }
    }, textos)
  }

  private blocoGuardado(no: Node, contexto: Contexto, criar: () => Bloco, dependeDe: readonly BlocoTexto[] = []): Bloco {
    const anteriores = this.outros.get(no) ?? []
    const existente = anteriores.find(e => mesmoContexto(contexto, e.contexto) &&
      dependeDe.length === e.dependeDe.length && dependeDe.every((b, i) => b === e.dependeDe[i]))
    if (existente) return existente.bloco
    const bloco = criar()
    this.outros.set(no, [{ contexto, dependeDe, bloco }, ...anteriores.slice(0, 7)])
    return bloco
  }

  private nota(no: Node, rotulo: string, inline?: string): NotaRodape {
    let nota = this.definicoes.get(no)
    if (nota?.rotulo === rotulo) return nota
    const blocos: Bloco[] = []
    const doc = inline === undefined ? no : lerMarkdown(inline).doc
    // O número fica pendurado à esquerda da primeira linha, como o marcador de uma lista.
    doc.forEach((filho, _o, i) => this.acrescentar(filho,
      { ...NORMAL, subtipo: "nota", esquerda: RECUO_NOTA, marcador: i === 0 ? rotulo : undefined }, new Map(), blocos))
    nota = { rotulo, blocos: blocos.filter((b): b is BlocoTexto => b.tipo === "texto") }
    if (inline !== undefined) {
      nota.naLinha = true
      for (const b of nota.blocos) b.gerado = true
    }
    this.definicoes.set(no, nota)
    return nota
  }

  private moldura(no: Node, tipo: string): Moldura {
    let moldura = this.molduras.get(no)
    if (!moldura) {
      moldura = tipoDaFicha(tipo)
        // A ficha: papel dourado claro com o fio fino em volta, como a ficha do livro impresso do Codex.
        ? { id: no, tipo, manterJunto: true, fundo: FICHA_FUNDO, borda: FICHA_FIO }
        : { id: no, tipo, manterJunto: tipo !== "citacao",
          bordaEsquerda: "var(--line-strong, #99814e)", fundo: tipo === "citacao" ? null : "var(--panel-2, #f0e5cc)" }
      this.molduras.set(no, moldura)
    }
    return moldura
  }

  private acrescentar(no: Node, c: Contexto, notas: Notas, destino: Bloco[]): void {
    if (no.type === nos.nota) return
    const alvo = inclusaoSozinha(no)
    if (alvo !== null && this.profundidade < PROFUNDIDADE_INCLUSAO) { for (const b of this.inclusao(no, alvo, c)) destino.push(b); return }
    if (no.type === nos.sumario) { for (const b of this.sumario(no, c)) destino.push(b); return }
    if (no.type === nos.lista || no.type === nos.lista_numerada) {
      const simbolo = cadeia(atributo(no, "marcadorVisual"))
      const numero = atributo(no, "inicio")
      const inicio = typeof numero === "number" && Number.isSafeInteger(numero) && numero >= 0 ? numero : 1
      const separador = (atributo(no, "separadorVisual") ?? atributo(no, "separador")) === ")" ? ")" : "."
      no.forEach((item, _, i) => {
        const tarefa = atributo(item, "tarefa")
        const marcador = typeof tarefa === "boolean" ? (tarefa ? "☑" : "☐")
          : no.type === nos.lista_numerada ? `${inicio + i}${separador}` : SIMBOLOS.has(simbolo) ? simbolo : "•"
        item.forEach((filho, _, k) => this.acrescentar(filho, {
          ...c, inicial: false, esquerda: c.esquerda + ESPACO_LISTA, marcador: k === 0 ? marcador : undefined,
        }, notas, destino))
      })
      return
    }
    if (no.type === nos.caixa && cadeia(atributo(no, "tipo")) === TIPO_QUADRO) {
      destino.push(this.quadro(no, c, notas))
      return
    }
    if (no.type === nos.citacao || no.type === nos.caixa) {
      const tipo = no.type === nos.citacao ? "citacao" : cadeia(atributo(no, "tipo"))
      const largo = c.largo || ["largo", "livro-largo", "largura-toda"].includes(tipo)
      const moldura = largo ? c.moldura : this.moldura(no, tipo)
      const ficha = no.type === nos.caixa ? tipoDaFicha(tipo) ?? undefined : undefined
      no.forEach(filho => {
        if (filho.type === nos.caixa_titulo && !filho.textContent.trim()) return
        const dentro: Contexto = {
          ...c, largo, moldura, inicial: false, esquerda: c.esquerda + (largo ? 0 : ESPACO_CAIXA),
          direita: c.direita + (largo ? 0 : ESPACO_CAIXA), subtipo: filho.type === nos.caixa_titulo ? "caixa" : c.subtipo,
          ...(ficha ? { ficha } : {}),
        }
        if (filho.type === nos.ficha_campos) { if (ficha) destino.push(this.camposDaFicha(filho, ficha, dentro)); return }
        this.acrescentar(filho, dentro, notas, destino)
      })
      return
    }
    const comum = { chave: no, largo: c.largo, moldura: c.moldura, quebraAntes: deQuebra(atributo(no, "quebraAntes")) }
    if (no.type === nos.regua) {
      destino.push(this.blocoGuardado(no, c, () => ({ ...comum, tipo: "regua", antes: mm(3), depois: mm(3), cor: "var(--line, #bea56f)" })))
      return
    }
    if (no.type === nos.tabela) {
      const alinhamentos = atributo(no, "alinhamentos")
      const linhas = [] as { celulas: CelulaTabela[] }[]
      let cabecalhos = 0
      // A grade diz em que coluna cada célula começa, contando as que descem de linhas de cima (rowspan).
      for (const fila of grade(no).linhas) {
        const celulas: CelulaTabela[] = []
        for (const { celula, coluna, colspan, rowspan } of fila) {
          const cabecalho = celula.type === nos.cabecalho
          const alinhamento = Array.isArray(alinhamentos) ? alinhar(alinhamentos[coluna]) : undefined
          const p = this.texto(celula.firstChild!, { ...NORMAL, subtipo: cabecalho ? "cabecalho" : "celula", alinhamento }, notas)
          celulas.push({
            blocos: [p], colspan, rowspan, coluna, cabecalho, fundo: cor(atributo(celula, "fundo")),
            bordas: bordasDaCelula(atributo(celula, "bordas")), vertical: verticalDaCelula(atributo(celula, "vertical")),
          })
        }
        if (cabecalhos === linhas.length && celulas.every(celula => celula.cabecalho)) cabecalhos++
        linhas.push({ celulas })
      }
      const dependeDe = linhas.flatMap(l => l.celulas.flatMap(celula => celula.blocos))
      const ajuste = atributo(no, "ajuste")
      destino.push(this.blocoGuardado(no, c, () => ({
        ...comum, tipo: "tabela", linhas, cabecalhos, repetirCabecalho: atributo(no, "repetirCabecalho") !== false,
        larguraToda: c.largo || (ajuste === "conteudo" ? false : ajuste === "pagina" ? true : this.estilo.tabelaLarguraToda),
        larguras: largurasDaTabela(atributo(no, "larguras"), grade(no).colunas),
        estilo: estiloDaTabela(atributo(no, "estilo")), borda: cor(atributo(no, "corBorda")),
        preenchimento: mm(2), antes: mm(2), depois: mm(2),
      }), dependeDe))
      return
    }
    if (no.type === nos.paragrafo && no.childCount === 1 && no.firstChild?.type === nos.imagem && c.subtipo !== "nota" && c.subtipo !== "quadro") {
      const imagem = no.firstChild, posicao = atributo(imagem, "posicao")
      const src = cadeia(atributo(imagem, "src"))
      destino.push(this.blocoGuardado(no, c, (): BlocoImagem => {
        const visual = visualDe(imagem), volta = voltaEfetiva(visual ?? VISUAL_PADRAO, posicao)
        const livre = visual?.livre ? { x: mm(visual.livre.x), y: mm(visual.livre.y) } : null
        const lado = posicao === "esquerda" || posicao === "direita" ? posicao : null
        return {
          ...comum, tipo: "imagem", src, alt: cadeia(atributo(imagem, "alt")),
          ...this.dimensoes(imagem, src, mm(55), visual?.recorte), largo: c.largo || !livre && posicao === "largo",
          alinhamento: lado ?? "centro", flutua: volta === "quadrado" ? lado : null, volta, livre, camada: visual?.camada ?? 0, visual,
          antes: livre ? 0 : mm(3), depois: livre ? 0 : mm(3), margem: mm(2),
        }
      }))
      return
    }
    if (no.type === nos.bruto) {
      const md = cadeia(atributo(no, "md"))
      if (/^\s*<!--[\s\S]*-->\s*$|^\s*%%[\s\S]*%%\s*$/u.test(md)) return
    }
    destino.push(this.texto(no, c, notas))
  }

  /** O quadro da imagem (já recortada): o tamanho do `.md`, ou o do arquivo, na proporção do que sobra do recorte. */
  private dimensoes(no: Node, src: string, padrao: number, recorte?: Recorte | null) {
    const l = positivo(atributo(no, "largura")), h = positivo(atributo(no, "altura"))
    const bruto = this.opcoes.dimensoesImagem?.(src)
    const fl = recorte ? 1 - recorte.esquerda - recorte.direita : 1, fa = recorte ? 1 - recorte.cima - recorte.baixo : 1
    const original = bruto && { largura: bruto.largura * fl, altura: bruto.altura * fa }
    const proporcional = original && original.largura > 0 && original.altura > 0 ? original.altura / original.largura : 0.65
    const largura = l ?? (h ? h / proporcional : original?.largura ?? padrao)
    const altura = h ?? largura * proporcional
    const escala = Math.min(1, mm(150) / altura)
    return { largura: largura * escala, altura: altura * escala }
  }

  private texto(no: Node, c: Contexto, notas: Notas): BlocoTexto {
    const anteriores = this.cache.get(no) ?? []
    const semChamadas = anteriores.find(e => e.notas.length === 0 && mesmoContexto(c, e.contexto))
    if (semChamadas) return semChamadas.bloco
    const chamadas = new Map<Node, NotaRodape | string | undefined>()
    no.forEach(filho => {
      if (filho.type === nos.referencia) chamadas.set(filho, this.textoDaReferencia(filho))
      if (filho.type !== nos.nota_ref) return
      chamadas.set(filho, notas.get(typeof atributo(filho, "texto") === "string" ? filho : cadeia(atributo(filho, "rotulo"))))
    })
    const deps = [...chamadas.values()]
    const pronto = anteriores.find(e => mesmoContexto(c, e.contexto) && e.notas.length === deps.length && deps.every((v, i) => v === e.notas[i]))
    if (pronto) return pronto.bloco

    const nivel = no.type === nos.titulo ? positivo(atributo(no, "nivel")) ?? 1 : 0
    const nomePar = cadeia(atributo(no, "estilo")) || (nivel ? "titulo-" + nivel : no.type === nos.paragrafo && !c.subtipo ? "normal" : "")
    const estiloPar = this.estilosParagrafo.get(nomePar)
    const codigo = no.type === nos.bloco_codigo
    const literal = no.type === nos.bruto ? cadeia(atributo(no, "md")) :
      no.type === nos.matematica_bloco ? cadeia(atributo(no, "tex")) : null
    const tamanho = pt(estiloPar?.tamanho ?? (nivel === 1 ? 24 : nivel === 2 ? 16 : nivel ? 13 : c.ficha && c.subtipo === "caixa" ? this.estilo.corpoPt * 1.1 :
      c.subtipo === "cabecalho" || codigo ? 8 : c.subtipo === "celula" || c.subtipo === "nota" ? 9 : this.estilo.corpoPt))
    const fatorEntrelinha = medidaDeParagrafo(no, "entrelinha", 1, 3) ?? (nivel === 1 ? 1.15 : this.estilo.entrelinha)
    let maiorCorpo = tamanho
    const recuo = medidaDeParagrafo(no, "recuo", 0, 30)
    const espacoAntes = medidaDeParagrafo(no, "espacoAntes", 0, 48)
    const espacoDepois = medidaDeParagrafo(no, "espacoDepois", 0, 48)
    const tituloDaFicha = !!c.ficha && c.subtipo === "caixa"
    const fonteTema = estiloPar?.fonte ?? (nivel || tituloDaFicha ? this.tema.titulos : this.tema.corpo)
    const familia = codigo ? "monospace" : fonteTema ? familiaDoTema(fonteTema) : nivel || tituloDaFicha ? this.estilo.fonteTitulo : this.estilo.fonteCorpo
    const alinhamento = alinhar(atributo(no, "alinhamento")) ?? c.alinhamento ??
      (nivel || codigo || literal !== null || c.subtipo ? "esquerda" : this.estilo.alinhamento)
    const forte = estiloPar?.negrito ?? (!!nivel || c.subtipo === "caixa" || c.subtipo === "cabecalho")
    const fonte = `${estiloPar?.italico ? "italic " : ""}${forte ? 700 : 400} ${tamanho}px ${familia}`
    const corBase = estiloPar?.cor ?? (tituloDaFicha ? FICHA_COR : this.tema.texto ?? null)
    const trechos: Trecho[] = []
    let posicoes: number[] | undefined, referencias: Map<number, NotaRodape> | undefined
    let texto = ""
    const incluir = (s: string, de: number, ate: number, aparencia: Omit<Trecho, "de" | "ate">) => {
      if (!s) return
      const inicio = texto.length
      if (!posicoes && (inicio !== de || s.length !== ate - de)) {
        posicoes = Array.from({ length: inicio + 1 }, (_, i) => i)
      }
      if (posicoes) {
        posicoes[inicio] = de
        for (let i = 1; i <= s.length; i++) posicoes.push(de + (i === s.length ? ate - de : Math.min(i, Math.max(0, ate - de - 1))))
      }
      texto += s
      trechos.push({ ...aparencia, de: inicio, ate: texto.length })
    }
    if (literal !== null) incluir(literal, 0, no.nodeSize, { fonte, cor: corBase })
    no.forEach((filho, posicao) => {
      const ate = posicao + filho.nodeSize
      if (filho.isText && !filho.marks.length) {
        incluir(filho.text ?? "", posicao, ate, { fonte, cor: corBase })
        return
      }
      if (filho.type === nos.comentario) return
      const marcas = filho.marks.map(m => m.type.name)
      const estilo = filho.marks.find(m => m.type.name === "estilo_texto")
      const nome = filho.marks.find(m => m.type.name === "estilo_nome")?.attrs.id
      const estiloChar = nome ? this.estilosCaractere.get(cadeia(nome)) : undefined
      const familiaTrecho = cadeia(estilo?.attrs.fonte)
      const tamanhoTrecho = positivo(estilo?.attrs.tamanho) ?? estiloChar?.tamanho
      const sobrescrito = marcas.includes("sobrescrito")
      const subscrito = marcas.includes("subscrito")
      const peso = marcas.includes("negrito") || (estiloChar?.negrito ?? forte) ? 700 : 400
      const italico = marcas.includes("italico") || (estiloChar?.italico ?? estiloPar?.italico)
      const tamanhoFinal = (sobrescrito || subscrito ? 0.72 : 1) * (tamanhoTrecho ? pt(tamanhoTrecho) : tamanho)
      if (estiloChar?.tamanho && tamanhoFinal > maiorCorpo) maiorCorpo = tamanhoFinal
      // Na ficha, o rótulo em negrito no texto ("**Ampliação:**") sai em versalete, na cor da ficha.
      const rotuloDaFicha = !!c.ficha && c.subtipo !== "caixa" && marcas.includes("negrito") && filho.isText &&
        (filho.text ?? "").length <= 30 && (/:\s*$/.test(filho.text ?? "") || /^\s*:/.test(no.childAfter(ate).node?.text ?? ""))
      const versalete = estilo?.attrs.versalete === true || rotuloDaFicha
      const font = `${italico ? "italic " : ""}${versalete ? "small-caps " : ""}${peso} ${tamanhoFinal}px ${marcas.includes("codigo") ? "monospace" : familiaTrecho ? JSON.stringify(familiaTrecho) : estiloChar?.fonte ? familiaDoTema(estiloChar.fonte) : familia}`
      const aparencia = { fonte: font, marcas, cor: cadeia(estilo?.attrs.cor) || estiloChar?.cor || (rotuloDaFicha ? FICHA_COR : corBase),
        deslocamento: sobrescrito ? -tamanho * 0.35 : subscrito ? tamanho * 0.2 : 0 }
      if (filho.isText) incluir(filho.text ?? "", posicao, ate, aparencia)
      else if (filho.type === nos.quebra) incluir("\n", posicao, ate, aparencia)
      else if (filho.type === nos.referencia) incluir(ATOMO, posicao, ate, { ...aparencia, rotulo: String(chamadas.get(filho) ?? "") })
      else if (filho.type === nos.nota_ref) {
        const nota = chamadas.get(filho) as NotaRodape | undefined
        if (nota) {
          referencias ??= new Map()
          referencias.set(texto.length, nota)
        }
        incluir(ATOMO, posicao, ate, { ...aparencia, fonte: `400 ${tamanho * 0.72}px ${familia}`,
          rotulo: nota?.rotulo ?? (cadeia(atributo(filho, "rotulo")) || "*"), colado: true, deslocamento: -tamanho * 0.35 })
      } else if (filho.type === nos.imagem) {
        const src = cadeia(atributo(filho, "src")), alt = cadeia(atributo(filho, "alt")), visual = visualDe(filho)
        const quadro = this.dimensoes(filho, src, tamanho * 3, visual?.recorte)
        // Girada, a imagem ocupa na linha a caixa em volta; o quadro fica no meio dela.
        const caixa = visual?.giro ? caixaGirada(quadro.largura, quadro.altura, visual.giro) : quadro
        incluir(ATOMO, posicao, ate, { ...aparencia, largura: caixa.largura,
          imagem: { src, alt, altura: caixa.altura, visual, ...visual?.giro ? { quadro } : {} } })
      } else if (filho.type === nos.html) incluir(cadeia(atributo(filho, "md")), posicao, ate, aparencia)
      else incluir(ATOMO, posicao, ate, { ...aparencia,
        rotulo: cadeia(atributo(filho, filho.type === nos.inclusao ? "alvo" : "tex")) })
    })
    const pedirCapitular = no.type === nos.paragrafo && !c.subtipo &&
      (atributo(no, "capitular") === true || c.inicial && this.estilo.capitularAutomatica)
    const primeiro = pedirCapitular ? texto.match(/^\p{L}\p{M}*/u)?.[0] : undefined
    let capitular: BlocoTexto["capitular"] = null
    if (primeiro) {
      const fonteCapitular = `400 ${tamanho * 3.4}px ${this.tema.titulos ? familiaDoTema(this.tema.titulos) : this.estilo.fonteTitulo}`
      capitular = { fonte: fonteCapitular, linhas: 3, largura: this.medidor.largura(primeiro, fonteCapitular) + tamanho * 0.27 }
    }
    const bloco: BlocoTexto = {
      tipo: "texto", chave: no, texto, trechos, capitular, largo: c.largo, moldura: c.moldura, notas: referencias,
      posicoes, quebraAntes: deQuebra(atributo(no, "quebraAntes")), titulo: nivel ? { nivel } : null,
      marcador: c.marcador ? { texto: c.marcador, fonte } : null,
      estilo: {
        entrelinha: maiorCorpo * fatorEntrelinha, esquerda: c.esquerda + (estiloPar?.id === "citacao" ? mm(4) : 0), direita: c.direita, alinhamento,
        hifenizar: alinhamento === "justificado" && this.estilo.hifenizar && !codigo,
        antes: espacoAntes === undefined ? (nivel === 2 ? mm(5) : 0) : pt(espacoAntes),
        depois: espacoDepois === undefined ? (nivel === 1 ? mm(6) : nivel === 2 ? mm(3) : c.subtipo ? 0 : tamanho * fatorEntrelinha * this.estilo.espacamentoLinhas) : pt(espacoDepois),
        recuo: recuo === undefined ? (!c.subtipo && !c.marcador && !nivel && !codigo && !c.inicial ? tamanho * this.estilo.recuoEm : 0) : mm(recuo),
        viuvas: 3, orfas: 3, manterJunto: !!nivel, manterComProximo: !!nivel || c.subtipo === "caixa",
      },
    }
    this.cache.set(no, [{ contexto: c, notas: deps, bloco }, ...anteriores.slice(0, 7)])
    return bloco
  }
}
