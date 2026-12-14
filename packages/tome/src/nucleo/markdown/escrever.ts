/**
 * Escreve o documento do Tome em Markdown básico (o que o Obsidian lê). O que é do auxiliar não entra aqui.
 *
 * Com a `Fonte` da última leitura, cada bloco que não mudou volta com o texto-fonte original, byte a byte; só os
 * blocos novos ou mudados são escritos de novo. Assim, abrir e salvar sem mexer devolve o mesmo arquivo.
 */
import { Fragment, type Mark, type Node } from "prosemirror-model"
import { atributosAux, esquema, marcaAux } from "../esquema"
import { lerMarkdown, separarFrontmatter, type Fonte } from "./ler"
import { linhasDoMarkdown } from "../tabelas"
import { escreverCampos, lerCampos, type CampoFicha } from "../fichas"

/** O nó sem o que é do auxiliar (atributos, marcas e o `id`): é o que o `.md` consegue guardar. */
export function projetar(no: Node): Node {
  if (no.isText) return esquema.text(no.text!, no.marks.filter(m => !marcaAux(m.type.name)))
  const aux = atributosAux(no.type.name)
  const attrs: Record<string, unknown> = { ...no.attrs }
  for (const a of aux) attrs[a] = no.type.spec.attrs![a].default
  if ("id" in attrs) attrs.id = null
  const filhos: Node[] = []
  no.forEach(f => filhos.push(projetar(f)))
  return no.type.create(attrs, Fragment.fromArray(filhos), no.marks.filter(m => !marcaAux(m.type.name)))
}

/** Uma chave do bloco projetado, para achar o bloco igual na leitura anterior. */
export const chave = (no: Node): string => JSON.stringify(projetar(no).toJSON())

// ---------- texto da linha ----------

/** Tira espaço e tabulação das pontas (o `trim` do JavaScript tira também o espaço não separável, que é texto). */
const aparar = (s: string) => s.replace(/^[ \t\n]+|[ \t\n]+$/g, "")
const apararFim = (s: string) => s.replace(/[ \t\n]+$/, "")

const ehMd = (m: Mark) => !marcaAux(m.type.name)

const ALNUM = /^[\p{L}\p{N}]$/u

/** Espaço, tabulação e espaço não separável na ponta da linha somem na leitura; como entidade, ficam. */
const entidadeEspaco = (c: string) => (c === " " ? "&#32;" : c === "\t" ? "&#9;" : "&#160;")

/** Escapa o último caractere, se ele casar com `c` e ainda não estiver escapado (conta as barras antes dele). */
function escaparFim(e: string, c: RegExp): string {
  const m = /(\\*)(.)$/su.exec(e)
  if (!m || !c.test(m[2]) || m[1].length % 2) return e
  return e.slice(0, -m[2].length) + "\\" + m[2]
}

/** Escapa o que o Markdown leria como marcação. `inicio`: o texto começa uma linha. */
function escapar(t: string, inicio: boolean, tabela = false): string {
  let s = t
    .replace(/\\/g, "\\\\")
    .replace(/[*`[\]$]/g, c => "\\" + c)
    // `_` entre letras (snake_case) não faz ênfase; nos outros lugares, sai escapado
    .replace(/_/g, (u, i: number, t: string) => (ALNUM.test(t[i - 1] ?? "") && ALNUM.test(t[i + 1] ?? "") ? u : "\\_"))
    // o lezer lê até `< x>` como tag; todo `<` sai escapado
    .replace(/</g, "\\<")
    .replace(/==/g, "\\=\\=")
    .replace(/~~/g, "\\~\\~")
    .replace(/%%/g, "\\%\\%")
    .replace(/&(?=#\d+;|#x[0-9a-f]+;|[a-z][a-z0-9]*;)/gi, "\\&")
    // endereços soltos que o GFM transformaria em link
    .replace(/\b((?:https?|ftp)):(?=\/\/)/gi, "$1\\:")
    .replace(/\b(www)\.(?=[\p{L}\p{N}-])/giu, "$1\\.")
    .replace(/([\p{L}\p{N}._+-])@(?=[\p{L}\p{N}_-]+\.[\p{L}\p{N}])/gu, "$1\\@")
  // na célula da tabela nada abre bloco, mas o espaço da ponta some; e toda barra é escapada (na linha, ao escrever)
  if (tabela) return inicio ? s.replace(/^[ \t\u00a0]/, entidadeEspaco) : s
  if (inicio) {
    s = s
      .replace(/^[ \t\u00a0]/, entidadeEspaco)
      .replace(/^([-+>#=|]|\d{1,9}(?=[.)]))/, m => (/^\d/.test(m) ? m + "\\" : "\\" + m))
    // "1." vira "1\." (o ponto é que faria a lista)
    s = s.replace(/^(\d{1,9})\\([.)])/, "$1\\$2")
  }
  return s
}

/** `nu`: link escrito como o endereço solto (o GFM o reconhece pelo texto). */
/**
 * `quebra`: a forma da quebra de linha. `barra` (`\` no fim da linha) e `html` (`<br>`) nunca deixam a linha em
 * branco; a `solta` (quebra simples ou dois espaços) deixa, se vier no começo da linha.
 */
type Peca = { marcas: readonly Mark[]; md: string; texto: boolean; nu?: string; quebra?: "barra" | "solta" | "html" }

function crases(t: string): string {
  const maior = Math.max(0, ...(t.match(/`+/g) ?? []).map(x => x.length))
  const c = "`".repeat(maior + 1)
  const pad = /^`|`$/.test(t) || (/^ .* $/.test(t) && aparar(t)) ? " " : ""
  return c + pad + t + pad + c
}

const ESPACO = "\uE000"

function formaDaQuebra(f: Node): "barra" | "solta" | "html" {
  const md = atomo(f)
  return md === "\\\n" ? "barra" : md.endsWith("\n") ? "solta" : "html"
}

function atomo(no: Node): string {
  const a = no.attrs
  switch (no.type.name) {
    case "imagem": {
      const tam = a.largura ? String(a.largura) + (a.altura ? `x${a.altura}` : "") : ""
      const partes = [a.alt, a.posicao, tam].filter(Boolean) as string[]
      if (a.wiki) return `![[${[a.src, ...partes].join("|")}]]`
      const src = /[\s()<>]/.test(a.src) ? `<${a.src}>` : a.src
      return `![${partes.join("|")}](${src})`
    }
    case "inclusao": return `![[${a.alvo}]]`
    case "matematica": return `$${a.tex}$`
    case "nota_ref": return a.texto != null ? `^[${a.texto}]` : `[^${a.rotulo}]`
    case "referencia": return `[[${a.alvo}]]`
    case "comentario": return `%%${a.texto}%%`
    case "html": return a.md
    // os espaços da quebra saem como ESPACO, para não virarem &#32; junto com os espaços do texto no fim da linha
    case "quebra": return a.suave ? "\n" : a.forma === "\\" ? "\\\n" : /^ {2,}$/.test(a.forma) ? ESPACO.repeat(a.forma.length) + "\n" : a.forma || "\\\n"
    default: return ""
  }
}

/** Divide o conteúdo de um bloco de texto em peças: texto, código, links do cofre e átomos. */
function pecas(bloco: Node): Peca[] {
  const out: Peca[] = []
  const filhos: Node[] = []
  bloco.forEach(f => filhos.push(f))
  for (let i = 0; i < filhos.length; i++) {
    const f = filhos[i]
    const marcas = f.marks.filter(ehMd)
    const cofre = marcas.find(m => m.type.name === "link_cofre")
    if (cofre && f.isText) {
      // o link do cofre inteiro vira uma peça só: [[alvo]] ou [[alvo|texto]]. Como no Obsidian, o texto não pode ter
      // `[[` nem `]]`, nem terminar em `]`: o link acabaria antes.
      let texto = f.text!
      while (i + 1 < filhos.length && filhos[i + 1].isText && cofre.isInSet(filhos[i + 1].marks)) texto += filhos[++i].text!
      const alvo = cofre.attrs.alvo as string
      out.push({ marcas: marcas.filter(m => m !== cofre && m.type.name !== "codigo"), md: texto === alvo ? `[[${alvo}]]` : `[[${alvo}|${texto}]]`, texto: false })
      continue
    }
    if (f.isText && marcas.some(m => m.type.name === "codigo")) {
      out.push({ marcas: marcas.filter(m => m.type.name !== "codigo"), md: crases(f.text!), texto: false })
      continue
    }
    const link = marcas.find(m => m.type.name === "link" && m.attrs.auto)
    if (link && f.isText) {
      const resto = marcas.filter(m => m !== link)
      if (link.attrs.auto === "<>") out.push({ marcas: resto, md: `<${f.text}>`, texto: false })
      else out.push({ marcas: resto, md: f.text!, texto: false, nu: link.attrs.href })
      continue
    }
    if (f.isText) out.push({ marcas, md: f.text!, texto: true })
    else out.push({ marcas, md: atomo(f), texto: false, quebra: f.type.name === "quebra" ? formaDaQuebra(f) : undefined })
  }
  return separarEspacos(out)
}

/** Espaço na ponta de um trecho marcado vai para fora da marca (`**a **` não é negrito no Markdown). */
function separarEspacos(ps: Peca[]): Peca[] {
  const out: Peca[] = []
  ps.forEach((p, i) => {
    if (!p.texto || !p.marcas.length) { out.push(p); return }
    const ant = ps[i - 1]?.marcas ?? [], prox = ps[i + 1]?.marcas ?? []
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(p.md)!
    if (m[1]) out.push({ marcas: p.marcas.filter(x => x.isInSet(ant)), md: m[1], texto: true })
    if (m[2]) out.push({ marcas: p.marcas, md: m[2], texto: true })
    if (m[3]) out.push({ marcas: p.marcas.filter(x => x.isInSet(prox)), md: m[3], texto: true })
  })
  return out
}

const ABRE: Record<string, string> = { negrito: "**", italico: "*", tachado: "~~", destaque: "==" }
const TAG: Record<string, string> = { negrito: "strong", italico: "em", tachado: "del", destaque: "mark" }

function abre(m: Mark, html: boolean): string {
  if (m.type.name === "link") return "["
  if (html && TAG[m.type.name]) return `<${TAG[m.type.name]}>`
  return ABRE[m.type.name] ?? ""
}

function fecha(m: Mark, html: boolean): string {
  if (m.type.name === "link") {
    const href = /[\s()<>]/.test(m.attrs.href) ? `<${m.attrs.href}>` : m.attrs.href.replace(/[()]/g, (c: string) => "\\" + c)
    const titulo = m.attrs.titulo ? ` "${String(m.attrs.titulo).replace(/"/g, '\\"')}"` : ""
    return `](${href}${titulo})`
  }
  if (html && TAG[m.type.name]) return `</${TAG[m.type.name]}>`
  return ABRE[m.type.name] ?? ""
}

/** O conteúdo de um bloco de texto em Markdown. Quebras de linha saem como `\n`. */
export function escreverLinha(bloco: Node, modo: Modo = "bloco"): string {
  const tabela = modo === "tabela"
  const md = linha(bloco, false, modo)
  // O Markdown não reconhece `**` colado numa letra e seguido de pontuação (a**"b"**), entre outros casos. A linha
  // é lida de volta; se não voltar igual, as marcas saem em HTML (<strong>, <em>…), que vale em qualquer lugar.
  let p: Node | null = null
  if (tabela) {
    const t = lerMarkdown(`| ${md} |\n| --- |\n`).doc.firstChild
    p = t?.type.name === "tabela" ? t.firstChild!.firstChild!.firstChild : null
  } else {
    const lido = lerMarkdown(md).doc
    p = lido.childCount === 1 ? lido.firstChild! : null
  }
  if (p?.type.name === "paragrafo" && !p.attrs.ancora && p.content.eq(projetar(bloco).content)) return md
  return linha(bloco, true, modo)
}

/** `linha`: o bloco tem de caber numa linha (título); `tabela`: numa célula de tabela. Quebras saem como `<br>`. */
type Modo = "bloco" | "linha" | "tabela"

/**
 * Na célula da tabela, toda barra sai escapada (`\|`), até dentro de código e de links do cofre. Limite conhecido:
 * dentro de código ou de link do cofre numa célula, `\` logo antes de `|` não tem escrita (a tabela do GFM lê `\\|`
 * como fim da célula).
 */
const barras = (s: string, tabela: boolean) => (tabela ? s.replace(/\|/g, "\\|") : s)

function linha(bloco: Node, html: boolean, modo: Modo): string {
  const tabela = modo === "tabela"
  let out = ""
  let ativas: readonly Mark[] = []
  const inicioDeLinha = () => out === "" || out.endsWith("\n")
  const ps = pecas(bloco)
  ps.forEach((p, k) => {
    let comum = 0
    while (comum < ativas.length && comum < p.marcas.length && ativas[comum].eq(p.marcas[comum])) comum++
    for (let i = ativas.length - 1; i >= comum; i--) out += barras(fecha(ativas[i], html), tabela)
    for (let i = comum; i < p.marcas.length; i++) out += abre(p.marcas[i], html)
    ativas = p.marcas
    if (p.nu !== undefined) { out += barras(linkSolto(p, out, ps[k + 1]), tabela); return }
    // A quebra no fim do bloco sumiria, e a solta no começo da linha a deixaria em branco (o que separa parágrafos):
    // essas saem como <br>, que o Markdown guarda em qualquer lugar (e a célula e o título não têm outra). A
    // primeira linha do bloco só com <br> seria um bloco de HTML, então a quebra solta depois dela também vira <br>.
    if (p.quebra && p.quebra !== "html" && (modo !== "bloco" || k === ps.length - 1 || (p.quebra === "solta" && (inicioDeLinha() || /^(<br>)+$/.test(out))))) { out += "<br>"; return }
    if (!p.texto) {
      // código logo depois de uma crase escapada não abre (a crase de antes conta): ela sai como entidade
      if (p.md.startsWith("`") && out.endsWith("\\`")) out = out.slice(0, -2) + "&#96;"
      out += barras(p.md, tabela)
      return
    }
    // texto com quebras de linha dentro (vindo do editor) vira quebra simples
    const linhas = p.md.split("\n")
    linhas.forEach((l, i) => {
      if (i > 0) out += "\n"
      let e = escapar(l, inicioDeLinha(), tabela)
      // `^` e `!` antes do que vem depois ([link], [^1]) fariam uma nota ou uma imagem
      if (i === linhas.length - 1 && k < ps.length - 1) {
        e = escaparFim(e, /[!^]/)
        // pontuação colada num átomo que começa com ela (`%` antes de `%%comentário%%`) mudaria o átomo
        const prox = ps[k + 1], c = e.slice(-1)
        if (!prox.texto && /[!-/:-@[-`{-~]/.test(c) && prox.md.startsWith(c)) e = escaparFim(e, /[!-/:-@[-`{-~]/)
      }
      // `[^` (texto de link que começa com ^) seria a chamada de uma nota de rodapé, e `[!` no começo de uma
      // citação, uma caixa
      if (i === 0 && out.endsWith("[")) e = e.replace(/^[\^!]/, "\\$&")
      out += barras(e, tabela)
    })
  })
  for (let i = ativas.length - 1; i >= 0; i--) out += barras(fecha(ativas[i], html), tabela)
  // `^x` no fim (depois de espaço ou no começo de uma linha) seria a âncora do Obsidian
  out = out.replace(/(^|\s|<br>)\^([A-Za-z0-9-]+)$/, "$1\\^$2")
  // espaço e tabulação no fim de uma linha somem na leitura
  return out.replace(/[ \t\u00a0](?=\\\n|\uE000|\n|$)/g, entidadeEspaco).replace(/\uE000/g, " ")
}

/**
 * O link que era um endereço solto volta solto se o GFM ainda o reconhecer ali (depois de espaço ou do começo, e antes
 * de espaço ou do fim); senão, sai entre `<>` ou como link comum.
 */
function linkSolto(p: Peca, antes: string, prox: Peca | undefined): string {
  const anterior = antes.slice(-1)
  const okAntes = anterior === "" || /[\s*_~(]/.test(anterior)
  const okDepois = !prox || (prox.texto && /^\s/.test(prox.md) && prox.marcas.length === p.marcas.length && prox.marcas.every((m, i) => m.eq(p.marcas[i])))
  if (okAntes && okDepois) return p.md
  if (p.md === p.nu && /^[a-z][a-z0-9+.-]{1,31}:[^\s<>]*$/i.test(p.md)) return `<${p.md}>`
  return `[${escapar(p.md, false)}](${hrefMd(p.nu!)})`
}

const hrefMd = (href: string) => (/[\s()<>]/.test(href) ? `<${href}>` : href)

// ---------- blocos ----------

/** Põe `primeira` na frente da primeira linha e `resto` nas outras (linha vazia fica só com o prefixo sem espaço). */
const prefixar = (texto: string, primeira: string, resto: string) =>
  texto.split("\n").map((l, i) => (i === 0 ? primeira + l : l === "" ? apararFim(resto) : resto + l)).join("\n")

function blocos(nos: Node[], sep = "\n\n"): string {
  const out: string[] = []
  for (const no of nos) {
    const md = escreverBloco(no, out[out.length - 1] ?? null)
    if (md !== null) out.push(md)
  }
  return out.join(sep)
}

function filhos(no: Node): Node[] {
  const out: Node[] = []
  no.forEach(f => out.push(f))
  return out
}

/** Escreve um bloco. Devolve null para um parágrafo vazio, que o Markdown não guarda. */
/** `anterior`: o Markdown do bloco de antes (uma lista logo depois de outra igual precisa de outro marcador). */
export function escreverBloco(no: Node, anterior: string | null = null): string | null {
  const a = no.attrs
  switch (no.type.name) {
    case "paragrafo": {
      const t = escreverLinha(no)
      if (!aparar(t)) return a.ancora ? `^${a.ancora}` : null
      return a.ancora ? `${t} ^${a.ancora}` : t
    }
    case "titulo": {
      let t = escreverLinha(no, "linha")
      if (/(^|\s)#+$/.test(t)) t = t.replace(/#+$/, m => "\\" + m)
      return apararFim("#".repeat(a.nivel) + " " + t + (a.ancora ? ` ^${a.ancora}` : ""))
    }
    case "citacao": return prefixar(blocos(filhos(no)), "> ", "> ")
    case "caixa": {
      const [titulo, ...corpo] = filhos(no)
      const t = titulo.childCount ? " " + escreverLinha(titulo, "linha") : ""
      const primeira = `[!${a.tipo}]${a.dobra ?? ""}${t}`
      const resto = blocos(corpo)
      const colado = corpo[0]?.type.name === "paragrafo" || corpo[0]?.type.name === "ficha_campos"
      const texto = resto ? primeira + (colado ? "\n" : "\n\n") + resto : primeira
      return prefixar(texto, "> ", "> ")
    }
    case "lista": case "lista_numerada": {
      const numerada = no.type.name === "lista_numerada"
      let marcador: string = a.marcador ?? "-", separador: string = a.separador ?? "."
      // duas listas iguais seguidas viram uma só no Markdown: troca o marcador da segunda
      if (anterior !== null) {
        if (numerada && /^\d{1,9}([.)])/.exec(anterior)?.[1] === separador) separador = separador === "." ? ")" : "."
        if (!numerada && /^([-*+])[ \t]/.exec(anterior)?.[1] === marcador) marcador = marcador === "-" ? "*" : "-"
      }
      const itens = filhos(no).map((item, i) => {
        const m = numerada ? `${a.inicio + i}${separador}` : marcador
        const tarefa = item.attrs.tarefa === null ? "" : item.attrs.tarefa ? "[x] " : "[ ] "
        const partes = filhos(item)
        let corpo = "", ultimo: string | null = null
        partes.forEach((p, j) => {
          const md = escreverBloco(p, ultimo) ?? (j === 0 ? "" : null)
          if (md === null) return
          corpo += j === 0 ? md : (a.apertada && /^lista/.test(p.type.name) ? "\n" : "\n\n") + md
          ultimo = md
        })
        return apararFim(prefixar(corpo, `${m} ${tarefa}`, " ".repeat(m.length + 1)))
      })
      return itens.join(a.apertada ? "\n" : "\n\n")
    }
    case "bloco_codigo": case "sumario": {
      const t = no.type.name === "sumario" ? String(a.opcoes ?? "") : no.textContent
      const maior = Math.max(2, ...(t.match(/^`{3,}/gm) ?? []).map(x => x.length))
      const cerca = "`".repeat(maior + 1)
      return `${cerca}${a.linguagem}\n${t}${t && !t.endsWith("\n") ? "\n" : ""}${cerca}`
    }
    case "regua": return "---"
    case "ficha_campos": {
      const campos = Array.isArray(a.campos) ? a.campos as CampoFicha[] : []
      // A linha do `.md` volta igual enquanto diz os mesmos campos (outra pontuação, rótulo repetido no valor).
      if (typeof a.md === "string" && JSON.stringify(lerCampos(a.md)) === JSON.stringify(campos)) return a.md
      return escreverCampos(campos) || null
    }
    case "tabela": {
      // As posições cobertas por uma célula mesclada saem vazias: a mesclagem fica no auxiliar.
      const linhas = linhasDoMarkdown(no, a.alinhamentos.length)
      const colunas = Math.max(1, ...linhas.map(l => l.length))
      const linha = (l: (Node | null)[]) => {
        const cel = l.map(c => c ? escreverLinha(c.firstChild!, "tabela") : "")
        while (cel.length < colunas) cel.push("")
        return `| ${cel.join(" | ")} |`
      }
      const al = Array.from({ length: colunas }, (_, i) => ({ esquerda: ":---", centro: ":---:", direita: "---:" })[a.alinhamentos[i] as string] ?? "---")
      return [linha(linhas[0]), `| ${al.join(" | ")} |`, ...linhas.slice(1).map(linha)].join("\n")
    }
    case "matematica_bloco": return `$$\n${a.tex}\n$$`
    case "nota": {
      const corpo = blocos(filhos(no))
      return prefixar(corpo, `[^${a.rotulo}]: `, "    ")
    }
    case "bruto": return a.md
    default: return null
  }
}

// ---------- o arquivo inteiro ----------

/** Maior subsequência comum entre as chaves antigas (null nunca casa) e as novas. */
function lcs(a: (string | null)[], b: string[]): Map<number, number> {
  const n = a.length, m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] !== null && a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out = new Map<number, number>() // novo → antigo
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] !== null && a[i] === b[j]) { out.set(j, i); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++
    else j++
  }
  return out
}

/**
 * O `.md` do documento. Com `fonte`, mantém o frontmatter, o BOM, o fim de linha e o texto-fonte dos blocos que não
 * mudaram (nem foram convertidos do HTML do Codex).
 */
export function escreverMarkdown(doc: Node, fonte?: Fonte): string {
  const novos = filhos(doc)
  const orig = fonte?.blocos ?? []
  const chavesAntigas = orig.map(b => (b.nos.length === 1 && !b.convertido ? chave(b.nos[0]) : null))
  const par = lcs(chavesAntigas, novos.map(chave))
  // o bloco original anterior que gerou nós (os que não geraram nada, como a quebra de página, são pulados)
  const anteriorComNos = (i: number) => { let k = i - 1; while (k >= 0 && orig[k].nos.length === 0) k--; return k }
  let corpo = ""
  let ultimoOrig: number | null = null
  let anterior: string | null = null
  let escritos = 0
  for (let j = 0; j < novos.length; j++) {
    const i = par.get(j)
    const md: string | null = i !== undefined ? orig[i].fonte : escreverBloco(novos[j], anterior)
    if (md === null) continue
    // Na mesma vizinhança do original, o separador (linhas em branco) é o do original. Entre um bloco novo e outro
    // qualquer, uma linha em branco, que nunca junta dois blocos num só. Os blocos do original que não viraram nós
    // (a quebra de página do Codex, que agora é do auxiliar) terminam numa linha em branco, então pular não junta.
    let sep: string
    if (escritos === 0) sep = orig[0]?.separador ?? ""
    else if (i !== undefined && ultimoOrig !== null && anteriorComNos(i) === ultimoOrig) sep = orig[i].separador
    else sep = "\n\n"
    corpo += sep + md
    ultimoOrig = i ?? null
    anterior = md
    escritos++
  }
  let final: string
  if (!fonte) final = escritos ? "\n" : ""
  else if (!escritos) final = orig.length ? "" : fonte.final
  else if (ultimoOrig !== null && ultimoOrig === anteriorComNos(orig.length)) final = fonte.final
  else final = fonte.final.includes("\n") ? "\n" : ""
  // uma régua (`---`) no começo do arquivo, com outra mais abaixo, seria lida como frontmatter
  if (!fonte?.frontmatter && separarFrontmatter(corpo + final).frontmatter) corpo = "***" + corpo.slice(3)
  let md = (fonte?.frontmatter ?? "") + corpo + final
  if (fonte?.crlf) md = md.replace(/\n/g, "\r\n")
  if (fonte?.bom) md = "﻿" + md
  return md
}
