/**
 * O leitor de Markdown do Tome: o `@lezer/markdown` (o mesmo do editor do Codex) com o GFM e a sintaxe do Obsidian
 * que o Codex aceita. As extensões de linha seguem `app/src/markdown/lezer-obsidian.ts` do Codex, para o Tome e o
 * Codex lerem o mesmo texto do mesmo jeito; as de bloco (notas de rodapé, `$$` e `%%` de várias linhas) são novas.
 */
import { GFM, parser, type BlockContext, type Line, type MarkdownConfig } from "@lezer/markdown"

const COLCHETE = 91 // [
const EXCLAMACAO = 33 // !
const IGUAL = 61 // =
const PORCENTO = 37 // %
const CIFRAO = 36 // $
const CIRCUNFLEXO = 94 // ^

const PONTUACAO = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~¡-¿‐-‧]/

const DESTAQUE = { resolve: "Destaque", mark: "DestaqueMarca" }

/** Fecha um bloco de várias linhas que começa com `abre` e termina numa linha com `fecha`. */
/**
 * Bloco entre cercas (`$$` ou `%%`). Se fecha na mesma linha, só é bloco quando a linha não tem mais nada depois
 * (`$$x$$`); `mesmaLinha: false` faz a linha inteira ficar no parágrafo (`%%nota%%` é comentário na linha).
 */
function blocoCercado(nome: string, abre: RegExp, fecha: string, mesmaLinha = true) {
  return (cx: BlockContext, line: Line): boolean => {
    if (!abre.test(line.text.slice(line.pos))) return false
    const inicio = cx.lineStart + line.pos
    const resto = line.text.slice(line.pos + 2)
    // fecha na mesma linha?
    const i = resto.indexOf(fecha)
    if (i >= 0) {
      if (!mesmaLinha || resto.slice(i + fecha.length).trim()) return false
      cx.nextLine()
      cx.addElement(cx.elt(nome, inicio, cx.prevLineEnd()))
      return true
    }
    while (cx.nextLine()) {
      if (line.text.includes(fecha)) {
        const fim = cx.lineStart + line.text.length
        cx.nextLine()
        cx.addElement(cx.elt(nome, inicio, fim))
        return true
      }
    }
    cx.addElement(cx.elt(nome, inicio, cx.prevLineEnd()))
    return true
  }
}

export const sintaxeObsidian: MarkdownConfig = {
  defineNodes: [
    "LinkCofre",
    "Inclusao",
    "LinkCofreMarca",
    "Destaque",
    "DestaqueMarca",
    "Comentario",
    "Matematica",
    "NotaRef",
    "NotaInline",
    {
      name: "NotaDef",
      block: true,
      // continua nas linhas com 4 espaços de recuo e nas linhas em branco entre elas, como no Obsidian
      composite(_cx, line) {
        if (line.next < 0) return true
        if (line.indent < line.baseIndent + 4) return false
        line.moveBaseColumn(line.baseIndent + 4)
        return true
      },
    },
    "NotaDefMarca",
    { name: "MatematicaBloco", block: true },
    { name: "ComentarioBloco", block: true },
  ],
  parseBlock: [
    {
      name: "NotaDef",
      before: "LinkReference",
      parse(cx, line) {
        const m = /^\[\^([^\]\s]+)\]:[ \t]?/.exec(line.text.slice(line.pos))
        if (!m) return false
        // a nota vai até uma linha em branco seguida de linha sem recuo, como no Obsidian
        const inicio = cx.lineStart + line.pos
        cx.startComposite("NotaDef", line.pos)
        cx.addElement(cx.elt("NotaDefMarca", inicio, inicio + m[0].length))
        line.moveBase(line.pos + m[0].length)
        return null
      },
    },
    { name: "MatematicaBloco", before: "FencedCode", parse: blocoCercado("MatematicaBloco", /^\$\$/, "$$") },
    { name: "ComentarioBloco", before: "FencedCode", parse: blocoCercado("ComentarioBloco", /^%%/, "%%", false) },
  ],
  parseInline: [
    {
      name: "LinkCofre",
      parse(cx, next, pos) {
        const inclusao = next === EXCLAMACAO
        const abre = inclusao ? pos + 1 : pos
        if ((inclusao && cx.char(abre) !== COLCHETE) || (!inclusao && next !== COLCHETE) || cx.char(abre + 1) !== COLCHETE) return -1
        const resto = cx.slice(abre + 2, cx.end)
        const fecha = resto.search(/\]\]|\n|\[\[/)
        if (fecha <= 0 || resto.slice(fecha, fecha + 2) !== "]]") return -1
        const fim = abre + 2 + fecha + 2
        return cx.addElement(cx.elt(inclusao ? "Inclusao" : "LinkCofre", pos, fim, [cx.elt("LinkCofreMarca", pos, abre + 2), cx.elt("LinkCofreMarca", fim - 2, fim)]))
      },
      before: "Link",
    },
    {
      name: "NotaRef",
      parse(cx, next, pos) {
        // [^1]
        if (next === COLCHETE && cx.char(pos + 1) === CIRCUNFLEXO) {
          const m = /^\[\^([^\]\s]+)\]/.exec(cx.slice(pos, cx.end))
          return m ? cx.addElement(cx.elt("NotaRef", pos, pos + m[0].length)) : -1
        }
        // ^[nota no próprio texto]
        if (next === CIRCUNFLEXO && cx.char(pos + 1) === COLCHETE) {
          const fecha = cx.slice(pos + 2, cx.end).search(/\]|\n/)
          if (fecha < 0 || cx.char(pos + 2 + fecha) !== 93) return -1
          return cx.addElement(cx.elt("NotaInline", pos, pos + 2 + fecha + 1))
        }
        return -1
      },
      before: "LinkCofre",
    },
    {
      name: "Destaque",
      parse(cx, next, pos) {
        if (next !== IGUAL || cx.char(pos + 1) !== IGUAL || cx.char(pos + 2) === IGUAL) return -1
        const antes = cx.slice(pos - 1, pos)
        const depois = cx.slice(pos + 2, pos + 3)
        const eAntes = /\s|^$/.test(antes), eDepois = /\s|^$/.test(depois)
        const pAntes = PONTUACAO.test(antes), pDepois = PONTUACAO.test(depois)
        return cx.addDelimiter(DESTAQUE, pos, pos + 2, !eDepois && (!pDepois || eAntes || pAntes), !eAntes && (!pAntes || eDepois || pDepois))
      },
      after: "Emphasis",
    },
    {
      name: "Comentario",
      parse(cx, next, pos) {
        if (next !== PORCENTO || cx.char(pos + 1) !== PORCENTO) return -1
        const fecha = cx.slice(pos + 2, cx.end).indexOf("%%")
        const fim = fecha < 0 ? cx.end : pos + 2 + fecha + 2
        return cx.addElement(cx.elt("Comentario", pos, fim))
      },
      before: "Emphasis",
    },
    {
      // $tex$, como o remark-math do Codex: o `$` de abrir não tem espaço depois, o de fechar não tem espaço antes
      name: "Matematica",
      parse(cx, next, pos) {
        if (next !== CIFRAO) return -1
        const duplo = cx.char(pos + 1) === CIFRAO
        const marca = duplo ? 2 : 1
        const resto = cx.slice(pos + marca, cx.end)
        if (!resto || /^\s/.test(resto)) return -1
        const fecha = duplo ? resto.indexOf("$$") : resto.search(/(?<!\\)\$/)
        if (fecha <= 0 || /\s$/.test(resto.slice(0, fecha))) return -1
        // `$a$$b$` são duas fórmulas: o `$` que fecha a primeira pode vir colado no que abre a segunda
        return cx.addElement(cx.elt("Matematica", pos, pos + marca + fecha + marca))
      },
      before: "Emphasis",
    },
  ],
}

export const leitor = parser.configure([GFM, sintaxeObsidian])
