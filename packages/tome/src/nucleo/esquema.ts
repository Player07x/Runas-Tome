/**
 * O esquema do documento do Tome (ProseMirror). Cada nó e cada marca diz onde mora: no `.md` (o que o Markdown do
 * Obsidian sabe escrever) ou no auxiliar (o resto). `aux` lista os atributos que vão para o auxiliar; os outros saem
 * no `.md`. Marcas com `aux: true` vão inteiras para o auxiliar.
 *
 * O esquema cobre o que os livros do Codex usam hoje e o dialeto aprovado do Codex (docs/02 do Codex, seção 5).
 * Recursos novos das próximas fases entram aqui com atributos de valor padrão, para um auxiliar antigo continuar
 * abrindo.
 */
import { Schema, type MarkSpec, type NodeSpec } from "prosemirror-model"

/** Atributos de bloco que só o auxiliar guarda, comuns a parágrafos e títulos. */
const ATTRS_BLOCO_AUX = {
  estilo: { default: null }, alinhamento: { default: null }, quebraAntes: { default: null },
  recuo: { default: null }, entrelinha: { default: null }, espacoAntes: { default: null }, espacoDepois: { default: null },
  /** Começa aqui uma seção contínua com outras colunas (`Colunas`), como a quebra de seção contínua do Word. Só vale
   * nos blocos do topo do documento. */
  secao: { default: null },
}
const AUX_BLOCO = Object.keys(ATTRS_BLOCO_AUX)

/** `id` liga o bloco ao auxiliar; `ancora` é o `^id` do Obsidian no fim do bloco, que fica no `.md`. */
const ID = { id: { default: null }, ancora: { default: null } }

export type AlinhamentoColuna = "esquerda" | "centro" | "direita" | null

const nos: Record<string, NodeSpec> = {
  doc: { content: "bloco+", attrs: { tomeEstilos: { default: null } } },

  paragrafo: {
    group: "bloco",
    content: "inline*",
    attrs: { ...ID, ...ATTRS_BLOCO_AUX, capitular: { default: false } },
    aux: [...AUX_BLOCO, "capitular"],
  },
  titulo: {
    group: "bloco",
    content: "inline*",
    defining: true,
    attrs: { ...ID, nivel: { default: 1 }, ...ATTRS_BLOCO_AUX },
    aux: AUX_BLOCO,
  },
  citacao: { group: "bloco", content: "bloco+", defining: true },
  /** Callout do Obsidian (`> [!magia] Título`): fichas, caixas temáticas, colunas e bloco largo do Codex. */
  caixa: {
    group: "bloco",
    content: "caixa_titulo ficha_campos? bloco*",
    defining: true,
    /** `quadro`: o desenho e o lugar da caixa de texto (`> [!quadro]`), lido por `lerQuadro` (nucleo/formas.ts). */
    attrs: { tipo: { default: "nota" }, dobra: { default: null }, quadro: { default: null } },
    aux: ["quadro"],
  },
  /**
   * Os campos de uma ficha (`**Custo:** 3 PM · **Tipo:** Feitiço`), logo depois do título do callout. `md`: a linha
   * como estava no `.md`, que volta igual enquanto os campos não mudam.
   */
  ficha_campos: { atom: true, selectable: true, attrs: { campos: { default: [] }, md: { default: null } } },
  /** O título da caixa, na primeira linha (`[!tipo] título`). Vazio quando o `.md` não tem título. */
  caixa_titulo: { content: "inline*", attrs: { ...ID }, defining: true },
  lista: {
    group: "bloco", content: "item+", aux: ["marcadorVisual"],
    attrs: { apertada: { default: true }, marcador: { default: "-" }, marcadorVisual: { default: null } },
  },
  lista_numerada: {
    group: "bloco",
    content: "item+",
    aux: ["separadorVisual"],
    attrs: { apertada: { default: true }, inicio: { default: 1 }, separador: { default: "." }, separadorVisual: { default: null } },
  },
  item: { content: "paragrafo bloco*", defining: true, attrs: { tarefa: { default: null } } },
  bloco_codigo: {
    group: "bloco",
    content: "text*",
    marks: "",
    code: true,
    defining: true,
    attrs: { ...ID, linguagem: { default: "" } },
  },
  regua: { group: "bloco" },
  /**
   * `alinhamentos` vai para o `.md` (a linha `| :--- |`); o resto é do Word e mora no auxiliar: o estilo da tabela, a
   * largura de cada coluna (frações da largura disponível; null deixa o Tome medir pelo conteúdo), o ajuste (à página ou
   * ao conteúdo) e se o cabeçalho se repete quando a tabela continua noutra coluna ou página.
   */
  tabela: {
    group: "bloco", content: "linha+", isolating: true,
    attrs: {
      alinhamentos: { default: [] }, estilo: { default: null }, larguras: { default: null }, ajuste: { default: null },
      repetirCabecalho: { default: true }, corBorda: { default: null },
    },
    aux: ["estilo", "larguras", "ajuste", "repetirCabecalho", "corBorda"],
  },
  linha: { content: "(celula | cabecalho)+" },
  celula: {
    content: "paragrafo",
    isolating: true,
    attrs: {
      colspan: { default: 1 }, rowspan: { default: 1 }, largura: { default: null },
      fundo: { default: null }, bordas: { default: null }, vertical: { default: null },
    },
    aux: ["colspan", "rowspan", "largura", "fundo", "bordas", "vertical"],
  },
  cabecalho: {
    content: "paragrafo",
    isolating: true,
    attrs: {
      colspan: { default: 1 }, rowspan: { default: 1 }, largura: { default: null },
      fundo: { default: null }, bordas: { default: null }, vertical: { default: null },
    },
    aux: ["colspan", "rowspan", "largura", "fundo", "bordas", "vertical"],
  },
  matematica_bloco: { group: "bloco", atom: true, attrs: { tex: { default: "" } } },
  /**
   * Sumário dos títulos do capítulo: o bloco ```` ```table-of-contents ```` (ou ```` ```toc ````) do plugin Automatic
   * Table of Contents, que o Codex também desenha. `opcoes` é o texto de dentro do bloco, guardado como está.
   */
  sumario: { group: "bloco", atom: true, attrs: { linguagem: { default: "table-of-contents" }, opcoes: { default: "" } } },
  /** Definição de nota de rodapé (`[^1]: texto`). */
  nota: { group: "bloco", content: "bloco+", attrs: { rotulo: { default: "1" } } },
  /**
   * Markdown que o Tome guarda sem mexer: HTML que ele não entende, definições de link, comentários de várias linhas
   * e blocos de outros plugins. Volta para o `.md` igual.
   */
  bruto: { group: "bloco", atom: true, attrs: { md: { default: "" } } },

  text: { group: "inline" },
  /** Quebra de linha dentro do parágrafo. `suave`: uma quebra simples no `.md`, que o Obsidian mostra como quebra. */
  quebra: { group: "inline", inline: true, attrs: { suave: { default: false }, forma: { default: "\\" } } },
  /**
   * Imagem (`![[x.png|direita|300]]` ou `![alt|300](x.png)`). O `.md` guarda o arquivo, o texto alternativo, a posição
   * e o tamanho; o auxiliar guarda a aparência e o lugar na página (nucleo/imagens.ts) e, numa forma, o desenho
   * (`forma`, nucleo/formas.ts), cujo SVG vai embutido no `src`.
   */
  imagem: {
    group: "inline",
    inline: true,
    atom: true,
    attrs: {
      src: { default: "" },
      alt: { default: "" },
      posicao: { default: null },
      largura: { default: null },
      altura: { default: null },
      wiki: { default: true },
      volta: { default: null },
      livre: { default: null },
      recorte: { default: null },
      giro: { default: 0 },
      espelhar: { default: null },
      borda: { default: null },
      sombra: { default: false },
      filtro: { default: null },
      mascara: { default: null },
      camada: { default: 0 },
      forma: { default: null },
    },
    aux: ["volta", "livre", "recorte", "giro", "espelhar", "borda", "sombra", "filtro", "mascara", "camada", "forma"],
  },
  /** Nota ou trecho de nota embutido (`![[Nota#Seção]]`). */
  inclusao: { group: "inline", inline: true, atom: true, attrs: { alvo: { default: "" } } },
  matematica: { group: "inline", inline: true, atom: true, attrs: { tex: { default: "" } } },
  /**
   * Referência cruzada: o link do Obsidian para um lugar do próprio capítulo, sem apelido (`[[#Título]]` ou
   * `[[#^bloco]]`). No Tome mostra o título, a página ou os dois (`mostrar`, no auxiliar).
   */
  referencia: {
    group: "inline", inline: true, atom: true,
    attrs: { alvo: { default: "" }, mostrar: { default: null } },
    aux: ["mostrar"],
  },
  /** Chamada de nota de rodapé (`[^1]`) ou nota no próprio texto (`^[texto]`). */
  nota_ref: { group: "inline", inline: true, atom: true, attrs: { rotulo: { default: "1" }, texto: { default: null } } },
  /** Comentário do Obsidian (`%%texto%%`): não aparece no livro. */
  comentario: { group: "inline", inline: true, atom: true, attrs: { texto: { default: "" } } },
  /** HTML na linha que o Tome não entende. Volta para o `.md` igual. */
  html: { group: "inline", inline: true, atom: true, attrs: { md: { default: "" } } },
}

const marcas: Record<string, MarkSpec> = {
  link: { attrs: { href: { default: "" }, titulo: { default: null }, auto: { default: false } }, inclusive: false },
  /** Link do cofre (`[[alvo]]` ou `[[alvo|texto]]`). O texto do link é o que aparece. */
  link_cofre: { attrs: { alvo: { default: "" } }, inclusive: false },
  negrito: {},
  italico: {},
  tachado: {},
  destaque: {},
  codigo: {},
  sublinhado: { aux: true },
  sobrescrito: { aux: true, excludes: "subscrito" },
  subscrito: { aux: true, excludes: "sobrescrito" },
  estilo_nome: { aux: true, attrs: { id: { default: "" } } },
  /** Cor, tamanho, fonte e versalete do trecho (no Codex de hoje, `<span style>`). */
  estilo_texto: {
    aux: true,
    attrs: { cor: { default: null }, tamanho: { default: null }, fonte: { default: null }, versalete: { default: false } },
  },
}

export const esquema = new Schema({ nodes: nos, marks: marcas })

/** Os atributos de um tipo de nó que vão para o auxiliar. */
export const atributosAux = (tipo: string): string[] => (esquema.nodes[tipo]?.spec.aux as string[] | undefined) ?? []

/** Marca que vai inteira para o auxiliar. */
export const marcaAux = (tipo: string): boolean => esquema.marks[tipo]?.spec.aux === true
