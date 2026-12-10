/**
 * Leitura simples do Markdown dos livros para as provas: separa os blocos e tira a marcação inline, guardando só
 * negrito e itálico. Não é o leitor do Codex; serve para medir texto e testar o auxiliar com o texto real.
 */

export type Run = { texto: string; negrito?: boolean; italico?: boolean }
export type TipoBloco = "titulo" | "paragrafo" | "lista" | "citacao" | "ficha" | "tabela" | "codigo"
export type Bloco = { tipo: TipoBloco; nivel?: number; md: string; runs: Run[]; texto: string }

/** Tira o frontmatter (--- ... ---) do começo. */
export function corpo(md: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(md)
  return (m ? md.slice(m[0].length) : md).replace(/\r\n/g, "\n")
}

/** As linhas do frontmatter, sem as cercas, ou "" se não houver. */
export function frontmatter(md: string): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md)
  return m ? m[1] : ""
}

const LISTA = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/

export function blocos(md: string): Bloco[] {
  const linhas = corpo(md).split("\n")
  const out: Bloco[] = []
  let i = 0
  const push = (tipo: TipoBloco, raw: string[], texto: string, nivel?: number) => {
    const runs = tipo === "tabela" || tipo === "codigo" ? [{ texto }] : inline(texto)
    out.push({ tipo, nivel, md: raw.join("\n"), runs, texto: runs.map(r => r.texto).join("") })
  }
  while (i < linhas.length) {
    const l = linhas[i]
    if (!l.trim()) { i++; continue }
    if (/^\s*(```|~~~)/.test(l)) {
      const cerca = l.trim().slice(0, 3), raw = [l]
      i++
      while (i < linhas.length && !linhas[i].trim().startsWith(cerca)) raw.push(linhas[i++])
      if (i < linhas.length) raw.push(linhas[i++])
      push("codigo", raw, raw.slice(1, -1).join("\n"))
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(l)
    if (h) { push("titulo", [l], h[2].replace(/\s+#+\s*$/, ""), h[1].length); i++; continue }
    if (/^\s*\|/.test(l)) {
      const raw: string[] = []
      while (i < linhas.length && /^\s*\|/.test(linhas[i])) raw.push(linhas[i++])
      push("tabela", raw, raw.join("\n"))
      continue
    }
    if (/^\s*>/.test(l)) {
      const raw: string[] = []
      while (i < linhas.length && /^\s*>/.test(linhas[i])) raw.push(linhas[i++])
      const sem = raw.map(x => x.replace(/^\s*>\s?/, ""))
      const ficha = /^\[!([^\]]+)\][+-]?\s*/.exec(sem[0])
      if (ficha) sem[0] = sem[0].slice(ficha[0].length)
      push(ficha ? "ficha" : "citacao", raw, sem.filter(x => x.trim()).join(" "))
      continue
    }
    if (LISTA.test(l)) {
      const raw = [l]
      i++
      while (i < linhas.length && linhas[i].trim() && !LISTA.test(linhas[i]) && /^\s{2,}/.test(linhas[i])) raw.push(linhas[i++])
      push("lista", raw, raw.map(x => x.replace(LISTA, "").trim()).join(" "))
      continue
    }
    const raw: string[] = []
    while (i < linhas.length && linhas[i].trim() && !/^(#{1,6}\s|\s*>|\s*\||\s*```|\s*~~~)/.test(linhas[i]) && !LISTA.test(linhas[i])) raw.push(linhas[i++])
    push("paragrafo", raw, raw.map(x => x.trim()).join(" "))
  }
  return out
}

/** Tira a marcação inline e devolve trechos com negrito e itálico. Espaços repetidos viram um. */
export function inline(md: string): Run[] {
  let s = md
    .replace(/!\[\[[^\]]*\]\]/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]#^|]*)[^\]]*\]\]/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/==([^=]+)==/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/&nbsp;/g, " ")
  s = s.replace(/\s+/g, " ").trim()
  const runs: Run[] = []
  let negrito = false, italico = false, atual = ""
  const corta = () => {
    if (atual) runs.push({ texto: atual, ...(negrito ? { negrito } : {}), ...(italico ? { italico } : {}) })
    atual = ""
  }
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === "\\" && i + 1 < s.length) { atual += s[++i]; continue }
    if ((c === "*" || c === "_") && s[i + 1] === c) { corta(); negrito = !negrito; i++; continue }
    if (c === "*" || (c === "_" && !(/\w/.test(s[i - 1] ?? "") && /\w/.test(s[i + 1] ?? "")))) { corta(); italico = !italico; continue }
    atual += c
  }
  corta()
  // junta vizinhos iguais e limpa espaços nas pontas do parágrafo
  const junto: Run[] = []
  for (const r of runs) {
    const ant = junto[junto.length - 1]
    if (ant && !!ant.negrito === !!r.negrito && !!ant.italico === !!r.italico) ant.texto += r.texto
    else junto.push({ ...r })
  }
  if (junto.length) {
    junto[0].texto = junto[0].texto.replace(/^ +/, "")
    junto[junto.length - 1].texto = junto[junto.length - 1].texto.replace(/ +$/, "")
  }
  return junto.filter(r => r.texto)
}
