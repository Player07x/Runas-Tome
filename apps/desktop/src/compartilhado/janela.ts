/**
 * A barra de título: no lugar da barra do sistema, a primeira linha do app (a barra do livro, ou a faixa do alto da
 * tela Início) leva os botões de minimizar, maximizar e fechar, como no Word.
 * - `propria` (Linux): a janela não tem moldura e os botões são do app, com as imagens do tema GTK quando o tema as
 *   tem (o Dracula, por exemplo) e na ordem que o sistema manda (`button-layout` do GNOME).
 * - `sobreposta` (Windows): os botões do próprio Windows, por cima do canto do app (Window Controls Overlay), com o
 *   menu de encaixe do Windows 11 no maximizar.
 * - `sistema`: a barra do sistema, como antes (a escolha nas configurações, ou um sistema sem as outras).
 */
export type ModoDaBarra = "propria" | "sobreposta" | "sistema"

export type BotaoDaJanela = "minimizar" | "maximizar" | "fechar"
export type EstadoDoBotao = "normal" | "passando" | "pressionado" | "desfocado"
/** As imagens do tema para cada botão e estado, já como `data:` (a janela não lê arquivo nenhum). */
export type ImagensDosBotoes = Record<BotaoDaJanela, Partial<Record<EstadoDoBotao, string>>>

export type BarraDaJanela = {
  modo: ModoDaBarra
  /** A escolha guardada: pode diferir de `modo` até o app abrir de novo. */
  preferida: "app" | "sistema"
  /** Os botões à esquerda e à direita, na ordem do sistema. */
  inicio: BotaoDaJanela[]
  fim: BotaoDaJanela[]
  /** Null: o tema não tem imagens para os três botões, e o app desenha os dele. */
  imagens: ImagensDosBotoes | null
  /** O nome do tema GTK, para a tela de configurações. */
  tema: string | null
  maximizada: boolean
  focada: boolean
}

export const BOTOES: readonly BotaoDaJanela[] = ["minimizar", "maximizar", "fechar"]

/** A ordem padrão (a do Windows e a do GNOME com os três botões). */
export const ORDEM_PADRAO = { inicio: [] as BotaoDaJanela[], fim: ["minimizar", "maximizar", "fechar"] as BotaoDaJanela[] }

/**
 * Lê o `button-layout` do GNOME (ou o `gtk-decoration-layout` do GTK): "appmenu:minimize,maximize,close" põe o menu à
 * esquerda e os três à direita. Nomes que o app não tem (menu, ícone, espaço) ficam de fora; repetidos, também.
 */
export function lerOrdem(texto: string | null | undefined): { inicio: BotaoDaJanela[]; fim: BotaoDaJanela[] } {
  if (typeof texto !== "string") return ORDEM_PADRAO
  const limpo = texto.trim().replace(/^'(.*)'$/, "$1")
  if (!limpo.includes(":")) return ORDEM_PADRAO
  const nomes: Record<string, BotaoDaJanela> = { minimize: "minimizar", maximize: "maximizar", close: "fechar" }
  const vistos = new Set<BotaoDaJanela>()
  const lado = (parte: string) => parte.split(",").map(n => nomes[n.trim()]).filter((b): b is BotaoDaJanela => {
    if (!b || vistos.has(b)) return false
    vistos.add(b)
    return true
  })
  const [esquerda, direita = ""] = limpo.split(":")
  return { inicio: lado(esquerda), fim: lado(direita) }
}
