/**
 * O PDF pelas folhas que o Tome pinta (fase 6). O anfitrião imprime a página (no PC, o `printToPDF` do Electron); aqui
 * ficam as duas coisas que valem em qualquer anfitrião: cada folha vestida para o perfil escolhido e as regras `@page`
 * que põem cada folha numa página do PDF do tamanho dela (um capítulo com uma seção em paisagem sai certo).
 *
 * Perfis:
 * - `tela`: a folha do tamanho final, sem nada em volta. É o PDF para ler no computador ou mandar por e-mail.
 * - `grafica`: a folha com sangria (o papel e o que passa da borda continuam além do corte, para a guilhotina não
 *   deixar fio branco) e, se pedidas, as marcas de corte nos cantos, fora da sangria.
 *
 * Limites do Chromium, que o PDF herda: as cores saem em RGB (sem CMYK nem PDF/X) e as fontes vão embutidas como o
 * navegador as embute. A gráfica que pede CMYK converte o arquivo.
 */

export type PerfilPdf = "tela" | "grafica"

export interface OpcoesImpressao {
  perfil: PerfilPdf
  /** A sangria em mm, de 0 a 10 (só na gráfica). Padrão: 3 mm. */
  sangria?: number
  /** As marcas de corte nos cantos (só na gráfica). Padrão: sim. */
  marcas?: boolean
}

/** O perfil já resolvido: as medidas em px do CSS (96 por polegada), como as folhas. */
export interface Vestimenta {
  perfil: PerfilPdf
  /** A sangria em px. */
  sangria: number
  /** As marcas de corte. */
  marcas: boolean
  /** O que a folha impressa ganha de cada lado: a sangria e, com marcas, o espaço delas. */
  borda: number
}

const PX_POR_MM = 96 / 25.4
const mmParaPx = (mm: number) => mm * PX_POR_MM
/** A marca começa um pouco depois da sangria e tem 5 mm, como nos programas de editoração. */
const AFASTAMENTO_MIN = mmParaPx(3)
const COMPRIMENTO = mmParaPx(5)
const FOLGA = mmParaPx(1)
/** A espessura das marcas: 0,25 pt, a de costume. */
const ESPESSURA = "0.25pt"

export function vestimenta(opcoes: OpcoesImpressao): Vestimenta {
  if (opcoes.perfil !== "grafica") return { perfil: "tela", sangria: 0, marcas: false, borda: 0 }
  const mm = typeof opcoes.sangria === "number" && Number.isFinite(opcoes.sangria) ? Math.max(0, Math.min(10, opcoes.sangria)) : 3
  const sangria = mmParaPx(mm), marcas = opcoes.marcas !== false
  return { perfil: "grafica", sangria, marcas, borda: marcas ? Math.max(sangria, AFASTAMENTO_MIN) + COMPRIMENTO + FOLGA : sangria }
}

export interface FolhaImpressa { largura: number; altura: number }

/** O px arredondado a centésimos: as folhas vêm de mm, com frações. */
const arredondar = (n: number) => Math.round(n * 100) / 100

/** O nome da página do CSS para um tamanho de folha impressa (só letras, números e hífen). */
export function nomeDaPagina({ largura, altura }: FolhaImpressa): string {
  const parte = (n: number) => String(arredondar(n)).replace(".", "-")
  return `tome-${parte(largura)}x${parte(altura)}`
}

/**
 * As regras `@page`, uma por tamanho, sem margem (a margem já está dentro da folha), e a que põe cada folha
 * (`data-tome-pagina-impressa`) na página do seu tamanho. Sem páginas nomeadas, vale o tamanho da primeira.
 */
export function cssDasPaginas(folhas: Iterable<FolhaImpressa>): string {
  const vistas = new Map<string, FolhaImpressa>()
  for (const f of folhas) if (f.largura > 0 && f.altura > 0) vistas.set(nomeDaPagina(f), f)
  const primeira = [...vistas.values()][0]
  return [
    ...primeira ? [`@page { size: ${arredondar(primeira.largura)}px ${arredondar(primeira.altura)}px; margin: 0; }`] : [],
    ...[...vistas].flatMap(([nome, f]) => [
      `@page ${nome} { size: ${arredondar(f.largura)}px ${arredondar(f.altura)}px; margin: 0; }`,
      `[data-tome-pagina-impressa="${nome}"] { page: ${nome}; }`,
    ]),
  ].join("\n")
}

/** O CSS das folhas impressas (vai junto do `cssDasPaginas`). */
export const CSS_IMPRESSAO = `
.tome-folha-impressa { position: relative; overflow: hidden; background: #fff; break-after: page; break-inside: avoid; margin: 0;
  print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.tome-folha-impressa:last-child { break-after: auto; }
.tome-folha-impressa > .tome-sangria { position: absolute; overflow: hidden; }
.tome-folha-impressa > .tome-sangria > .tome-pagina { position: absolute; margin: 0 !important; box-shadow: none !important; overflow: visible; }
.tome-folha-impressa > .tome-marca { position: absolute; background: #000; }
.tome-paginas-impressas.runas-tome, .tome-paginas-impressas.runas-tome .runas-tome .tome-paginas { display: block; overflow: visible; max-inline-size: none; }
`

/**
 * Veste as folhas pintadas (`.tome-pagina`, de `pintar`) dentro de `raiz` para o perfil: cada uma vai para dentro de
 * uma folha impressa do tamanho da folha mais a borda, com a sangria pintada da cor do papel e as marcas nos cantos.
 * Devolve os tamanhos das folhas impressas, na ordem, para o `cssDasPaginas`.
 */
export function vestirFolhas(raiz: HTMLElement, opcoes: OpcoesImpressao): FolhaImpressa[] {
  const v = vestimenta(opcoes)
  const doc = raiz.ownerDocument
  const tamanhos: FolhaImpressa[] = []
  for (const folha of [...raiz.querySelectorAll<HTMLElement>(".tome-pagina")]) {
    const largura = Number.parseFloat(folha.style.width), altura = Number.parseFloat(folha.style.height)
    if (!(largura > 0 && altura > 0)) continue
    const tamanho = { largura: largura + 2 * v.borda, altura: altura + 2 * v.borda }
    const impressa = doc.createElement("div")
    impressa.className = "tome-folha-impressa"
    impressa.dataset.tomePaginaImpressa = nomeDaPagina(tamanho)
    impressa.style.width = `${tamanho.largura}px`
    impressa.style.height = `${tamanho.altura}px`
    // O papel continua na sangria: a cor que a folha tem agora (a do tema, ou a do anfitrião pelo CSS).
    const sangria = doc.createElement("div")
    sangria.className = "tome-sangria"
    const fora = v.borda - v.sangria
    Object.assign(sangria.style, { left: `${fora}px`, top: `${fora}px`, width: `${largura + 2 * v.sangria}px`, height: `${altura + 2 * v.sangria}px` })
    const fundo = doc.defaultView?.getComputedStyle(folha).backgroundColor
    if (fundo) sangria.style.backgroundColor = fundo
    folha.replaceWith(impressa)
    folha.style.left = `${v.sangria}px`
    folha.style.top = `${v.sangria}px`
    sangria.append(folha)
    impressa.append(sangria)
    impressa.append(...pintarMarcas(doc, v, largura, altura))
    tamanhos.push(tamanho)
  }
  return tamanhos
}

/** Uma marca de corte, em px da folha impressa: o ponto de partida e o comprimento, na horizontal ou na vertical. */
export interface MarcaDeCorte { x: number; y: number; horizontal: boolean; comprimento: number }

/**
 * As oito marcas: em cada canto, uma no prolongamento de cada borda do corte, começando fora da sangria (para não
 * aparecer no papel cortado mesmo com a guilhotina um pouco fora).
 */
export function marcasDeCorte(v: Vestimenta, largura: number, altura: number): MarcaDeCorte[] {
  if (!v.marcas) return []
  const afastamento = Math.max(v.sangria, AFASTAMENTO_MIN)
  const esquerda = v.borda, topo = v.borda, direita = v.borda + largura, base = v.borda + altura
  const antes = (borda: number) => borda - afastamento - COMPRIMENTO
  const depois = (borda: number) => borda + afastamento
  const m = (x: number, y: number, horizontal: boolean): MarcaDeCorte => ({ x, y, horizontal, comprimento: COMPRIMENTO })
  return [
    m(antes(esquerda), topo, true), m(esquerda, antes(topo), false),
    m(depois(direita), topo, true), m(direita, antes(topo), false),
    m(antes(esquerda), base, true), m(esquerda, depois(base), false),
    m(depois(direita), base, true), m(direita, depois(base), false),
  ]
}

function pintarMarcas(doc: Document, v: Vestimenta, largura: number, altura: number): HTMLElement[] {
  return marcasDeCorte(v, largura, altura).map(({ x, y, horizontal, comprimento }) => {
    const el = doc.createElement("div")
    el.className = "tome-marca"
    el.setAttribute("aria-hidden", "true")
    Object.assign(el.style, horizontal
      ? { left: `${x}px`, top: `${y}px`, width: `${comprimento}px`, height: ESPESSURA, transform: "translateY(-50%)" }
      : { left: `${x}px`, top: `${y}px`, width: ESPESSURA, height: `${comprimento}px`, transform: "translateX(-50%)" })
    return el
  })
}
