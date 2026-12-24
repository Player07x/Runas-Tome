import { strToU8, zipSync, type Zippable } from "fflate"
import type { Mark, Node } from "prosemirror-model"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { abrirPar } from "../nucleo/par"
import {
  catalogoEstilos, comTemaDoLivro, folhaDaPagina, lerEstilos, lerSecao,
  type Colunas, type EstiloDoLivro, type EstiloNomeado, type EstilosDocumento, type FaixasTema, type PaginaTema, type TextoDoLivro,
} from "../nucleo/estilos"
import { tipoDaFicha, type CampoFicha } from "../nucleo/fichas"

/**
 * DOCX dos capítulos (fase 6): o documento do Tome (o `.md` com o auxiliar) vira um `.docx` que o Word e o LibreOffice
 * abrem e editam. O Word pagina de novo: o que vai é o que define as páginas (a folha, as margens, as colunas, as
 * seções, o cabeçalho e o rodapé, os estilos), não as linhas que o Tome compôs. As fontes não vão dentro do arquivo:
 * quem abre usa a fonte instalada com o mesmo nome, ou uma parecida.
 */

/** Uma imagem do capítulo, pronta: os bytes, o formato e o tamanho natural em px. */
export type ImagemParaExportar = { dados: Uint8Array; tipo: "png" | "jpeg" | "gif"; largura: number; altura: number }
export type CapituloParaExportar = { md: string; aux?: string | null; titulo?: string }
export type OpcoesDocx = {
  /** O Estilo do livro, por baixo do tema de cada capítulo (como no editor). */
  livro?: EstiloDoLivro
  /** O título do livro: as propriedades do arquivo e o `{livro}` do cabeçalho. */
  titulo?: string
  autor?: string
  /** Os bytes de uma imagem (`src` como no `.md`); sem ela, sai o texto alternativo. */
  imagem?: (src: string) => ImagemParaExportar | null | undefined
  /** O Markdown de uma nota incluída (`![[Nota]]` sozinho na linha). */
  inclusao?: (alvo: string) => string | null | undefined
}

const MM = 56.6929 // twips por mm
const tw = (mm: number) => Math.round(mm * MM)
const meio = (pt: number) => Math.round(pt * 2) // meios-pontos
const PROFUNDIDADE_INCLUSAO = 3
const FICHA_COR = "7A5A1E", FICHA_FUNDO = "F6EFDF", FICHA_FIO = "C9A86A", CAIXA_FUNDO = "F0E5CC", CAIXA_FIO = "99814E"
const LARGOS = new Set(["largo", "livro-largo", "largura-toda"])
const IMAGEM = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i

/** O texto de um XML: só os caracteres que o XML aceita, com as entidades. */
function esc(s: string): string {
  return s.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}
const hex = (cor: unknown): string | null => typeof cor === "string" && /^#[\da-f]{6}$/i.test(cor) ? cor.slice(1).toUpperCase() : null
const familia = (f: string) => esc(f.replace(/^["']|["']$/g, ""))
const fontes = (f: string) => `<w:rFonts w:ascii="${familia(f)}" w:hAnsi="${familia(f)}" w:cs="${familia(f)}" w:eastAsia="${familia(f)}"/>`
const ALINHAR: Record<string, string> = { esquerda: "left", centro: "center", direita: "right", justificado: "both" }

type Texto = Required<Pick<TextoDoLivro, "corpoPt" | "entrelinha" | "alinhamento" | "recuoEm" | "espacamentoLinhas" | "hifenizar">>
function textoDoLivro(t: TextoDoLivro | undefined): Texto {
  const recuoEm = t?.recuoEm ?? 0
  return {
    corpoPt: t?.corpoPt ?? 10.5, entrelinha: t?.entrelinha ?? 1.4, alinhamento: t?.alinhamento ?? "justificado",
    recuoEm, espacamentoLinhas: t?.espacamentoLinhas ?? (recuoEm ? 0 : 0.5),
    hifenizar: t?.hifenizar ?? (t?.alinhamento === undefined || t.alinhamento === "justificado"),
  }
}

/** Uma seção do Word: a folha, as margens, as colunas e as faixas, e como começa. */
type Secao = { pagina: PaginaTema | undefined; colunas: Colunas; comeca: "continua" | "pagina" | "direita"; capitulo: string }
/** Uma parte do pacote (cabeçalho, rodapé, imagem) e o id dela nas relações do documento. */
type Parte = { id: string; caminho: string; tipo: string; conteudo: Uint8Array | string; relacao: string }

const COLUNAS_PADRAO: Colunas = { n: 2, vao: 6, fio: true }

class Escritor {
  private corpo: string[] = []
  private partes: Parte[] = []
  private rels = 0
  private notas: string[] = []
  private numeracoes: { abstrato: number; inicio: number }[] = []
  private faixas = new Map<string, string>()
  private estilosPar = new Map<string, EstiloNomeado>()
  private estilosChar = new Map<string, EstiloNomeado>()
  private imagens = new Map<string, { id: string; img: ImagemParaExportar } | null>()
  private marcadores = new Map<string, string>()
  private desenhos = 0
  private espelhada = false
  private profundidade = 0
  private secao: Secao | null = null
  private inicioDaSecao = -1
  private larguraTexto = tw(174)
  private definicoes = new Map<string, Node>()
  private destinos = new Map<string, { nome: string; texto: string }>()
  readonly texto: Texto

  constructor(private opcoes: OpcoesDocx) {
    this.texto = textoDoLivro(opcoes.livro?.texto)
  }

  private rel(tipo: string, alvo: string, externo = false): string {
    const id = "rIdT" + ++this.rels
    this.partes.push({ id, caminho: externo ? alvo : "", tipo, conteudo: "", relacao: externo ? "External" : "" })
    return id
  }

  /** Um capítulo: começa numa página nova, com o tema dele por cima do livro. */
  capitulo(cap: CapituloParaExportar, primeiro: boolean): void {
    const { doc } = abrirPar(cap.md, cap.aux)
    const config = lerEstilos(comTemaDoLivro(doc.attrs.tomeEstilos, this.opcoes.livro?.tema))
    this.lerCatalogos(config)
    const titulo = cap.titulo ?? doc.content.content.find(b => b.type.name === "titulo")?.textContent ?? ""
    this.definicoes = new Map()
    this.destinos = new Map()
    doc.forEach(b => { if (b.type.name === "nota") this.definicoes.set(String(b.attrs.rotulo), b) })
    this.marcarDestinos(doc)
    const tema = config.tema
    this.mudarSecao({ pagina: tema.pagina, colunas: tema.colunas ?? COLUNAS_PADRAO, comeca: primeiro ? "continua" : "pagina", capitulo: titulo })
    doc.forEach(bloco => {
      const marca = lerSecao(bloco.attrs.secao)
      if (marca && this.secao) {
        this.mudarSecao({
          pagina: marca.comeca ? marca.pagina ?? tema.pagina : this.secao.pagina,
          colunas: marca.colunas ?? this.secao.colunas, comeca: marca.comeca ?? "continua", capitulo: titulo,
        })
      }
      this.bloco(bloco, {})
    })
  }

  private lerCatalogos(config: EstilosDocumento): void {
    for (const e of catalogoEstilos(config, "paragrafo")) this.estilosPar.set(e.id, e)
    for (const e of catalogoEstilos(config, "caractere")) this.estilosChar.set(e.id, e)
  }

  /** Os títulos e os blocos com `^id` viram marcadores do Word, para as referências cruzadas. */
  private marcarDestinos(doc: Node): void {
    let ultimo = ""
    doc.descendants(no => {
      if (no.type.name === "titulo") {
        ultimo = no.textContent
        this.destinos.set("#" + normal(no.textContent), { nome: this.nomeDoMarcador("t" + no.textContent), texto: no.textContent })
      }
      if (typeof no.attrs.ancora === "string" && no.attrs.ancora) {
        const texto = no.type.name === "titulo" ? no.textContent : ultimo || no.attrs.ancora
        this.destinos.set("#^" + no.attrs.ancora, { nome: this.nomeDoMarcador("a" + no.attrs.ancora), texto })
      }
      return no.isBlock
    })
  }

  private nomeDoMarcador(chave: string): string {
    let nome = this.marcadores.get(chave)
    if (!nome) {
      nome = "_tome" + (this.marcadores.size + 1) + "_" + chave.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").slice(0, 24)
      this.marcadores.set(chave, nome)
    }
    return nome
  }

  /** Fecha a seção de antes (o `sectPr` vai no último parágrafo dela) e abre a nova. */
  private mudarSecao(nova: Secao): void {
    // Sem nada escrito na seção de antes (a marca no primeiro bloco do capítulo), a nova toma o lugar dela.
    if (this.secao && this.corpo.length === this.inicioDaSecao) nova = { ...nova, comeca: nova.comeca === "continua" ? this.secao.comeca : nova.comeca }
    else if (this.secao) this.corpo.push(`<w:p><w:pPr>${this.propriedadesDaSecao(this.secao)}</w:pPr></w:p>`)
    this.secao = nova
    this.inicioDaSecao = this.corpo.length
    const folha = folhaDaPagina(nova.pagina), m = nova.pagina?.margens ?? { cima: 18, baixo: 18, interna: 18, externa: 18 }
    const util = folha.largura - m.interna - m.externa
    const n = Math.max(1, nova.colunas.n), vao = nova.colunas.vao ?? 6
    this.larguraTexto = tw((util - vao * (n - 1)) / n)
  }

  /** O `sectPr` de `secao` (o tipo diz como ela começa: na mesma página, numa nova ou na próxima ímpar). */
  private propriedadesDaSecao(secao: Secao): string {
    const p = secao.pagina, folha = folhaDaPagina(p)
    const m = p?.margens ?? { cima: 18, baixo: 18, interna: 18, externa: 18 }
    if (p?.espelhada) this.espelhada = true
    const tipo = secao.comeca === "continua" ? "continuous" : secao.comeca === "direita" ? "oddPage" : "nextPage"
    const n = Math.max(1, secao.colunas.n)
    const primeira = p?.primeiraSemCabecalho !== false
    const refs: string[] = []
    // Sem faixa, uma vazia: no Word, a seção sem cabeçalho próprio herdaria o da seção de antes (o outro capítulo).
    const faixas = (f: FaixasTema = {}, qual: "header" | "footer") => {
      refs.push(`<w:${qual}Reference w:type="default" r:id="${this.faixa(f, qual, secao)}"/>`)
      if (this.espelhada || p?.espelhada) refs.push(`<w:${qual}Reference w:type="even" r:id="${this.faixa(p?.espelhada ? { esquerda: f.direita, centro: f.centro, direita: f.esquerda } : f, qual, secao)}"/>`)
      if (primeira && qual === "header" && Object.keys(f).length) refs.push(`<w:headerReference w:type="first" r:id="${this.faixa({}, "header", secao)}"/>`)
    }
    faixas(p?.cabecalho, "header")
    faixas(p?.rodape, "footer")
    const numero = p?.numeracao === "romano" ? "lowerRoman" : p?.numeracao === "romano-maiusculo" ? "upperRoman" : "decimal"
    return `<w:sectPr>${refs.join("")}<w:type w:val="${tipo}"/>`
      + `<w:pgSz w:w="${tw(folha.largura)}" w:h="${tw(folha.altura)}"${folha.largura > folha.altura ? ' w:orient="landscape"' : ""}/>`
      + `<w:pgMar w:top="${tw(m.cima)}" w:right="${tw(m.externa)}" w:bottom="${tw(m.baixo)}" w:left="${tw(m.interna)}" w:header="${tw(Math.max(5, m.cima / 2))}" w:footer="${tw(Math.max(5, m.baixo / 2))}" w:gutter="0"/>`
      + `<w:pgNumType w:fmt="${numero}"${p?.inicio ? ` w:start="${p.inicio}"` : ""}/>`
      + `<w:cols w:num="${n}" w:space="${tw(secao.colunas.vao ?? 6)}"${n > 1 && secao.colunas.fio ? ' w:sep="1"' : ""}/>`
      + (primeira && p?.cabecalho ? "<w:titlePg/>" : "") + "</w:sectPr>"
  }

  /** O cabeçalho ou o rodapé com os três lugares (esquerda, centro e direita) e os campos de página. */
  private faixa(f: FaixasTema, qual: "header" | "footer", secao: Secao): string {
    const folha = folhaDaPagina(secao.pagina), m = secao.pagina?.margens ?? { cima: 18, baixo: 18, interna: 18, externa: 18 }
    const util = tw(folha.largura - m.interna - m.externa)
    const corpo = [f.esquerda, f.centro, f.direita].map(t => this.textoDaFaixa(t ?? "", secao.capitulo))
    const xml = `<w:${qual === "header" ? "hdr" : "ftr"} ${NS}><w:p><w:pPr><w:pStyle w:val="${qual === "header" ? "Cabecalho" : "Rodape"}"/>`
      + `<w:tabs><w:tab w:val="center" w:pos="${Math.round(util / 2)}"/><w:tab w:val="right" w:pos="${util}"/></w:tabs></w:pPr>`
      + (Object.keys(f).length ? `${corpo[0]}<w:r><w:tab/></w:r>${corpo[1]}<w:r><w:tab/></w:r>${corpo[2]}` : "")
      + `</w:p></w:${qual === "header" ? "hdr" : "ftr"}>`
    let id = this.faixas.get(xml)
    if (!id) {
      id = "rIdT" + ++this.rels
      const nome = `${qual}${this.faixas.size + 1}.xml`
      this.partes.push({ id, caminho: nome, tipo: qual, conteudo: xml, relacao: "" })
      this.faixas.set(xml, id)
    }
    return id
  }

  private textoDaFaixa(t: string, capitulo: string): string {
    return t.split(/(\{pagina\}|\{paginas\})/).map(parte =>
      parte === "{pagina}" ? campo("PAGE", "1") : parte === "{paginas}" ? campo("NUMPAGES", "1")
        : parte ? `<w:r><w:t xml:space="preserve">${esc(parte.replaceAll("{capitulo}", capitulo).replaceAll("{livro}", this.opcoes.titulo ?? ""))}</w:t></w:r>` : "").join("")
  }

  // ——— blocos ———

  private bloco(no: Node, c: { estilo?: string; esquerda?: number; lista?: { num: number; nivel: number }; cor?: string; ficha?: boolean }): void {
    const tipo = no.type.name
    if (tipo === "nota" || tipo === "bruto") return
    if (tipo === "paragrafo") {
      const alvo = inclusaoSozinha(no)
      if (alvo !== null) { this.incluir(alvo); return }
      this.corpo.push(this.paragrafo(no, c))
      return
    }
    if (tipo === "titulo") { this.corpo.push(this.paragrafo(no, { ...c, estilo: "Titulo" + Math.min(6, Math.max(1, Number(no.attrs.nivel) || 1)) })); return }
    if (tipo === "citacao") { no.forEach(f => this.bloco(f, { ...c, estilo: c.estilo ?? "Citacao", esquerda: (c.esquerda ?? 0) + tw(4) })); return }
    if (tipo === "caixa") { this.caixa(no, c); return }
    if (tipo === "lista" || tipo === "lista_numerada") { this.lista(no, c); return }
    if (tipo === "bloco_codigo") {
      for (const linha of no.textContent.split("\n")) this.corpo.push(`<w:p><w:pPr><w:pStyle w:val="Codigo"/>${recuo(c.esquerda)}</w:pPr>${corrida(linha, "")}</w:p>`)
      return
    }
    if (tipo === "regua") { this.corpo.push(`<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="${CAIXA_FIO}"/></w:pBdr></w:pPr></w:p>`); return }
    if (tipo === "tabela") { this.tabela(no, c); return }
    if (tipo === "matematica_bloco") { this.corpo.push(`<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${corrida(String(no.attrs.tex), "<w:i/>")}</w:p>`); return }
    if (tipo === "sumario") {
      this.corpo.push(`<w:p>${campo('TOC \\o "1-3" \\h \\z \\u', "Atualize o campo para ver o sumário (F9 no Word).")}</w:p>`)
      return
    }
    if (no.isTextblock) { this.corpo.push(this.paragrafo(no, c)); return }
    no.forEach(f => this.bloco(f, c))
  }

  private incluir(alvo: string): void {
    const md = this.profundidade < PROFUNDIDADE_INCLUSAO ? this.opcoes.inclusao?.(alvo) : null
    if (md === null || md === undefined) {
      const aviso = this.opcoes.inclusao ? `Nota incluída não encontrada: ${alvo}` : `Incluído do cofre: ${alvo}`
      this.corpo.push(`<w:p>${corrida(aviso, `<w:i/><w:color w:val="8A5A4A"/>`)}</w:p>`)
      return
    }
    this.profundidade++
    try { lerMarkdown(md).doc.forEach(b => this.bloco(b, {})) } finally { this.profundidade-- }
  }

  private paragrafo(no: Node, c: { estilo?: string; esquerda?: number; lista?: { num: number; nivel: number }; cor?: string; ficha?: boolean; prefixo?: string }): string {
    const a = no.attrs
    const proprio = typeof a.estilo === "string" && a.estilo ? idDoEstilo(a.estilo) : null
    const estilo = proprio ?? c.estilo
    const p: string[] = []
    if (estilo) p.push(`<w:pStyle w:val="${estilo}"/>`)
    if (a.quebraAntes === "pagina" || a.quebraAntes === "direita") p.push("<w:pageBreakBefore/>")
    // A lista põe o recuo pela numeração; a tarefa leva a caixa no lugar do marcador.
    const recuoDaLista = c.lista ? tw(6.35 * (c.lista.nivel + 1)) : 0
    if (c.lista && !c.prefixo) p.push(`<w:numPr><w:ilvl w:val="${c.lista.nivel}"/><w:numId w:val="${c.lista.num}"/></w:numPr>`)
    const antes = numero(a.espacoAntes), depois = numero(a.espacoDepois), entrelinha = numero(a.entrelinha)
    if (antes !== null || depois !== null || entrelinha !== null) {
      p.push(`<w:spacing${antes !== null ? ` w:before="${Math.round(antes * 20)}"` : ""}${depois !== null ? ` w:after="${Math.round(depois * 20)}"` : ""}${entrelinha !== null ? ` w:line="${Math.round(entrelinha * 240)}" w:lineRule="auto"` : ""}/>`)
    }
    const r = numero(a.recuo)
    if (c.lista && c.prefixo) p.push(`<w:ind w:left="${recuoDaLista}" w:hanging="${tw(4.5)}"/>`)
    else if (!c.lista && (c.esquerda || r !== null)) p.push(`<w:ind${c.esquerda ? ` w:left="${c.esquerda}"` : ""}${r !== null ? ` w:firstLine="${tw(r)}"` : ""}/>`)
    if (typeof a.alinhamento === "string" && ALINHAR[a.alinhamento]) p.push(`<w:jc w:val="${ALINHAR[a.alinhamento]}"/>`)
    const quebraColuna = a.quebraAntes === "coluna" ? '<w:r><w:br w:type="column"/></w:r>' : ""
    const marcador = no.type.name === "titulo" || a.ancora ? this.destinoDoBloco(no) : null
    const inicio = marcador ? `<w:bookmarkStart w:id="${marcador.id}" w:name="${marcador.nome}"/>` : ""
    const fim = marcador ? `<w:bookmarkEnd w:id="${marcador.id}"/>` : ""
    return `<w:p>${p.length ? `<w:pPr>${p.join("")}</w:pPr>` : ""}${quebraColuna}${inicio}${c.prefixo ? corrida(c.prefixo, "") : ""}${this.inline(no, c.cor ? `<w:color w:val="${c.cor}"/>` : "")}${fim}</w:p>`
  }

  private marcadoresFeitos = new Set<string>()
  private destinoDoBloco(no: Node): { id: number; nome: string } | null {
    const d = no.type.name === "titulo" ? this.destinos.get("#" + normal(no.textContent)) : this.destinos.get("#^" + no.attrs.ancora)
    if (!d || this.marcadoresFeitos.has(d.nome)) return null
    this.marcadoresFeitos.add(d.nome)
    return { id: this.marcadoresFeitos.size, nome: d.nome }
  }

  private caixa(no: Node, c: { esquerda?: number }): void {
    const tipo = String(no.attrs.tipo ?? "nota").toLowerCase()
    if (LARGOS.has(tipo) || tipo === "colunas" || tipo === "quadro") {
      no.forEach(f => { if (f.type.name !== "caixa_titulo" || f.textContent) this.bloco(f, c) })
      return
    }
    const ficha = tipoDaFicha(tipo)
    const fundo = ficha ? FICHA_FUNDO : CAIXA_FUNDO, fio = ficha ? FICHA_FIO : CAIXA_FIO
    const dentro = new Escritor(this.opcoes)
    dentro.compartilhar(this)
    no.forEach(f => {
      if (f.type.name === "caixa_titulo") { if (f.textContent) dentro.corpo.push(dentro.paragrafo(f, { estilo: "TituloCaixa", cor: ficha ? FICHA_COR : undefined })) }
      else if (f.type.name === "ficha_campos") dentro.corpo.push(dentro.campos(f.attrs.campos as CampoFicha[]))
      else dentro.bloco(f, { ficha: !!ficha })
    })
    this.receber(dentro)
    const bordas = ficha
      ? `<w:top w:val="single" w:sz="6" w:color="${fio}"/><w:left w:val="single" w:sz="6" w:color="${fio}"/><w:bottom w:val="single" w:sz="6" w:color="${fio}"/><w:right w:val="single" w:sz="6" w:color="${fio}"/>`
      : `<w:left w:val="single" w:sz="18" w:color="${fio}"/>`
    const conteudo = dentro.corpo.length ? dentro.corpo.join("") : "<w:p/>"
    this.corpo.push(`<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${c.esquerda ? `<w:tblInd w:w="${c.esquerda}" w:type="dxa"/>` : ""}<w:tblBorders>${bordas}</w:tblBorders>`
      + `<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="100" w:type="dxa"/><w:left w:w="140" w:type="dxa"/><w:bottom w:w="100" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr>`
      + `<w:tblGrid><w:gridCol w:w="${this.larguraTexto}"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:tcPr><w:tcW w:w="5000" w:type="pct"/><w:shd w:val="clear" w:color="auto" w:fill="${fundo}"/></w:tcPr>${conteudo}</w:tc></w:tr></w:tbl>`
      + `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="120" w:lineRule="exact"/></w:pPr></w:p>`)
  }

  private campos(campos: CampoFicha[]): string {
    const partes = (Array.isArray(campos) ? campos : []).flatMap((campo, i) => [
      ...(i ? [corrida(" · ", "")] : []), corrida(campo.rotulo + ": ", `<w:b/><w:color w:val="${FICHA_COR}"/>`), corrida(campo.valor, ""),
    ])
    return `<w:p><w:pPr><w:pStyle w:val="Normal"/><w:ind w:firstLine="0"/></w:pPr>${partes.join("")}</w:p>`
  }

  /** As caixas são escritas por outro escritor (a célula da tabela); ele usa as mesmas partes e numerações. */
  private compartilhar(de: Escritor): void {
    this.partes = de.partes; this.notas = de.notas; this.numeracoes = de.numeracoes; this.faixas = de.faixas
    this.estilosPar = de.estilosPar; this.estilosChar = de.estilosChar; this.imagens = de.imagens; this.marcadores = de.marcadores
    this.definicoes = de.definicoes; this.destinos = de.destinos; this.marcadoresFeitos = de.marcadoresFeitos
    this.rels = de.rels; this.desenhos = de.desenhos; this.profundidade = de.profundidade
    this.larguraTexto = de.larguraTexto - 280
  }
  private receber(de: Escritor): void { this.rels = de.rels; this.desenhos = de.desenhos }

  private lista(no: Node, c: { esquerda?: number; lista?: { num: number; nivel: number }; ficha?: boolean }): void {
    const numerada = no.type.name === "lista_numerada"
    const nivel = c.lista ? Math.min(8, c.lista.nivel + 1) : 0
    const inicio = Number.isSafeInteger(no.attrs.inicio) && no.attrs.inicio >= 0 ? Number(no.attrs.inicio) : 1
    this.numeracoes.push({ abstrato: numerada ? (no.attrs.separador === ")" ? 3 : 2) : 1, inicio })
    const num = this.numeracoes.length
    no.forEach(item => {
      const tarefa = item.attrs.tarefa
      item.forEach((filho, _, k) => {
        if (k === 0 && filho.type.name === "paragrafo") {
          this.corpo.push(this.paragrafo(filho, { ...c, lista: { num, nivel }, prefixo: typeof tarefa === "boolean" ? (tarefa ? "☑ " : "☐ ") : undefined }))
        } else if (filho.type.name === "lista" || filho.type.name === "lista_numerada") this.bloco(filho, { ...c, lista: { num, nivel } })
        // O resto do item (outro parágrafo, uma tabela) fica no recuo do texto do item, sem marcador.
        else this.bloco(filho, { ...c, lista: undefined, esquerda: tw(6.35 * (nivel + 1)) })
      })
    })
  }

  private tabela(no: Node, c: { esquerda?: number }): void {
    const linhas: Node[] = []
    no.forEach(l => linhas.push(l))
    const colunas = Math.max(1, ...linhas.map(l => { let n = 0; l.forEach(cel => { n += Number(cel.attrs.colspan) || 1 }); return n }))
    const fracoes = Array.isArray(no.attrs.larguras) && no.attrs.larguras.length === colunas && no.attrs.larguras.every((x: unknown) => typeof x === "number" && x > 0)
      ? (no.attrs.larguras as number[]) : Array.from({ length: colunas }, () => 1)
    const soma = fracoes.reduce((a, b) => a + b, 0)
    const larguras = fracoes.map(f => Math.round(this.larguraTexto * f / soma))
    const alinhamentos = Array.isArray(no.attrs.alinhamentos) ? no.attrs.alinhamentos as (string | null)[] : []
    const borda = hex(no.attrs.corBorda) ?? "B9AE9C"
    const repetir = no.attrs.repetirCabecalho !== false
    const abertas: number[] = Array.from({ length: colunas }, () => 0)
    const xml: string[] = []
    linhas.forEach((linha, li) => {
      const celulas: Node[] = []
      linha.forEach(cel => celulas.push(cel))
      const cabecalho = celulas.length > 0 && celulas.every(cel => cel.type.name === "cabecalho")
      const tcs: string[] = []
      let col = 0, k = 0
      while (col < colunas) {
        if (abertas[col]! > 0) {
          // Continuação de uma célula que desce mais de uma linha.
          abertas[col]!--
          tcs.push(`<w:tc><w:tcPr><w:tcW w:w="${larguras[col]}" w:type="dxa"/><w:vMerge/></w:tcPr><w:p/></w:tc>`)
          col++
          continue
        }
        const cel = celulas[k++]
        if (!cel) { tcs.push(`<w:tc><w:tcPr><w:tcW w:w="${larguras[col]}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`); col++; continue }
        const span = Math.min(colunas - col, Math.max(1, Number(cel.attrs.colspan) || 1))
        const rowspan = Math.max(1, Number(cel.attrs.rowspan) || 1)
        if (rowspan > 1) for (let i = 0; i < span; i++) abertas[col + i] = rowspan - 1
        const largura = larguras.slice(col, col + span).reduce((a, b) => a + b, 0)
        const fundo = hex(cel.attrs.fundo) ?? (cel.type.name === "cabecalho" ? "EFE8DA" : null)
        const vertical = cel.attrs.vertical === "centro" ? "center" : cel.attrs.vertical === "baixo" ? "bottom" : null
        const jc = ALINHAR[alinhamentos[col] ?? ""] ?? null
        const pars: string[] = []
        cel.forEach(p => {
          let x = this.paragrafo(p, { estilo: cel.type.name === "cabecalho" ? "CabecalhoTabela" : "Celula" })
          if (jc && !/<w:jc /.test(x)) x = x.replace("</w:pPr>", `<w:jc w:val="${jc}"/></w:pPr>`)
          pars.push(x)
        })
        tcs.push(`<w:tc><w:tcPr><w:tcW w:w="${largura}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""}${rowspan > 1 ? '<w:vMerge w:val="restart"/>' : ""}`
          + `${fundo ? `<w:shd w:val="clear" w:color="auto" w:fill="${fundo}"/>` : ""}${vertical ? `<w:vAlign w:val="${vertical}"/>` : ""}</w:tcPr>${pars.join("") || "<w:p/>"}</w:tc>`)
        col += span
      }
      xml.push(`<w:tr>${cabecalho && repetir && li < 3 ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${tcs.join("")}</w:tr>`)
    })
    const b = (lado: string) => `<w:${lado} w:val="single" w:sz="4" w:space="0" w:color="${borda}"/>`
    this.corpo.push(`<w:tbl><w:tblPr><w:tblW w:w="${larguras.reduce((a, x) => a + x, 0)}" w:type="dxa"/>${c.esquerda ? `<w:tblInd w:w="${c.esquerda}" w:type="dxa"/>` : ""}`
      + `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(b).join("")}</w:tblBorders><w:tblLayout w:type="fixed"/>`
      + `<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr>`
      + `<w:tblGrid>${larguras.map(l => `<w:gridCol w:w="${l}"/>`).join("")}</w:tblGrid>${xml.join("")}</w:tbl>`
      + `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="120" w:lineRule="exact"/></w:pPr></w:p>`)
  }

  // ——— texto na linha ———

  private inline(no: Node, base: string): string {
    const saida: string[] = []
    no.forEach(filho => {
      const tipo = filho.type.name
      if (tipo === "text") { saida.push(this.trecho(filho.text ?? "", filho.marks, base)); return }
      if (tipo === "quebra") { saida.push("<w:r><w:br/></w:r>"); return }
      if (tipo === "imagem") { saida.push(this.imagem(filho)); return }
      if (tipo === "inclusao") { saida.push(this.trecho(String(filho.attrs.alvo).split("|")[0]!, filho.marks, base + "<w:i/>")); return }
      if (tipo === "matematica") { saida.push(this.trecho(String(filho.attrs.tex), filho.marks, base + "<w:i/>")); return }
      if (tipo === "referencia") { saida.push(this.referencia(filho, base)); return }
      if (tipo === "nota_ref") { saida.push(this.notaDeRodape(filho)); return }
      // Comentários e HTML que o Tome não entende não vão para o livro.
    })
    return saida.join("")
  }

  private trecho(texto: string, marcas: readonly Mark[], base: string): string {
    if (!texto) return ""
    let r = base, estilo = ""
    let link: Mark | undefined
    for (const m of marcas) {
      const n = m.type.name
      if (n === "negrito") r += "<w:b/>"
      else if (n === "italico") r += "<w:i/>"
      else if (n === "tachado") r += "<w:strike/>"
      else if (n === "sublinhado") r += '<w:u w:val="single"/>'
      else if (n === "destaque") r += '<w:highlight w:val="yellow"/>'
      else if (n === "codigo") r += `${fontes("Courier New")}<w:sz w:val="${meio(this.texto.corpoPt * 0.9)}"/>`
      else if (n === "sobrescrito") r += '<w:vertAlign w:val="superscript"/>'
      else if (n === "subscrito") r += '<w:vertAlign w:val="subscript"/>'
      else if (n === "estilo_nome" && this.estilosChar.has(String(m.attrs.id))) estilo = `<w:rStyle w:val="${idDoEstilo(String(m.attrs.id))}"/>`
      else if (n === "estilo_texto") {
        const cor = hex(m.attrs.cor), tamanho = numero(m.attrs.tamanho), fonte = typeof m.attrs.fonte === "string" && m.attrs.fonte ? m.attrs.fonte : null
        if (fonte) r += fontes(fonte)
        if (cor) r += `<w:color w:val="${cor}"/>`
        if (tamanho) r += `<w:sz w:val="${meio(tamanho)}"/>`
        if (m.attrs.versalete) r += "<w:smallCaps/>"
      } else if (n === "link") link = m
      else if (n === "link_cofre") r += `<w:color w:val="${FICHA_COR}"/>`
    }
    if (link && !estilo) estilo = '<w:rStyle w:val="Hyperlink"/>'
    const run = corrida(texto, ordenar(estilo + r))
    const href = link ? String(link.attrs.href) : ""
    if (link && /^(https?:|mailto:)/i.test(href)) return `<w:hyperlink r:id="${this.rel("hyperlink", href, true)}">${run}</w:hyperlink>`
    return run
  }

  private referencia(no: Node, base: string): string {
    const alvo = String(no.attrs.alvo)
    const d = alvo.startsWith("#^") ? this.destinos.get(alvo) : this.destinos.get("#" + normal(alvo.slice(1).split("#").at(-1) ?? ""))
    const titulo = d?.texto || alvo.replace(/^#\^?/, "")
    if (!d) return corrida(titulo, base)
    const mostrar = no.attrs.mostrar
    const pagina = campo(`PAGEREF ${d.nome} \\h`, "?")
    const ref = campo(`REF ${d.nome} \\h`, titulo)
    return mostrar === "pagina" ? pagina : mostrar === "ambos" ? ref + corrida(", p. ", base) + pagina : ref
  }

  private notaDeRodape(no: Node): string {
    const id = this.notas.length + 1
    const texto = typeof no.attrs.texto === "string" ? no.attrs.texto : null
    const definicao = this.definicoes.get(String(no.attrs.rotulo))
    const dentro = new Escritor(this.opcoes)
    dentro.compartilhar(this)
    if (texto !== null) dentro.corpo.push(`<w:p><w:pPr><w:pStyle w:val="TextoNota"/></w:pPr>${corrida(texto, "")}</w:p>`)
    else definicao?.forEach(b => dentro.bloco(b, { estilo: "TextoNota" }))
    this.receber(dentro)
    const pars = dentro.corpo.length ? dentro.corpo : ['<w:p><w:pPr><w:pStyle w:val="TextoNota"/></w:pPr></w:p>']
    pars[0] = pars[0]!.replace(/^<w:p>(<w:pPr>.*?<\/w:pPr>)?/, (_, ppr: string | undefined) => `<w:p>${ppr ?? ""}<w:r><w:rPr><w:rStyle w:val="ChamadaNota"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>`)
    this.notas.push(`<w:footnote w:id="${id}">${pars.join("")}</w:footnote>`)
    return `<w:r><w:rPr><w:rStyle w:val="ChamadaNota"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`
  }

  private imagem(no: Node): string {
    const src = String(no.attrs.src)
    let pronta = this.imagens.get(src)
    if (pronta === undefined) {
      const img = this.opcoes.imagem?.(src) ?? null
      pronta = img && img.largura > 0 && img.altura > 0 ? { id: "", img } : null
      if (pronta) {
        pronta.id = "rIdT" + ++this.rels
        this.partes.push({ id: pronta.id, caminho: `media/imagem${this.imagens.size + 1}.${img!.tipo === "jpeg" ? "jpg" : img!.tipo}`, tipo: "image", conteudo: img!.dados, relacao: "" })
      }
      this.imagens.set(src, pronta)
    }
    const alt = String(no.attrs.alt || "")
    if (!pronta) return alt ? corrida(`[${alt}]`, "<w:i/>") : ""
    // O tamanho do `.md` (px), sem passar da coluna; sem tamanho, o natural, também sem passar da coluna.
    const { img } = pronta
    const pedida = numero(no.attrs.largura), alta = numero(no.attrs.altura)
    let largura = pedida ?? img.largura, altura = alta ?? (pedida ? img.altura * pedida / img.largura : img.altura)
    const max = this.larguraTexto / 15 // twips → px (96 dpi)
    if (largura > max) { altura *= max / largura; largura = max }
    const cx = Math.round(largura * 9525), cy = Math.round(altura * 9525)
    const n = ++this.desenhos
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Imagem ${n}" descr="${esc(alt)}"/>`
      + `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`
      + `<pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="Imagem ${n}" descr="${esc(alt)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${pronta.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }

  // ——— o pacote ———

  montar(): Uint8Array {
    if (this.secao) this.corpo.push(this.propriedadesDaSecao(this.secao))
    const documento = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}>`
      + `<w:background w:color="${this.papel ?? "FFFFFF"}"/><w:body>${this.corpo.join("")}</w:body></w:document>`
    const relacoes = this.partes.map(p => p.relacao === "External"
      ? `<Relationship Id="${p.id}" Type="${REL}/${p.tipo}" Target="${esc(p.caminho)}" TargetMode="External"/>`
      : p.caminho ? `<Relationship Id="${p.id}" Type="${REL}/${p.tipo}" Target="${p.caminho}"/>` : "").join("")
    const arquivos: Zippable = {
      "[Content_Types].xml": strToU8(this.tipos()),
      "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
        + `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/>`
        + `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>`
        + `<Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`),
      "docProps/core.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`
        + `<dc:title>${esc(this.opcoes.titulo ?? "")}</dc:title><dc:creator>${esc(this.opcoes.autor ?? "")}</dc:creator><dc:language>pt-BR</dc:language></cp:coreProperties>`),
      "docProps/app.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Runas-Tome</Application></Properties>`),
      "word/document.xml": strToU8(documento),
      "word/_rels/document.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
        + `<Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/settings" Target="settings.xml"/>`
        + `<Relationship Id="rId3" Type="${REL}/numbering" Target="numbering.xml"/><Relationship Id="rId4" Type="${REL}/footnotes" Target="footnotes.xml"/>${relacoes}</Relationships>`),
      "word/styles.xml": strToU8(this.estilos()),
      "word/settings.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:settings ${NS}><w:displayBackgroundShape/>`
        + `${this.espelhada ? "<w:mirrorMargins/>" : ""}${this.texto.hifenizar ? '<w:autoHyphenation/><w:hyphenationZone w:val="357"/>' : ""}`
        + `${this.espelhada ? "<w:evenAndOddHeaders/>" : ""}<w:updateFields w:val="true"/><w:defaultTabStop w:val="709"/>`
        + `<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>`
        + `<w:themeFontLang w:val="pt-BR"/></w:settings>`),
      "word/numbering.xml": strToU8(this.numeracao()),
      "word/footnotes.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:footnotes ${NS}>`
        + `<w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote>`
        + `<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>`
        + `${this.notas.join("")}</w:footnotes>`),
    }
    for (const p of this.partes) {
      if (!p.caminho || p.relacao === "External") continue
      arquivos["word/" + p.caminho] = typeof p.conteudo === "string"
        ? strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${p.conteudo}`) : [p.conteudo, { level: 0 }]
    }
    return zipSync(arquivos, { level: 6, mtime: new Date("2026-01-01T00:00:00Z") })
  }

  papel: string | null = null
  corTexto: string | null = null
  fonteCorpo = "EB Garamond"
  fonteTitulo = "Cinzel"

  private tipos(): string {
    const ext = new Set(this.partes.filter(p => p.tipo === "image").map(p => p.caminho.split(".").pop()!))
    const mime: Record<string, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif" }
    const faixas = this.partes.filter(p => p.tipo === "header" || p.tipo === "footer")
      .map(p => `<Override PartName="/word/${p.caminho}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${p.tipo}+xml"/>`).join("")
    const W = "application/vnd.openxmlformats-officedocument.wordprocessingml"
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + [...ext].map(e => `<Default Extension="${e}" ContentType="${mime[e]}"/>`).join("")
      + `<Override PartName="/word/document.xml" ContentType="${W}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${W}.styles+xml"/>`
      + `<Override PartName="/word/settings.xml" ContentType="${W}.settings+xml"/><Override PartName="/word/numbering.xml" ContentType="${W}.numbering+xml"/>`
      + `<Override PartName="/word/footnotes.xml" ContentType="${W}.footnotes+xml"/>${faixas}`
      + `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>`
      + `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`
  }

  private estilos(): string {
    const t = this.texto, corpo = t.corpoPt, linha = Math.round(t.entrelinha * 240)
    const cor = this.corTexto ? `<w:color w:val="${this.corTexto}"/>` : ""
    const depois = Math.round(corpo * t.entrelinha * t.espacamentoLinhas * 20)
    const recuoPrimeira = Math.round(corpo * t.recuoEm * 20)
    const par = (id: string, nome: string, ppr: string, rpr: string, extra = "") =>
      `<w:style w:type="paragraph"${id === "Normal" ? ' w:default="1"' : ""} w:styleId="${id}"><w:name w:val="${esc(nome)}"/>${id === "Normal" ? "" : '<w:basedOn w:val="Normal"/>'}${extra}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`
    const tamanhos = [24, 16, 13, 13, 13, 13]
    const titulos = tamanhos.map((tam, i) => {
      const proprio = this.estilosPar.get("titulo-" + (i + 1))
      const fonte = proprio?.fonte ?? this.fonteTitulo
      return par("Titulo" + (i + 1), "heading " + (i + 1),
        `<w:keepNext/><w:keepLines/><w:spacing w:before="${i === 1 ? 283 : i ? 120 : 0}" w:after="${i === 0 ? 340 : i === 1 ? 170 : 60}" w:line="${i === 0 ? 276 : linha}" w:lineRule="auto"/><w:ind w:firstLine="0"/><w:jc w:val="left"/><w:outlineLvl w:val="${i}"/>`,
        `${fontes(fonte)}${proprio?.negrito === false ? "" : "<w:b/>"}${proprio?.italico ? "<w:i/>" : ""}${hex(proprio?.cor) ? `<w:color w:val="${hex(proprio?.cor)}"/>` : ""}<w:sz w:val="${meio(proprio?.tamanho ?? tam)}"/><w:szCs w:val="${meio(proprio?.tamanho ?? tam)}"/>`,
        '<w:next w:val="Normal"/>')
    })
    const proprios = [...this.estilosPar.values()].filter(e => e.id !== "normal" && !/^titulo-[1-6]$/.test(e.id)).map(e =>
      par(idDoEstilo(e.id), e.nome, e.id === "citacao" ? '<w:ind w:left="227" w:firstLine="0"/>' : e.id === "legenda" ? '<w:ind w:firstLine="0"/><w:jc w:val="center"/>' : "",
        `${e.fonte ? fontes(e.fonte) : ""}${e.negrito ? "<w:b/>" : ""}${e.italico ? "<w:i/>" : ""}${hex(e.cor) ? `<w:color w:val="${hex(e.cor)}"/>` : ""}${e.tamanho ? `<w:sz w:val="${meio(e.tamanho)}"/>` : ""}`))
    const caracteres = [...this.estilosChar.values()].map(e =>
      `<w:style w:type="character" w:styleId="${idDoEstilo(e.id)}"><w:name w:val="${esc(e.nome)}"/><w:qFormat/><w:rPr>${e.fonte ? fontes(e.fonte) : ""}${e.negrito ? "<w:b/>" : ""}${e.italico ? "<w:i/>" : ""}${hex(e.cor) ? `<w:color w:val="${hex(e.cor)}"/>` : ""}${e.tamanho ? `<w:sz w:val="${meio(e.tamanho)}"/>` : ""}</w:rPr></w:style>`)
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles ${NS}>`
      + `<w:docDefaults><w:rPrDefault><w:rPr>${fontes(this.fonteCorpo)}<w:sz w:val="${meio(corpo)}"/><w:szCs w:val="${meio(corpo)}"/><w:lang w:val="pt-BR" w:eastAsia="pt-BR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>`
      + `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="${linha}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
      + par("Normal", "Normal", `<w:widowControl/><w:spacing w:after="${depois}" w:line="${linha}" w:lineRule="auto"/>${recuoPrimeira ? `<w:ind w:firstLine="${recuoPrimeira}"/>` : ""}<w:jc w:val="${ALINHAR[t.alinhamento]}"/>`, cor)
      + titulos.join("")
      + par("TituloCaixa", "Título da caixa", '<w:keepNext/><w:spacing w:after="60"/><w:ind w:firstLine="0"/><w:jc w:val="left"/>', `${fontes(this.fonteTitulo)}<w:b/><w:sz w:val="${meio(corpo * 1.1)}"/>`)
      + par("Celula", "Célula", '<w:spacing w:after="0"/><w:ind w:firstLine="0"/><w:jc w:val="left"/>', `<w:sz w:val="${meio(9)}"/>`)
      + par("CabecalhoTabela", "Cabeçalho da tabela", '<w:spacing w:after="0"/><w:ind w:firstLine="0"/><w:jc w:val="left"/>', `<w:b/><w:sz w:val="${meio(8)}"/>`)
      + par("Codigo", "Código", '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:firstLine="0"/><w:jc w:val="left"/>', `${fontes("Courier New")}<w:sz w:val="${meio(8)}"/>`)
      + par("TextoNota", "footnote text", '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:firstLine="0"/>', `<w:sz w:val="${meio(9)}"/>`)
      + par("Cabecalho", "header", '<w:ind w:firstLine="0"/><w:jc w:val="left"/>', `${fontes(this.fonteTitulo)}<w:sz w:val="${meio(9)}"/>`)
      + par("Rodape", "footer", '<w:ind w:firstLine="0"/><w:jc w:val="left"/>', `<w:sz w:val="${meio(9)}"/>`)
      + proprios.join("")
      + `<w:style w:type="character" w:styleId="ChamadaNota"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>`
      + `<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="454E9C"/><w:u w:val="single"/></w:rPr></w:style>`
      + caracteres.join("") + "</w:styles>"
  }

  private numeracao(): string {
    const niveis = (abstrato: number) => Array.from({ length: 9 }, (_, i) => {
      const texto = abstrato === 1 ? ["•", "◦", "▪"][i % 3]! : `%${i + 1}${abstrato === 3 ? ")" : "."}`
      return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${abstrato === 1 ? "bullet" : "decimal"}"/><w:lvlText w:val="${texto}"/><w:lvlJc w:val="left"/>`
        + `<w:pPr><w:ind w:left="${tw(6.35 * (i + 1))}" w:hanging="${tw(4.5)}"/></w:pPr></w:lvl>`
    }).join("")
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering ${NS}>`
      + [1, 2, 3].map(a => `<w:abstractNum w:abstractNumId="${a}"><w:multiLevelType w:val="hybridMultilevel"/>${niveis(a)}</w:abstractNum>`).join("")
      + this.numeracoes.map((n, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${n.abstrato}"/>`
        + (n.abstrato !== 1 ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${n.inicio}"/></w:lvlOverride>` : "") + "</w:num>").join("")
      + "</w:numbering>"
  }
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
  + 'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

const normal = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR")
const numero = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) ? v : null
const recuo = (esquerda: number | undefined) => esquerda ? `<w:ind w:left="${esquerda}" w:firstLine="0"/>` : '<w:ind w:firstLine="0"/>'
/** O id de estilo do Word para um estilo do Tome (`titulo-1` → `Titulo1`, `legenda` → `Legenda`). */
function idDoEstilo(id: string): string {
  const m = /^titulo-([1-6])$/.exec(id)
  if (m) return "Titulo" + m[1]
  if (id === "normal") return "Normal"
  return id.split("-").map(p => p.charAt(0).toUpperCase() + p.slice(1)).join("")
}
function corrida(texto: string, rpr: string): string {
  if (!texto) return ""
  const partes = texto.split("\t").map(t => t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : "")
  return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ""}${partes.join("<w:tab/>")}</w:r>`
}
function campo(instrucao: string, mostrado: string): string {
  return `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${esc(instrucao)} </w:instrText></w:r>`
    + `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t xml:space="preserve">${esc(mostrado)}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`
}
/** O Word exige as propriedades da corrida numa ordem fixa (rStyle, rFonts, b, i, …). */
const ORDEM = ["rStyle", "rFonts", "b", "i", "smallCaps", "strike", "color", "sz", "highlight", "u", "vertAlign"]
function ordenar(rpr: string): string {
  const itens = rpr.match(/<w:[A-Za-z]+[^>]*\/>/g) ?? []
  const vistos = new Map<string, string>()
  for (const item of itens) vistos.set(/<w:([A-Za-z]+)/.exec(item)![1]!, item)
  return ORDEM.filter(n => vistos.has(n)).map(n => vistos.get(n)!).join("")
}
/** `![[Nota]]` sozinho no parágrafo (o mesmo de `inclusaoSozinha` das páginas, sem o DOM). */
function inclusaoSozinha(no: Node): string | null {
  if (no.childCount !== 1 || no.firstChild!.type.name !== "inclusao") return null
  const alvo = String(no.firstChild!.attrs.alvo)
  return IMAGEM.test(alvo.split("|")[0]!.trim()) ? null : alvo
}

/**
 * O `.docx` de um ou mais capítulos, na ordem: cada um começa numa página nova, com o tema dele por cima do Estilo do
 * livro. Devolve os bytes do arquivo.
 */
export function exportarDocx(capitulos: readonly CapituloParaExportar[], opcoes: OpcoesDocx = {}): Uint8Array {
  const escritor = new Escritor(opcoes)
  const primeiro = capitulos[0]
  const tema = lerEstilos(comTemaDoLivro(primeiro ? abrirPar(primeiro.md, primeiro.aux).doc.attrs.tomeEstilos : null, opcoes.livro?.tema)).tema
  escritor.papel = hex(tema.papel)
  escritor.corTexto = hex(tema.texto)
  if (tema.corpo) escritor.fonteCorpo = tema.corpo
  if (tema.titulos) escritor.fonteTitulo = tema.titulos
  capitulos.forEach((cap, i) => escritor.capitulo(cap, i === 0))
  return escritor.montar()
}
