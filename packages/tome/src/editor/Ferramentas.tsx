import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import type { Command } from "prosemirror-state"
import { catalogoEstilos, type EstilosDocumento, type PaginaTema } from "../nucleo/estilos"
import { EditarEstilos, EditarTema, GaleriaEstilos, ListaDeEstilos } from "./EstilosETema"
import { aplicarEstiloCaractere, aplicarEstiloParagrafo } from "./estilos"
import { FerramentasLista } from "./FerramentasLista"
import { FerramentasTabela, InserirTabela } from "./FerramentasTabela"
import { FerramentasImagem, FerramentasQuadro, InserirObjetos, nomeDaGuia, SecaoObjeto, type AcoesDeObjeto } from "./FerramentasObjeto"
import { FerramentasReferencias } from "./FerramentasReferencias"
import { InserirFicha, SecaoFicha } from "./FerramentasFicha"
import { MenuColunas, MenuPagina, MenuQuebras, PainelPagina } from "./FerramentasPagina"
import { Icone, type NomeIcone } from "./icones"
import { BotaoGrande, dividir, LinhaFerramentas, segurar, type GrupoFaixa } from "./Menus"
import { inserirQuebraDe } from "./quebras"
import { aplicarColunas } from "./colunas"
import { MAX_COLUNAS } from "../nucleo/estilos"
import type { Destino } from "./referencias"
import { alternarMarca, formatarParagrafo, limparFormatacao, MARCAS, type AtributoParagrafo, type EstadoFormatacao } from "./formatacao"

// "Tabela" só aparece com o cursor numa tabela, e "Imagem", "Forma" ou "Caixa de texto" com o objeto selecionado,
// como as guias contextuais do Word. A Revisão saiu: só repetia o Localizar e o Substituir, que estão no Início e na
// busca (Ctrl+F, Ctrl+H).
const ABAS = ["Início", "Inserir", "Layout", "Referências"] as const
const ALINHAMENTOS = [
  { valor: "esquerda", rotulo: "Alinhar à esquerda" }, { valor: "centro", rotulo: "Centralizar" },
  { valor: "direita", rotulo: "Alinhar à direita" }, { valor: "justificado", rotulo: "Justificar" },
] as const
/** O que cada marca mostra no botão compacto; o nome inteiro fica no `aria-label` e na dica. */
const SINAL: Record<string, string> = { negrito: "B", italico: "I", sublinhado: "U", tachado: "S", destaque: "ab" }
const dica = (rotulo: string, atalho: string) => rotulo + " (" + atalho.replace("Mod", "Ctrl").replace("-Shift", "+Shift").replace(/-([a-z])$/, (_, letra: string) => "+" + letra.toUpperCase()) + ")"

type FaixaProps = {
  formato: EstadoFormatacao | null
  estilos: EstilosDocumento
  executar: (comando: Command, focar?: boolean) => void
  inserirQuebra: () => void
  abrirBusca: (substituir?: boolean) => void
  inspetor: { id: string; aberto: boolean; alternar: () => void }
  /** O painel de capítulos, quando o anfitrião dá um: o botão dele abre a linha de ferramentas. */
  capitulos?: { id: string; aberto: boolean; alternar: () => void }
  destinos: () => Destino[]
  /** À direita das abas: no Codex, desfazer, refazer e o que o anfitrião põe (Exportar). */
  extrasAbas?: ReactNode
  /** Abre o "Procurar comando" (Ctrl+/). */
  procurar?: () => void
  /** Um aviso curto na tela (um comando que não pôde ser feito). */
  avisar: (texto: string) => void
  /** Abre o inspetor numa seção (os estilos e o tema moram lá, ao lado das páginas). */
  abrirSecao: (secao: SecaoInspetor) => void
  acoes: AcoesDeObjeto
}
export type SecaoInspetor = "estilos" | "tema" | "pagina"

/**
 * A faixa: as abas (36 px, texto com sublinhado na ativa) e, embaixo, a linha de ferramentas da aba (44 px), que nunca
 * quebra. Os grupos de cada aba têm prioridade: o que não cabe vai inteiro para "Mais".
 */
export function Faixa({ formato, estilos, executar, inserirQuebra, abrirBusca, inspetor, capitulos, destinos, extrasAbas, procurar, avisar, abrirSecao, acoes }: FaixaProps) {
  const id = useId()
  const abas = useRef<(HTMLButtonElement | null)[]>([])
  const [escolhida, setAtiva] = useState<string>(ABAS[0])
  const guiaObjeto = nomeDaGuia(formato)
  const nomes: string[] = [...ABAS, ...formato?.tabela ? ["Tabela"] : [], ...guiaObjeto ? [guiaObjeto] : []]
  const visiveis = nomes.length
  // Saindo da tabela (ou do objeto) com a guia dela aberta, volta para a primeira.
  const ativa = Math.max(0, nomes.indexOf(escolhida))
  // Clicar numa imagem (ou selecionar a caixa inteira) abre a guia dela; escrever dentro da caixa não muda a guia.
  const objeto = formato?.objeto
  const selecionado = objeto && (objeto.tipo === "imagem" || !objeto.dentro) ? objeto.pos : null
  useEffect(() => { if (selecionado !== null && guiaObjeto) setAtiva(guiaObjeto) }, [selecionado, guiaObjeto])
  function navegar(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const destino = e.key === "Home" ? 0 : e.key === "End" ? visiveis - 1 :
      e.key === "ArrowLeft" ? (i + visiveis - 1) % visiveis :
        e.key === "ArrowRight" ? (i + 1) % visiveis : null
    if (destino === null) return
    e.preventDefault()
    setAtiva(nomes[destino])
    abas.current[destino]?.focus()
  }
  const nome = nomes[ativa]
  const grupos: GrupoFaixa[] = nome === "Início" ? [
    { id: "estilo", nome: "Estilo", prioridade: 1, conteudo: <GaleriaEstilos config={estilos} formato={formato} executar={executar} gerenciar={() => abrirSecao("estilos")} /> },
    { id: "texto", nome: "Texto", prioridade: 1, conteudo: <>
      {MARCAS.map(({ nome, rotulo, atalho }, i) => <button type="button" className="tome-icone-so" data-tome-formato={nome} key={nome}
        aria-label={rotulo} title={dica(rotulo, atalho)} aria-pressed={formato?.marcas[i] ?? false} disabled={!formato?.permiteMarcas}
        onMouseDown={segurar} onClick={() => executar(alternarMarca(nome))}>{nome === "codigo" ? <Icone nome="codigo" /> : nome === "destaque" ? <Icone nome="realce" /> : SINAL[nome]}</button>)}
      <button type="button" className="tome-icone-so" aria-label="Limpar formatação" title="Limpar formatação da seleção" disabled={!formato?.permiteMarcas}
        onMouseDown={segurar} onClick={() => executar(limparFormatacao)}><Icone nome="limpar" /></button>
    </> },
    { id: "alinhamento", nome: "Alinhamento", prioridade: 2, conteudo: ALINHAMENTOS.map(({ valor, rotulo }) => <button key={valor} type="button" className="tome-icone-so"
      aria-label={rotulo} title={rotulo} aria-pressed={formato?.paragrafo.alinhamento === valor} disabled={formato?.paragrafo.alinhamento === undefined}
      onMouseDown={segurar} onClick={() => executar(formatarParagrafo("alinhamento", valor))}><Icone nome={valor as NomeIcone} /></button>) },
    { id: "listas", nome: "Listas e recuo", prioridade: 3, conteudo: <FerramentasLista formato={formato} executar={executar} compacto /> },
    { id: "editar", nome: "Editar", prioridade: 4, conteudo: <button type="button" className="tome-icone-so" aria-label="Localizar e substituir" title="Localizar e substituir (Ctrl+F)"
      onClick={() => abrirBusca()}><Icone nome="localizar" /></button> },
  ] : nome === "Inserir" ? [
    { id: "objetos", nome: "Imagens e formas", prioridade: 1, conteudo: <InserirObjetos formato={formato} executar={executar} acoes={acoes} /> },
    { id: "tabela", nome: "Tabela e ficha", prioridade: 2, conteudo: <>
      <InserirTabela formato={formato} executar={executar} />
      <InserirFicha formato={formato} executar={executar} avisar={avisar} />
    </> },
    { id: "quebras", nome: "Quebras", prioridade: 3, conteudo: <>
      <BotaoGrande rotulo="Quebra de página" icone="quebraPagina" dica="O texto depois do cursor começa na página seguinte"
        desativado={formato?.quebra === undefined} onClick={() => executar(inserirQuebraDe("pagina"), true)} />
      <MenuQuebras formato={formato} executar={executar} inserirQuebraLinha={inserirQuebra} />
    </> },
  ] : nome === "Layout" ? [
    { id: "pagina", nome: "Página", prioridade: 1, conteudo: <MenuPagina formato={formato} executar={executar} /> },
    { id: "colunas", nome: "Colunas e quebras", prioridade: 2, conteudo: <>
      <MenuColunas formato={formato} executar={executar} />
      <MenuQuebras formato={formato} executar={executar} inserirQuebraLinha={inserirQuebra} />
    </> },
    { id: "documento", nome: "Estilos e tema", prioridade: 3, conteudo: <>
      <BotaoGrande rotulo="Estilos" icone="estilos" dica="Os estilos com prévia, no inspetor" onClick={() => abrirSecao("estilos")} />
      <BotaoGrande rotulo="Tema" icone="tema" dica="Fontes e cores do documento, no inspetor" onClick={() => abrirSecao("tema")} />
    </> },
  ] : nome === "Referências" ? dividir("ref", FerramentasReferencias({ formato, executar, destinos }), [["Notas", 1], ["Sumário", 2], ["Referências", 3]])
    : nome === "Tabela" && formato?.tabela ? dividir("tabela", FerramentasTabela({ formato, executar }),
      [["Linhas e colunas", 1], ["Excluir", 3], ["Células", 4], ["Alinhamento", 5], ["Aparência", 2]])
    : objeto ? dividir("objeto", objeto.tipo === "imagem" ? FerramentasImagem({ s: objeto, executar, acoes }) : FerramentasQuadro({ s: objeto, executar, acoes }),
      [["Lugar", 1], ["Girar e recortar", 3], ["Aparência", 2], ["Legenda", 4]])
    : []
  return <div className="tome-faixa">
    <div className="tome-abas-linha">
      <div className="tome-abas" role="tablist" aria-label="Ferramentas do editor">
        {nomes.map((nome, i) => <button key={nome} ref={el => { abas.current[i] = el }} type="button" role="tab"
          id={id + "-aba-" + i} aria-controls={id + "-painel"} aria-selected={ativa === i} tabIndex={ativa === i ? 0 : -1}
          data-contextual={i >= ABAS.length || undefined} onClick={() => setAtiva(nome)} onKeyDown={e => navegar(e, i)}>{nome}</button>)}
      </div>
      <span className="tome-ferramentas-vao" />
      {extrasAbas && <div className="tome-abas-extras">{extrasAbas}</div>}
      {procurar && <button type="button" className="tome-procurar" onClick={procurar} title="Procurar comando (Ctrl+/)">
        <Icone nome="localizar" /><span className="tome-rotulo">Procurar comando</span><kbd>Ctrl /</kbd></button>}
    </div>
    <div role="tabpanel" id={id + "-painel"} aria-labelledby={id + "-aba-" + ativa}>
      <LinhaFerramentas key={nome} rotulo={"Ferramentas: " + nome} grupos={grupos}
        inicio={capitulos && <button type="button" className="tome-icone-so" aria-label="Painel de capítulos" title="Painel de capítulos"
          aria-controls={capitulos.id} aria-pressed={capitulos.aberto} onClick={capitulos.alternar}><Icone nome="painelEsquerdo" /></button>}
        fim={<button type="button" className="tome-icone-so" aria-label="Inspetor" title="Inspetor" aria-controls={inspetor.id}
          aria-pressed={inspetor.aberto} onClick={inspetor.alternar}><Icone nome="inspetor" /></button>} />
    </div>
  </div>
}

/** As medidas do parágrafo no inspetor: a unidade fica dentro do campo (regra 7 do AGENTS.md). */
const MEDIDAS = [
  { attr: "recuo", rotulo: "Recuo 1ª linha", unidade: "mm", min: 0, max: 30, casas: 1 },
  { attr: "entrelinha", rotulo: "Entrelinhas", unidade: "×", min: 1, max: 3, casas: 2 },
  { attr: "espacoAntes", rotulo: "Espaço antes", unidade: "pt", min: 0, max: 48, casas: 1 },
  { attr: "espacoDepois", rotulo: "Espaço depois", unidade: "pt", min: 0, max: 48, casas: 1 },
] as const satisfies readonly { attr: AtributoParagrafo; rotulo: string; unidade: string; min: number; max: number; casas: number }[]

/** O que vale no parágrafo do cursor, como o motor compôs: é o valor que o campo mostra esmaecido, vindo do estilo. */
export type MedidasHerdadas = Partial<Record<(typeof MEDIDAS)[number]["attr"], number>>

const numero = (n: number, casas: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: casas })
function lerNumero(texto: string): number | null | undefined {
  const t = texto.trim().replace(",", ".")
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : undefined
}

/**
 * Um campo de número com a unidade dentro. Sem valor próprio, mostra o herdado esmaecido; com valor próprio, o botão
 * ↺ volta ao do estilo. Enter ou sair do campo aplica; Esc desiste.
 */
export function CampoMedida({ rotulo, unidade, valor, herdado, min, max, casas, desativado, aplicar }: {
  rotulo: string; unidade: string; valor: number | null | "" | undefined; herdado?: number; min: number; max: number; casas: number
  desativado?: boolean; aplicar: (n: number | null) => void
}) {
  const id = useId()
  const proprio = typeof valor === "number"
  const [texto, setTexto] = useState(proprio ? numero(valor, casas) : "")
  useEffect(() => setTexto(typeof valor === "number" ? numero(valor, casas) : ""), [valor, casas])
  const confirmar = () => {
    const n = lerNumero(texto)
    if (n === undefined) { setTexto(proprio ? numero(valor, casas) : ""); return }
    const limitado = n === null ? null : Math.min(max, Math.max(min, n))
    if (limitado === (proprio ? valor : null)) { setTexto(limitado === null ? "" : numero(limitado, casas)); return }
    aplicar(limitado)
  }
  return <>
    <label htmlFor={id} className="tome-rotulo-campo">{rotulo}</label>
    <div className="tome-campo" data-herdado={!proprio || undefined} data-desativado={desativado || undefined}>
      <input id={id} type="text" inputMode="decimal" value={texto} disabled={desativado}
        placeholder={valor === "" ? "Vários" : herdado === undefined ? "" : numero(herdado, casas)}
        aria-description={!proprio && herdado !== undefined ? "Vem do estilo" : undefined}
        onChange={e => setTexto(e.currentTarget.value)} onBlur={confirmar}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); confirmar() }
          else if (e.key === "Escape") { setTexto(proprio ? numero(valor, casas) : ""); e.currentTarget.blur() }
        }} />
      <span className="tome-unidade" aria-hidden="true">{unidade}</span>
      {proprio && !desativado && <button type="button" className="tome-voltar-padrao" aria-label={"Voltar " + rotulo.toLowerCase() + " ao do estilo"}
        title="Voltar ao do estilo" onMouseDown={segurar} onClick={() => aplicar(null)}><Icone nome="voltarPadrao" /></button>}
    </div>
  </>
}

/** Uma seção do inspetor: o título (40 px) com a seta e um resumo à direita; recolhe e abre. */
export function SecaoDoInspetor({ titulo, resumo, aberta, children, refSecao }: {
  titulo: string; resumo?: string; aberta?: boolean; children: ReactNode; refSecao?: (el: HTMLDetailsElement | null) => void
}) {
  return <details className="tome-secao" open={aberta} ref={refSecao}>
    <summary><Icone nome="seta" /><span className="tome-secao-titulo">{titulo}</span>{resumo && <span className="tome-secao-resumo">{resumo}</span>}</summary>
    <div className="tome-secao-corpo">{children}</div>
  </details>
}

const NOMES_COLUNAS = ["Uma coluna", "2 colunas", "3 colunas", "4 colunas", "5 colunas", "6 colunas"]
function resumoDaPagina(p: PaginaTema | undefined): string {
  const tamanho = p?.tamanho === "personalizado" ? "Personalizado" : p?.tamanho ?? "A4"
  return tamanho.replace("6x9", "6 × 9") + " · " + (p?.paisagem ? "paisagem" : "retrato")
}

export function Inspetor({ id, formato, executar, estilos, pedida, acoes, herdado }: {
  id: string; formato: EstadoFormatacao | null; executar: (comando: Command, focar?: boolean) => void
  estilos: EstilosDocumento
  acoes: AcoesDeObjeto
  /** A seção que a faixa pediu (abre, rola até ela e põe o foco no título). `vez` muda a cada pedido. */
  pedida: { secao: SecaoInspetor; vez: number } | null
  herdado?: MedidasHerdadas | null
}) {
  const secoes = useRef<Partial<Record<SecaoInspetor, HTMLDetailsElement | null>>>({})
  useEffect(() => {
    const el = pedida && secoes.current[pedida.secao]
    if (!el) return
    el.open = true
    el.scrollIntoView({ block: "nearest" })
    el.querySelector("summary")?.focus()
  }, [pedida])
  const p = formato?.paragrafo
  const capitular = p?.capitular
  const alinhamento = p?.alinhamento
  const paragrafos = catalogoEstilos(estilos, "paragrafo"), caracteres = catalogoEstilos(estilos, "caractere")
  const estiloP = paragrafos.find(e => e.id === formato?.estiloParagrafo)
  const estiloC = caracteres.find(e => e.id === formato?.estiloCaractere)
  return <div className="tome-painel-rolagem tome-inspetor">
      <SecaoObjeto formato={formato} executar={executar} acoes={acoes} />
      <SecaoFicha formato={formato} executar={executar} />
      <SecaoDoInspetor titulo="Parágrafo" aberta>
        <div className="tome-grade-campos">
          <label className="tome-rotulo-campo" htmlFor={id + "-estilo"}>Estilo</label>
          <select id={id + "-estilo"} className="tome-escolha-campo" value={estiloP?.id ?? (formato?.estiloParagrafo === "" ? "" : "normal")}
            disabled={!formato || alinhamento === undefined} onChange={e => executar(aplicarEstiloParagrafo(e.currentTarget.value))}>
            {formato?.estiloParagrafo === "" && <option value="" disabled>Vários</option>}
            {paragrafos.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
          </select>
          <span className="tome-rotulo-campo" id={id + "-alinhar"}>Alinhamento</span>
          <div className="tome-segmentos" role="radiogroup" aria-labelledby={id + "-alinhar"}>
            {ALINHAMENTOS.map(({ valor, rotulo }) => <button key={valor} type="button" role="radio" aria-label={rotulo} title={rotulo}
              aria-checked={alinhamento === valor} disabled={alinhamento === undefined} onMouseDown={segurar}
              onClick={() => executar(formatarParagrafo("alinhamento", alinhamento === valor ? null : valor))}><Icone nome={valor as NomeIcone} /></button>)}
          </div>
          {MEDIDAS.map(m => <CampoMedida key={m.attr} rotulo={m.rotulo} unidade={m.unidade} min={m.min} max={m.max} casas={m.casas}
            valor={p?.[m.attr] as number | null | "" | undefined} herdado={herdado?.[m.attr]} desativado={p?.[m.attr] === undefined}
            aplicar={n => executar(formatarParagrafo(m.attr, n))} />)}
          <span className="tome-rotulo-campo" id={id + "-capitular"}>Capitular</span>
          <label className="tome-chave">
            <input type="checkbox" role="switch" aria-labelledby={id + "-capitular"} checked={capitular === true} disabled={capitular === undefined}
              ref={el => { if (el) el.indeterminate = capitular === "" }} onChange={() => executar(formatarParagrafo("capitular", capitular !== true))} />
            <span>{capitular === true ? "Sim" : capitular === "" ? "Vários" : "Não"}</span>
          </label>
        </div>
        {p?.[MEDIDAS[0].attr] === null && herdado && <p className="tome-nota-painel">Valores em cinza vêm do estilo {estiloP?.nome ?? "Normal"}. <Icone nome="voltarPadrao" /> volta ao do estilo.</p>}
      </SecaoDoInspetor>
      <SecaoDoInspetor titulo="Trecho" resumo={estiloC?.nome ?? "sem estilo"}>
        <div className="tome-grade-campos">
          <label className="tome-rotulo-campo" htmlFor={id + "-trecho"}>Estilo</label>
          <select id={id + "-trecho"} className="tome-escolha-campo" value={estiloC?.id ?? ""} disabled={!formato?.permiteMarcas}
            onChange={e => executar(aplicarEstiloCaractere(e.currentTarget.value || null))}>
            <option value="">Sem estilo</option>
            {caracteres.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
          </select>
        </div>
      </SecaoDoInspetor>
      {formato && <SecaoDoInspetor titulo="Seção e colunas" resumo={NOMES_COLUNAS[formato.colunas.colunas.n - 1]?.toLowerCase()}>
        <div className="tome-grade-campos">
          <label className="tome-rotulo-campo" htmlFor={id + "-colunas"}>{formato.colunas.temSelecao ? "Na seleção" : "Nesta seção"}</label>
          <select id={id + "-colunas"} className="tome-escolha-campo" value={formato.colunas.colunas.n} disabled={formato.colunas.temSelecao && !formato.colunas.podeMarcar}
            onChange={e => executar(aplicarColunas({ ...formato.colunas.colunas, n: Number(e.currentTarget.value) }, formato.colunas.temSelecao ? "selecao" : "secao"))}>
            {Array.from({ length: MAX_COLUNAS }, (_, i) => i + 1).map(n => <option key={n} value={n}>{NOMES_COLUNAS[n - 1]}</option>)}
          </select>
        </div>
      </SecaoDoInspetor>}
      <SecaoDoInspetor titulo="Página" resumo={resumoDaPagina(formato?.secao.pagina ?? formato?.pagina)} refSecao={el => { secoes.current.pagina = el }}>
        {/* Os campos ficam no próprio inspetor (um botão que abre outra janela ficava solto no meio da seção). A chave
            refaz o formulário quando a página muda fora dele (desfazer, outra seção). */}
        {formato && <PainelPagina key={JSON.stringify([formato.secao.emSecao, formato.secao.pagina ?? null, formato.pagina ?? null])}
          pagina={formato.secao.pagina} documento={formato.pagina} secao={formato.secao} executar={executar} />}
      </SecaoDoInspetor>
      <SecaoDoInspetor titulo="Estilos do documento" resumo={String(paragrafos.length + caracteres.length)} refSecao={el => { secoes.current.estilos = el }}>
        <ListaDeEstilos config={estilos} formato={formato} executar={executar} />
        <details className="tome-subsecao">
          <summary>Criar e editar estilos</summary>
          <EditarEstilos config={estilos} executar={executar} />
        </details>
      </SecaoDoInspetor>
      <SecaoDoInspetor titulo="Tema" refSecao={el => { secoes.current.tema = el }}>
        <EditarTema config={estilos} executar={executar} />
      </SecaoDoInspetor>
  </div>
}
