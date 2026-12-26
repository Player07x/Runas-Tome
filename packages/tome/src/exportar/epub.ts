import { strToU8, zipSync, type Zippable } from "fflate"
import type { CapituloParaExportar } from "./docx"
import { esc, publicarCapitulos, type OpcoesPublicar } from "./html"

/**
 * EPUB 3 (fase 6): o livro para ler num leitor de livros (Kobo, Apple Books, Google Play Livros, Calibre, Thorium).
 * Cada capítulo é um XHTML; o sumário do leitor vem dos títulos (capítulos e, dentro deles, os títulos de nível 2);
 * as notas ficam no fim de cada capítulo, marcadas como notas (`epub:type`), e as imagens vão em `imagens/`. Os
 * metadados de acessibilidade dizem o que o livro tem (sumário, títulos, texto alternativo) e o que não tem.
 */

export type OpcoesEpub = OpcoesPublicar & {
  /** O identificador do livro; sem ele, um que só muda quando o texto muda. */
  identificador?: string
  /** A data da última mudança (o EPUB exige uma); sem ela, agora. */
  modificado?: Date
}

const NS_XHTML = 'xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="pt-BR" xml:lang="pt-BR"'

// No leitor, o fundo e a cor do texto são os do leitor (o modo noturno também); as caixas e as tabelas, que têm fundo
// próprio, mantêm o texto escuro, e os links seguem a cor do texto.
const EPUB_CSS = "\nbody { max-width: none; padding: 0; background: transparent; color: inherit; }"
  + "\naside.caixa, aside.ficha, th { color: #2B2723; } a, .link-cofre, .ficha-campos b { color: inherit; }\n"

function xhtml(titulo: string, corpo: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html ${NS_XHTML}>\n<head>\n<meta charset="utf-8"/>\n<title>${esc(titulo)}</title>\n`
    + `<link rel="stylesheet" type="text/css" href="estilo.css"/>\n</head>\n<body>\n${corpo}\n</body>\n</html>\n`
}

/** Um número que só muda quando o conteúdo muda (FNV-1a de 32 bits, duas vezes, para 64 bits). */
function impressao(texto: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c, 0x01000193 + 2) >>> 0
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0")
}

/** O `.epub` dos capítulos, na ordem. Devolve os bytes do arquivo. */
export function exportarEpub(capitulos: readonly CapituloParaExportar[], opcoes: OpcoesEpub = {}): Uint8Array {
  const { capitulos: feitos, css, arquivos, titulos, arquivoDoCapitulo } = publicarCapitulos(capitulos, opcoes, "epub")
  const titulo = opcoes.titulo || feitos[0]?.titulo || "Livro"
  const id = opcoes.identificador || `urn:runas-tome:${impressao(titulo + "\u0000" + capitulos.map(c => c.md + "\u0000" + (c.aux ?? "")).join("\u0001"))}`
  const modificado = (opcoes.modificado ?? new Date()).toISOString().replace(/\.\d{3}Z$/, "Z")
  const temImagem = arquivos.length > 0

  const paginas = feitos.map((c, i) => ({
    arquivo: arquivoDoCapitulo(i),
    conteudo: xhtml(c.titulo, `<section epub:type="chapter" role="doc-chapter" aria-label="${esc(c.titulo)}">\n${c.corpo}\n</section>`),
  }))

  // O sumário do leitor: cada capítulo e, dentro dele, os títulos de nível 2.
  const itens = feitos.map((c, i) => {
    const subtitulos = titulos.filter(t => t.capitulo === i && t.nivel === 2)
    const dentro = subtitulos.length ? `<ol>${subtitulos.map(t => `<li><a href="${arquivoDoCapitulo(i)}#${t.id}">${esc(t.texto)}</a></li>`).join("")}</ol>` : ""
    return `<li><a href="${arquivoDoCapitulo(i)}">${esc(c.titulo)}</a>${dentro}</li>`
  }).join("\n")
  const nav = xhtml(titulo, `<nav epub:type="toc" role="doc-toc" id="sumario">\n<h1>Sumário</h1>\n<ol>\n${itens}\n</ol>\n</nav>\n`
    + `<nav epub:type="landmarks" hidden="hidden">\n<h2>Marcos</h2>\n<ol><li><a epub:type="toc" href="sumario.xhtml#sumario">Sumário</a></li>`
    + (paginas[0] ? `<li><a epub:type="bodymatter" href="${paginas[0].arquivo}">Começo do livro</a></li>` : "") + "</ol>\n</nav>")

  const manifesto = [
    '<item id="sumario" href="sumario.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="estilo" href="estilo.css" media-type="text/css"/>',
    ...paginas.map((p, i) => `<item id="capitulo-${i + 1}" href="${p.arquivo}" media-type="application/xhtml+xml"/>`),
    ...arquivos.map((a, i) => `<item id="imagem-${i + 1}" href="${a.caminho}" media-type="${a.tipo}"/>`),
  ].join("\n    ")
  const espinha = paginas.map((_, i) => `<itemref idref="capitulo-${i + 1}"/>`).join("\n    ")
  const opf = `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id-do-livro" xml:lang="pt-BR">\n`
    + `  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n`
    + `    <dc:identifier id="id-do-livro">${esc(id)}</dc:identifier>\n    <dc:title>${esc(titulo)}</dc:title>\n    <dc:language>pt-BR</dc:language>\n`
    + (opcoes.autor ? `    <dc:creator>${esc(opcoes.autor)}</dc:creator>\n` : "")
    + `    <meta property="dcterms:modified">${modificado}</meta>\n`
    + `    <meta property="schema:accessMode">textual</meta>\n`
    + (temImagem ? `    <meta property="schema:accessMode">visual</meta>\n` : "")
    + `    <meta property="schema:accessModeSufficient">textual</meta>\n`
    + `    <meta property="schema:accessibilityFeature">tableOfContents</meta>\n`
    + `    <meta property="schema:accessibilityFeature">structuralNavigation</meta>\n`
    + (temImagem ? `    <meta property="schema:accessibilityFeature">alternativeText</meta>\n` : "")
    + `    <meta property="schema:accessibilityHazard">none</meta>\n`
    + `    <meta property="schema:accessibilitySummary">Texto com títulos, sumário e notas com link de volta.${temImagem ? " As imagens levam o texto alternativo que o autor escreveu." : ""}</meta>\n`
    + `    <meta name="generator" content="Runas-Tome"/>\n  </metadata>\n`
    + `  <manifest>\n    ${manifesto}\n  </manifest>\n  <spine>\n    ${espinha}\n  </spine>\n</package>\n`

  const zip: Zippable = {
    // O `mimetype` vem primeiro e sem compressão, como o EPUB exige.
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
    "META-INF/container.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n`
      + `  <rootfiles><rootfile full-path="OEBPS/livro.opf" media-type="application/oebps-package+xml"/></rootfiles>\n</container>\n`),
    "OEBPS/livro.opf": strToU8(opf),
    "OEBPS/sumario.xhtml": strToU8(nav),
    "OEBPS/estilo.css": strToU8(css + EPUB_CSS),
  }
  for (const p of paginas) zip["OEBPS/" + p.arquivo] = strToU8(p.conteudo)
  for (const a of arquivos) zip["OEBPS/" + a.caminho] = [a.dados, { level: /svg/.test(a.tipo) ? 6 : 0 }]
  return zipSync(zip, { mtime: new Date("2026-01-01T00:00:00Z") })
}
