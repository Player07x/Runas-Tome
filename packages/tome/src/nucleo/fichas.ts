/**
 * Fichas de RPG, com as mesmas regras do Runas-Codex (`app/src/core/fichas.ts`, ADR 0033 de lá): callouts comuns no
 * `.md` (`> [!magia] Chama de Surtr`), que o Obsidian mostra como qualquer callout. A primeira linha do corpo são os
 * campos (`**Custo:** 3 PM · **Tipo:** Feitiço`); no papel, os rótulos que o valor já explica somem ("3 PM · Feitiço"),
 * os outros ficam, campo vazio não sai e a criatura ganha a linha de atributos.
 */

export const FICHAS = {
  magia: "Magia", runa: "Runa", habilidade: "Habilidade", item: "Item", criatura: "Criatura", raca: "Raça", classe: "Classe", efeito: "Efeito",
} as const
export type TipoFicha = keyof typeof FICHAS
export const TIPOS_FICHA = Object.keys(FICHAS) as TipoFicha[]

/** O tipo de ficha de um callout (`[!Magia]`, `[!raça]`…), ou `null` se o callout não é ficha. */
export function tipoDaFicha(callout: unknown): TipoFicha | "statblock" | null {
  if (typeof callout !== "string") return null
  const tipo = callout.toLocaleLowerCase("pt-BR")
  if (tipo === "raça") return "raca"
  if (tipo === "statblock") return "statblock"
  return Object.hasOwn(FICHAS, tipo) ? tipo as TipoFicha : null
}

export type CampoFicha = { rotulo: string; valor: string }

const normal = (s: string) => s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "").replace(/[:.]+$/, "").trim()
/** Rótulos que o valor já explica: no papel sai só o valor. */
const OBVIOS = new Set(["custo", "tipo", "alcance", "grupo", "categoria", "raridade", "origem"])

/** Separa os campos em etiquetas (valor sozinho), atributos (criatura) e campos com rótulo. Campo vazio não entra. */
export function separarCampos(tipo: TipoFicha | "statblock", campos: readonly CampoFicha[]): { etiquetas: string[]; atributos: CampoFicha[]; campos: CampoFicha[] } {
  const saida = { etiquetas: [] as string[], atributos: [] as CampoFicha[], campos: [] as CampoFicha[] }
  for (const campo of campos) {
    const rotulo = campo.rotulo.replace(/[:.]+\s*$/, "").trim()
    let valor = campo.valor.replace(/^[\s·•|,;]+|[\s·•|,;]+$/g, "")
    // “**Custo:** Custo: 1 PV” (o rótulo repetido no valor) sai como “1 PV”.
    const repetido = /^(\p{L}[\p{L} ]*?)\s*:\s*/u.exec(valor)
    if (repetido && normal(repetido[1]) === normal(rotulo)) valor = valor.slice(repetido[0].length).trim()
    if (!valor) continue
    if (OBVIOS.has(normal(rotulo))) saida.etiquetas.push(valor)
    else if ((tipo === "criatura" || tipo === "statblock") && /\d/.test(valor) && valor.length <= 10) saida.atributos.push({ rotulo, valor })
    else saida.campos.push({ rotulo, valor })
  }
  return saida
}

const PEQUENAS = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "as", "os", "em", "no", "na", "nos", "nas", "com", "por", "para", "à", "ao", "aos", "às"])
/** “BAFO DE FOGO” → “Bafo de Fogo”; nomes que já têm minúsculas ficam como estão. */
export function nomeDaFicha(nome: string): string {
  if (nome !== nome.toLocaleUpperCase("pt-BR")) return nome
  return nome.toLocaleLowerCase("pt-BR").split(/(\s+)/)
    .map((p, i) => i > 0 && PEQUENAS.has(p) ? p : p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1)).join("")
}

/**
 * Os campos de uma linha do `.md`: `**Rótulo:** valor` (ou `**Rótulo**: valor`) um atrás do outro, separados por `·`,
 * `|`, vírgula ou quebra de linha. `null` se a linha tem outra coisa (texto antes do primeiro rótulo, nenhum rótulo).
 */
export function lerCampos(md: string): CampoFicha[] | null {
  const texto = md.replace(/\\\n|<br\s*\/?>|\n/g, " · ")
  const rotulo = /\*\*([^*\n]{1,30}?)(?::\*\*|\*\*\s*:)/g
  const campos: CampoFicha[] = []
  let fim = 0
  for (let m = rotulo.exec(texto); m; m = rotulo.exec(texto)) {
    const antes = texto.slice(fim, m.index)
    if (!campos.length) { if (antes.replace(/[\s·•|,;]+/g, "")) return null }
    else campos[campos.length - 1].valor = limpar(antes)
    campos.push({ rotulo: m[1].trim(), valor: "" })
    fim = m.index + m[0].length
  }
  if (!campos.length) return null
  campos[campos.length - 1].valor = limpar(texto.slice(fim))
  return campos.every(c => c.rotulo) ? campos : null
}
const limpar = (s: string) => s.replace(/^[\s·•|,;]+|[\s·•|,;]+$/g, "").replace(/\s+/g, " ")

/** `**Custo:** 3 PM · **Tipo:** Feitiço`: os rótulos óbvios numa linha, os outros cada um na sua (como o Codex grava). */
export function escreverCampos(campos: readonly CampoFicha[]): string {
  const validos = campos.filter(c => c.rotulo.trim())
  const md = (c: CampoFicha) => `**${c.rotulo.trim().replace(/\*/g, "")}:** ${c.valor.trim().replace(/\n+/g, " ")}`.trimEnd()
  const obvios = validos.filter(c => OBVIOS.has(normal(c.rotulo)))
  const outros = validos.filter(c => !OBVIOS.has(normal(c.rotulo)))
  return [obvios.map(md).join(" · "), ...outros.map(md)].filter(Boolean).join("\n")
}

/** Os campos de uma ficha nova, com valores de exemplo (o que se escreve por cima). */
export const MODELOS: Record<TipoFicha, { nome: string; campos: CampoFicha[]; texto: string }> = {
  magia: { nome: "Nome da Magia", texto: "O que a magia faz.", campos: [
    { rotulo: "Custo", valor: "2 PM" }, { rotulo: "Tipo", valor: "Feitiço" }, { rotulo: "Alcance", valor: "Toque" }, { rotulo: "Duração", valor: "Instantânea" }] },
  runa: { nome: "Nome da Runa", texto: "O que a runa faz.", campos: [
    { rotulo: "Custo", valor: "1 ponto" }, { rotulo: "Tipo", valor: "Proteção" }, { rotulo: "Requisito", valor: "Nenhum" }] },
  habilidade: { nome: "Nome da Habilidade", texto: "O que a habilidade faz.", campos: [
    { rotulo: "Custo", valor: "10 XP" }, { rotulo: "Requisito", valor: "Nenhum" }] },
  item: { nome: "Nome do Item", texto: "Descrição do item.", campos: [
    { rotulo: "Tipo", valor: "Arma" }, { rotulo: "Raridade", valor: "Comum" }, { rotulo: "Preço", valor: "10 moedas" }] },
  criatura: { nome: "Nome da Criatura", texto: "Descrição e táticas.", campos: [
    { rotulo: "Categoria", valor: "Fera" }, { rotulo: "PV", valor: "20" }, { rotulo: "Defesa", valor: "12" },
    { rotulo: "Força", valor: "2" }, { rotulo: "Destreza", valor: "1" }, { rotulo: "Mente", valor: "0" }, { rotulo: "Vontade", valor: "1" }, { rotulo: "Espírito", valor: "0" }] },
  raca: { nome: "Nome da Raça", texto: "Descrição da raça.", campos: [
    { rotulo: "Origem", valor: "Midgard" }, { rotulo: "Atributos", valor: "Força; Vontade" }] },
  classe: { nome: "Nome da Classe", texto: "Descrição da classe.", campos: [
    { rotulo: "Atributos", valor: "Força; Mente" }, { rotulo: "Requisito", valor: "Nenhum" }] },
  efeito: { nome: "Nome do Efeito", texto: "O que o efeito faz.", campos: [
    { rotulo: "Duração", valor: "1 cena" }, { rotulo: "Origem", valor: "Magia" }] },
}

const TIPOS_DE_MAGIA = new Set(["feitico", "ritual", "aura", "rapida", "encantamento"])
const ALCANCES = new Set(["toque", "pessoal", "projetil", "alvos", "area", "cone", "linha"])
const ROTULADO = /^(\p{L}[\p{L} ]{0,24}?)\s*:\s*(.*)$/u

/**
 * “Converter em ficha”: uma magia (ou runa) no formato antigo, com o nome em negrito (ou `###`) numa linha, o custo e o
 * tipo na linha de baixo, outros campos (“Requisito: …”) em seguida e depois o texto, vira o callout da ficha. Campo
 * vazio não entra. `null` se o trecho não tem esse formato. A mesma conversão do Codex.
 */
export function converterEmFicha(texto: string, tipo?: TipoFicha): string | null {
  // O negrito pode vir em HTML (`<strong>`), como o Tome escreve um negrito colado na quebra de linha.
  const linhas = texto.replace(/\r\n?/g, "\n").replace(/<\/?(?:strong|b)>/g, "**").trim().split("\n")
  const nome = /^(?:\*\*(.+?)\*\*|#{2,6}\s+(.+?))\s*\\?\s*$/.exec(linhas[0] ?? "")
  if (!nome) return null
  let resto = linhas.slice(1)
  const partes: string[] = []
  const rotulados: CampoFicha[] = []
  for (let primeira = true; resto.length; primeira = false) {
    const linha = resto[0].trim().replace(/\s*\\$/, "")
    if (!linha || linha.startsWith("**") || linha.length > 160) break
    const ehCusto = primeira && (/[·•|]/.test(linha) || /\d\s*(?:PV|PA|PE|PR|PM|pontos?)\b/i.test(linha))
    if (ehCusto) partes.push(...linha.split(/\s*[·•|]\s*/).map(p => p.trim()).filter(Boolean))
    else if (ROTULADO.test(linha)) { const [, r, v] = ROTULADO.exec(linha)!; rotulados.push({ rotulo: r.trim(), valor: v.trim() }) }
    else break
    resto = resto.slice(1)
  }
  const meta: string[] = []
  for (const parte of partes) {
    const proprio = ROTULADO.exec(parte)
    if (proprio && normal(proprio[1]) !== "custo") rotulados.unshift({ rotulo: proprio[1].trim(), valor: proprio[2].trim() })
    else meta.push(proprio ? proprio[2].trim() : parte)
  }
  const custo = meta.filter(p => /\d/.test(p) && /(?:PV|PA|PE|PR|PM|pontos?)\b/i.test(p))
  const tipos = meta.filter(p => !custo.includes(p) && TIPOS_DE_MAGIA.has(normal(p)))
  const alcance = meta.filter(p => !custo.includes(p) && ALCANCES.has(normal(p)))
  const outros = meta.filter(p => !custo.includes(p) && !tipos.includes(p) && !alcance.includes(p))
  const escolhido = tipo ?? (custo.some(p => /pontos?/i.test(p)) ? "runa" : "magia")
  const campos: CampoFicha[] = [
    ...custo.length ? [{ rotulo: "Custo", valor: custo.join(" · ") }] : [],
    ...tipos.length || outros.length ? [{ rotulo: "Tipo", valor: [...tipos, ...outros].join(" · ") }] : [],
    ...alcance.length ? [{ rotulo: "Alcance", valor: alcance.join(" · ") }] : [],
    ...rotulados.filter(c => c.valor),
  ]
  while (resto.length && !resto[0].trim()) resto = resto.slice(1)
  while (resto.length && !resto.at(-1)!.trim()) resto = resto.slice(0, -1)
  const corpo = resto.map(l => l.trim() ? `> ${l}` : ">")
  const linhasCampos = campos.length ? escreverCampos(campos).split("\n").map(l => `> ${l}`) : []
  return [`> [!${escolhido}] ${nomeDaFicha((nome[1] ?? nome[2]).trim())}`, ...linhasCampos, ...corpo.length ? [">", ...corpo] : []].join("\n")
}
