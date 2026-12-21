import { useState, type FormEvent } from "react"
import type { Command } from "prosemirror-state"
import {
  folhaDaPagina, LIMITES_PAPEL, MAX_COLUNAS, MAX_FAIXA, MAX_MARGEM, mesmasColunas, TAMANHOS_PAPEL,
  type Colunas, type FaixasTema, type FormatoNumero, type MargensTema, type PaginaTema, type TamanhoPapel,
} from "../nucleo/estilos"
import { definirPagina } from "./pagina"
import { aplicarColunas, definirPaginaDaSecao, quebraDeSecao, type AlcanceColunas, type EstadoSecao, type QuebraSecao } from "./colunas"
import type { EstadoFormatacao } from "./formatacao"
import { Icone, type NomeIcone } from "./icones"
import { ItemMenu, SeparadorMenu, Suspenso } from "./Menus"
import { inserirQuebraDe, type TipoQuebra } from "./quebras"

type Props = { formato: EstadoFormatacao | null; executar: (comando: Command, focar?: boolean) => void; forma?: "grande" | "pequeno" | "icone" }

const RAPIDAS: { n: number; rotulo: string; icone: NomeIcone }[] = [
  { n: 1, rotulo: "Uma", icone: "colunas1" }, { n: 2, rotulo: "Duas", icone: "colunas2" }, { n: 3, rotulo: "Três", icone: "colunas3" },
]
const ALCANCES: { valor: AlcanceColunas; rotulo: string }[] = [
  { valor: "secao", rotulo: "Esta seção" }, { valor: "selecao", rotulo: "Texto selecionado" },
  { valor: "daqui", rotulo: "Deste ponto em diante" }, { valor: "documento", rotulo: "Documento inteiro" },
]
const NAO_MARCA = "As colunas começam num parágrafo ou título fora de listas, tabelas e caixas."

/**
 * Colunas, como no Word. As rápidas valem para a seleção (com uma seção antes e outra depois) ou, sem seleção, para a
 * seção do cursor; embaixo, o "Mais colunas": quantas, o espaço, a linha entre elas e a que parte do texto vale.
 */
export function MenuColunas({ formato, executar, forma = "grande" }: Props) {
  const estado = formato?.colunas
  const icone: NomeIcone = !estado ? "colunas2" : estado.colunas.n === 1 ? "colunas1" : estado.colunas.n === 2 ? "colunas2" : "colunas3"
  return <Suspenso rotulo="Colunas" icone={icone} forma={forma} papel="dialog" desativado={!estado} dica="Dividir o texto em colunas">
    {() => estado && <PainelColunas estado={estado} executar={executar} />}
  </Suspenso>
}

function PainelColunas({ estado, executar }: { estado: NonNullable<EstadoFormatacao["colunas"]>; executar: Props["executar"] }) {
  const [n, setN] = useState(String(estado.colunas.n))
  const [vao, setVao] = useState(String(estado.colunas.vao ?? 6))
  const [fio, setFio] = useState(estado.colunas.fio !== false)
  const [alcance, setAlcance] = useState<AlcanceColunas>(estado.temSelecao ? "selecao" : "secao")
  const [mensagem, setMensagem] = useState("")
  function aplicar(c: Colunas, onde: AlcanceColunas) {
    let feito = false
    executar((s, d) => (feito = aplicarColunas(c, onde)(s, d)))
    setMensagem(!feito ? NAO_MARCA : mesmasColunas(estado.colunas, c) && onde !== "documento" ? "As colunas já eram essas." :
      "Colunas aplicadas: " + c.n + (c.n === 1 ? " coluna" : " colunas") + ", " + ALCANCES.find(a => a.valor === onde)!.rotulo.toLocaleLowerCase("pt-BR") + ".")
  }
  function enviar(e: FormEvent) {
    e.preventDefault()
    aplicar({ n: Number(n), vao: Number(vao), fio }, alcance)
  }
  const ondeRapida: AlcanceColunas = estado.temSelecao ? "selecao" : "secao"
  return <div className="tome-painel-colunas">
    <div className="tome-ladrilhos" role="group" aria-label={estado.temSelecao ? "Colunas do texto selecionado" : "Colunas desta seção"}>
      {RAPIDAS.map(r => <button key={r.n} type="button" className="tome-ladrilho" aria-pressed={estado.colunas.n === r.n}
        disabled={estado.temSelecao && !estado.podeMarcar}
        onClick={() => { setN(String(r.n)); aplicar({ ...estado.colunas, n: r.n }, ondeRapida) }}>
        <Icone nome={r.icone} /><span>{r.rotulo}</span></button>)}
    </div>
    <form className="tome-formulario" onSubmit={enviar} aria-label="Mais colunas">
      <div className="tome-formulario-titulo">Mais colunas</div>
      <label>Número de colunas<input type="number" min={1} max={MAX_COLUNAS} required value={n} onChange={e => setN(e.currentTarget.value)} /></label>
      <label>Espaço entre elas (mm)<input type="number" min={0} max={50} step={0.5} required value={vao} onChange={e => setVao(e.currentTarget.value)} /></label>
      <label className="tome-caixa-marcar"><input type="checkbox" checked={fio} onChange={e => setFio(e.currentTarget.checked)} />Linha entre as colunas</label>
      <label>Aplicar a<select value={alcance} onChange={e => setAlcance(e.currentTarget.value as AlcanceColunas)}>
        {ALCANCES.filter(a => a.valor !== "selecao" || estado.temSelecao).map(a => <option key={a.valor} value={a.valor}>{a.rotulo}</option>)}
      </select></label>
      <button type="submit" className="tome-principal">Aplicar</button>
    </form>
    <p role="status" aria-atomic="true" className="tome-nota-painel">{mensagem}</p>
  </div>
}

const QUEBRAS: { tipo: TipoQuebra; rotulo: string; icone: NomeIcone; detalhe: string }[] = [
  { tipo: "pagina", rotulo: "Quebra de página", icone: "quebraPagina", detalhe: "O texto continua na página seguinte" },
  { tipo: "coluna", rotulo: "Quebra de coluna", icone: "quebraColuna", detalhe: "O texto continua na coluna seguinte" },
  { tipo: "direita", rotulo: "Página da direita", icone: "quebraDireita", detalhe: "Continua na próxima página ímpar" },
]

const SECOES: { tipo: QuebraSecao; rotulo: string; icone: NomeIcone; detalhe: string }[] = [
  { tipo: "pagina", rotulo: "Seção na próxima página", icone: "quebraPagina", detalhe: "Pode ter outro papel e margens" },
  { tipo: "direita", rotulo: "Seção na página ímpar", icone: "quebraDireita", detalhe: "Começa na próxima página da direita" },
]

export function MenuQuebras({ formato, executar, inserirQuebraLinha, forma = "grande" }: Props & { inserirQuebraLinha?: () => void }) {
  const quebra = formato?.quebra
  return <Suspenso rotulo="Quebras" icone="quebraPagina" forma={forma} desativado={!formato} dica="Quebras de página, de coluna e de linha">
    {fechar => <>
      {QUEBRAS.map(q => <ItemMenu key={q.tipo} rotulo={q.rotulo} icone={q.icone} detalhe={q.detalhe} desativado={quebra === undefined}
        marcado={quebra === q.tipo ? true : undefined} onClick={() => { executar(inserirQuebraDe(q.tipo), true); fechar() }} />)}
      {inserirQuebraLinha && <ItemMenu rotulo="Quebra de linha" icone="quebraLinha" detalhe="Shift+Enter"
        onClick={() => { inserirQuebraLinha(); fechar() }} />}
      <ItemMenu rotulo="Tirar a quebra" icone="semQuebra" desativado={!quebra} onClick={() => { executar(inserirQuebraDe(null), true); fechar() }} />
      <SeparadorMenu />
      {SECOES.map(q => <ItemMenu key={q.tipo} rotulo={q.rotulo} icone={q.icone} detalhe={q.detalhe} desativado={!formato?.secao.podeQuebrar}
        marcado={formato?.secao.comeca === q.tipo ? true : undefined} onClick={() => { executar(quebraDeSecao(q.tipo), true); fechar() }} />)}
      <ItemMenu rotulo="Tirar a quebra de seção" icone="semQuebra" desativado={!formato?.secao.comeca}
        onClick={() => { executar(quebraDeSecao(null), true); fechar() }} />
    </>}
  </Suspenso>
}

const FORMATOS: { valor: FormatoNumero; rotulo: string }[] = [
  { valor: "arabico", rotulo: "1, 2, 3" }, { valor: "romano", rotulo: "i, ii, iii" }, { valor: "romano-maiusculo", rotulo: "I, II, III" },
]
const LADOS = [["esquerda", "À esquerda"], ["centro", "No centro"], ["direita", "À direita"]] as const
const MARGENS_MANUAL: MargensTema = { cima: 18, baixo: 18, interna: 18, externa: 18 }
type Lado = typeof LADOS[number][0]
type FaixasTexto = Record<Lado, string>
const faixasTexto = (f?: FaixasTema): FaixasTexto => ({ esquerda: f?.esquerda ?? "", centro: f?.centro ?? "", direita: f?.direita ?? "" })
const numeroOu = (texto: string) => texto.trim() === "" ? NaN : Number(texto.replace(",", "."))

/**
 * Configurar página, como no Word: o papel e a orientação, as margens, o cabeçalho e o rodapé (com `{pagina}`,
 * `{paginas}`, `{capitulo}` e `{livro}`) e a numeração. Vale para o documento inteiro e vai ao auxiliar com o tema.
 */
export function MenuPagina({ formato, executar, forma = "grande" }: Props) {
  return <Suspenso rotulo="Página" icone="pagina" forma={forma} papel="dialog" desativado={!formato} dica="Papel, margens, cabeçalho, rodapé e números das páginas">
    {fechar => formato && <PainelPagina pagina={formato.secao.pagina} documento={formato.pagina} secao={formato.secao} executar={executar} fechar={fechar} />}
  </Suspenso>
}

type Alvo = "secao" | "documento"

export function PainelPagina({ pagina, documento, secao, executar, fechar }: {
  pagina: PaginaTema | undefined; documento?: PaginaTema; secao?: EstadoSecao; executar: Props["executar"]; fechar?: () => void
}) {
  // Numa seção de página nova, a página pode valer só para ela (a quebra de seção guarda) ou para o documento; os
  // campos mostram a página de quem vai receber.
  const [alvo, setAlvo] = useState<Alvo>(secao?.emSecao ? "secao" : "documento")
  return <div className="tome-painel-pagina">
    {secao?.emSecao && <label className="tome-alvo-pagina">Vale para<select value={alvo} onChange={e => setAlvo(e.currentTarget.value as Alvo)}>
      <option value="secao">Esta seção (desde a quebra de seção)</option>
      <option value="documento">O documento (as seções sem página própria)</option>
    </select></label>}
    <FormularioPagina key={alvo} alvo={alvo} pagina={alvo === "secao" ? pagina : documento ?? pagina}
      podeVoltar={alvo === "secao" ? !!secao?.propria : !!(documento ?? pagina)} executar={executar} fechar={fechar} />
  </div>
}

function FormularioPagina({ alvo, pagina, podeVoltar, executar, fechar }: {
  alvo: Alvo; pagina: PaginaTema | undefined; podeVoltar: boolean; executar: Props["executar"]; fechar?: () => void
}) {
  const folha = folhaDaPagina(pagina)
  const [tamanho, setTamanho] = useState<TamanhoPapel>(pagina?.tamanho ?? "A4")
  const [largura, setLargura] = useState(String(pagina?.tamanho === "personalizado" ? folha.largura : 210))
  const [altura, setAltura] = useState(String(pagina?.tamanho === "personalizado" ? folha.altura : 297))
  const [paisagem, setPaisagem] = useState(pagina?.paisagem ?? false)
  const m = pagina?.margens ?? MARGENS_MANUAL
  const [margens, setMargens] = useState({ cima: String(m.cima), baixo: String(m.baixo), interna: String(m.interna), externa: String(m.externa) })
  const [espelhada, setEspelhada] = useState(pagina?.espelhada ?? false)
  const [cabecalho, setCabecalho] = useState(faixasTexto(pagina?.cabecalho))
  const [rodape, setRodape] = useState(faixasTexto(pagina?.rodape))
  const [numeracao, setNumeracao] = useState<FormatoNumero>(pagina?.numeracao ?? "arabico")
  // Numa seção, sem número a numeração continua a de antes; com número, recomeça nele (também em 1).
  const [inicio, setInicio] = useState(String(pagina?.inicio ?? (alvo === "secao" ? "" : 1)))
  const [semCabecalho, setSemCabecalho] = useState(pagina?.primeiraSemCabecalho ?? true)
  const [mensagem, setMensagem] = useState("")

  function montar(): PaginaTema | string {
    const p: PaginaTema = { tamanho }
    if (tamanho === "personalizado") {
      const l = numeroOu(largura), a = numeroOu(altura)
      if (!(l >= LIMITES_PAPEL.min && l <= LIMITES_PAPEL.max && a >= LIMITES_PAPEL.min && a <= LIMITES_PAPEL.max))
        return `A largura e a altura vão de ${LIMITES_PAPEL.min} a ${LIMITES_PAPEL.max} mm.`
      Object.assign(p, { largura: l, altura: a })
    }
    if (paisagem) p.paisagem = true
    const mm = { cima: numeroOu(margens.cima), baixo: numeroOu(margens.baixo), interna: numeroOu(margens.interna), externa: numeroOu(margens.externa) }
    if (Object.values(mm).some(v => !(v >= 0 && v <= MAX_MARGEM))) return `As margens vão de 0 a ${MAX_MARGEM} mm.`
    const f = folhaDaPagina(p)
    if (mm.interna + mm.externa > f.largura - 30 || mm.cima + mm.baixo > f.altura - 30) return "As margens não deixam espaço para o texto: sobram menos de 30 mm."
    p.margens = mm
    if (espelhada) p.espelhada = true
    const faixas = (t: FaixasTexto): FaixasTema | undefined => {
      const r: FaixasTema = {}
      for (const [lado] of LADOS) if (t[lado].trim()) r[lado] = t[lado].trim()
      return Object.keys(r).length ? r : undefined
    }
    const c = faixas(cabecalho), r = faixas(rodape)
    if (c) p.cabecalho = c
    if (r) p.rodape = r
    if (numeracao !== "arabico") p.numeracao = numeracao
    if (alvo === "documento" || inicio.trim()) {
      const n = numeroOu(inicio)
      if (!(Number.isInteger(n) && n >= 1 && n <= 9999)) return "A primeira página tem um número de 1 a 9999."
      if (alvo === "secao" || n !== 1) p.inicio = n
    }
    if (alvo === "documento" && !semCabecalho) p.primeiraSemCabecalho = false
    return p
  }
  function enviar(e: FormEvent) {
    e.preventDefault()
    const p = montar()
    if (typeof p === "string") { setMensagem(p); return }
    executar(alvo === "secao" ? definirPaginaDaSecao(p) : definirPagina(p), true)
    fechar?.()
  }

  const campoFaixa = (nome: string, valores: FaixasTexto, mudar: (v: FaixasTexto) => void) =>
    <fieldset className="tome-faixas-pagina"><legend>{nome}</legend>
      {LADOS.map(([lado, rotulo]) => <label key={lado}>{rotulo}<input type="text" maxLength={MAX_FAIXA} value={valores[lado]}
        onChange={e => mudar({ ...valores, [lado]: e.currentTarget.value })} /></label>)}
    </fieldset>
  return <form className="tome-formulario" onSubmit={enviar} aria-label={alvo === "secao" ? "Configurar a página desta seção" : "Configurar página"}>
    <fieldset><legend>Papel</legend>
      <label>Tamanho<select value={tamanho} onChange={e => setTamanho(e.currentTarget.value as TamanhoPapel)}>
        {Object.entries(TAMANHOS_PAPEL).map(([valor, t]) => <option key={valor} value={valor}>{t.nome}</option>)}
        <option value="personalizado">Personalizado</option>
      </select></label>
      {tamanho === "personalizado" && <div className="tome-formulario-duplo">
        <label>Largura (mm)<input type="number" min={LIMITES_PAPEL.min} max={LIMITES_PAPEL.max} step={0.1} required value={largura} onChange={e => setLargura(e.currentTarget.value)} /></label>
        <label>Altura (mm)<input type="number" min={LIMITES_PAPEL.min} max={LIMITES_PAPEL.max} step={0.1} required value={altura} onChange={e => setAltura(e.currentTarget.value)} /></label>
      </div>}
      <div className="tome-escolha" role="radiogroup" aria-label="Orientação">
        <label className="tome-caixa-marcar"><input type="radio" name="orientacao" checked={!paisagem} onChange={() => setPaisagem(false)} />Retrato</label>
        <label className="tome-caixa-marcar"><input type="radio" name="orientacao" checked={paisagem} onChange={() => setPaisagem(true)} />Paisagem</label>
      </div>
    </fieldset>
    <fieldset><legend>Margens (mm)</legend>
      <div className="tome-formulario-duplo">
        <label>Em cima<input type="number" min={0} max={MAX_MARGEM} step={0.5} required value={margens.cima} onChange={e => setMargens({ ...margens, cima: e.currentTarget.value })} /></label>
        <label>Embaixo<input type="number" min={0} max={MAX_MARGEM} step={0.5} required value={margens.baixo} onChange={e => setMargens({ ...margens, baixo: e.currentTarget.value })} /></label>
        <label>{espelhada ? "Interna (lombada)" : "À esquerda"}<input type="number" min={0} max={MAX_MARGEM} step={0.5} required value={margens.interna} onChange={e => setMargens({ ...margens, interna: e.currentTarget.value })} /></label>
        <label>{espelhada ? "Externa" : "À direita"}<input type="number" min={0} max={MAX_MARGEM} step={0.5} required value={margens.externa} onChange={e => setMargens({ ...margens, externa: e.currentTarget.value })} /></label>
      </div>
      <label className="tome-caixa-marcar"><input type="checkbox" checked={espelhada} onChange={e => setEspelhada(e.currentTarget.checked)} />Páginas espelhadas (livro impresso)</label>
    </fieldset>
    {campoFaixa("Cabeçalho", cabecalho, setCabecalho)}
    {campoFaixa("Rodapé", rodape, setRodape)}
    <p className="tome-nota-painel">Campos: {"{pagina}"}, {"{paginas}"} (total), {"{capitulo}"} e {"{livro}"}.{espelhada ? " Nas páginas pares, esquerda e direita trocam de lado." : ""}</p>
    <div className="tome-acoes-linha">
      <button type="button" onClick={() => setRodape({ ...rodape, centro: "{pagina}" })}>Número no rodapé</button>
      <button type="button" onClick={() => setCabecalho({ ...cabecalho, [espelhada ? "direita" : "esquerda"]: "{capitulo}" })}>Capítulo no cabeçalho</button>
    </div>
    <fieldset><legend>Números das páginas</legend>
      <div className="tome-formulario-duplo">
        <label>Formato<select value={numeracao} onChange={e => setNumeracao(e.currentTarget.value as FormatoNumero)}>
          {FORMATOS.map(f => <option key={f.valor} value={f.valor}>{f.rotulo}</option>)}
        </select></label>
        <label>Começar em<input type="number" min={1} max={9999} step={1} required={alvo === "documento"}
          placeholder={alvo === "secao" ? "Continua" : undefined} value={inicio} onChange={e => setInicio(e.currentTarget.value)} /></label>
      </div>
      {alvo === "documento" && <label className="tome-caixa-marcar"><input type="checkbox" checked={semCabecalho} onChange={e => setSemCabecalho(e.currentTarget.checked)} />Primeira página sem cabeçalho</label>}
    </fieldset>
    <p role="status" aria-atomic="true" className="tome-nota-painel">{mensagem}</p>
    <div className="tome-acoes-linha">
      <button type="submit" className="tome-principal">Aplicar</button>
      <button type="button" disabled={!podeVoltar} onClick={() => { executar(alvo === "secao" ? definirPaginaDaSecao(undefined) : definirPagina(undefined), true); fechar?.() }}>
        {alvo === "secao" ? "Usar a do documento" : "Voltar ao padrão"}</button>
    </div>
  </form>
}
