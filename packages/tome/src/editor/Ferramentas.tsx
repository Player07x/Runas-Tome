import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import type { Command } from "prosemirror-state"
import type { EstilosDocumento } from "../nucleo/estilos"
import { AplicarEstilos, EditarEstilos, EditarTema, ListaDeEstilos } from "./EstilosETema"
import { FerramentasLista } from "./FerramentasLista"
import { FerramentasTabela, InserirTabela } from "./FerramentasTabela"
import { FerramentasObjeto, InserirObjetos, nomeDaGuia, SecaoObjeto, type AcoesDeObjeto } from "./FerramentasObjeto"
import { FerramentasReferencias } from "./FerramentasReferencias"
import { InserirFicha, SecaoFicha } from "./FerramentasFicha"
import { MenuColunas, MenuPagina, MenuQuebras } from "./FerramentasPagina"
import { Icone, type NomeIcone } from "./icones"
import { BotaoGrande, Suspenso } from "./Menus"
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
const segurar = (e: { button: number; preventDefault(): void }) => { if (e.button === 0) e.preventDefault() }
const dica = (rotulo: string, atalho: string) => rotulo + " (" + atalho.replace("Mod", "Ctrl").replace("-Shift", "+Shift").replace(/-([a-z])$/, (_, letra: string) => "+" + letra.toUpperCase()) + ")"

type FaixaProps = {
  formato: EstadoFormatacao | null
  estilos: EstilosDocumento
  executar: (comando: Command, focar?: boolean) => void
  inserirQuebra: () => void
  abrirBusca: (substituir?: boolean) => void
  inspetor: { id: string; aberto: boolean; alternar: () => void }
  destinos: () => Destino[]
  salvar?: ReactNode
  /** Um aviso curto na tela (um comando que não pôde ser feito). */
  avisar: (texto: string) => void
  /** Abre o inspetor numa seção (os estilos e o tema moram lá, ao lado das páginas). */
  abrirSecao: (secao: SecaoInspetor) => void
  acoes: AcoesDeObjeto
}
export type SecaoInspetor = "estilos" | "tema"

export function Faixa({ formato, estilos, executar, inserirQuebra, abrirBusca, inspetor, destinos, salvar, avisar, abrirSecao, acoes }: FaixaProps) {
  const id = useId()
  const abas = useRef<(HTMLButtonElement | null)[]>([])
  const [escolhida, setAtiva] = useState<string>(ABAS[0])
  const [expandida, setExpandida] = useState(false)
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
  const paineis = [
    <div key="texto" className="tome-linha-faixa">
      <AplicarEstilos config={estilos} formato={formato} executar={executar} compacto />
      <span className="tome-separador" aria-hidden="true" />
      <div className="tome-icones" role="group" aria-label="Formatação de texto">
        {MARCAS.map(({ nome, rotulo, atalho }, i) => <button type="button" data-tome-formato={nome} key={nome}
          aria-label={rotulo} title={dica(rotulo, atalho)} aria-pressed={formato?.marcas[i] ?? false} disabled={!formato?.permiteMarcas}
          onMouseDown={segurar} onClick={() => executar(alternarMarca(nome))}>{nome === "codigo" ? <Icone nome="codigo" /> : SINAL[nome]}</button>)}
        <button type="button" aria-label="Limpar formatação" title="Limpar formatação da seleção" disabled={!formato?.permiteMarcas}
          onMouseDown={segurar} onClick={() => executar(limparFormatacao)}><Icone nome="limpar" /></button>
      </div>
      <span className="tome-separador" aria-hidden="true" />
      <div className="tome-icones" role="group" aria-label="Alinhamento do parágrafo">
        {ALINHAMENTOS.map(({ valor, rotulo }) => <button key={valor} type="button" aria-label={rotulo} title={rotulo}
          aria-pressed={formato?.paragrafo.alinhamento === valor} disabled={formato?.paragrafo.alinhamento === undefined}
          onMouseDown={segurar} onClick={() => executar(formatarParagrafo("alinhamento", valor))}><Icone nome={valor as NomeIcone} /></button>)}
      </div>
      <span className="tome-separador" aria-hidden="true" />
      <FerramentasLista formato={formato} executar={executar} compacto />
      <span className="tome-separador" aria-hidden="true" />
      <button type="button" className="tome-icone-so" aria-label="Localizar e substituir" title="Localizar e substituir (Ctrl+F)"
        onClick={() => abrirBusca()}><Icone nome="localizar" /></button>
    </div>,
    <div key="inserir" className="tome-linha-faixa">
      <InserirObjetos formato={formato} executar={executar} acoes={acoes} />
      <span className="tome-separador" aria-hidden="true" />
      <InserirTabela formato={formato} executar={executar} />
      <InserirFicha formato={formato} executar={executar} avisar={avisar} />
      <span className="tome-separador" aria-hidden="true" />
      <BotaoGrande rotulo="Quebra de página" icone="quebraPagina" dica="O texto depois do cursor começa na página seguinte"
        desativado={formato?.quebra === undefined} onClick={() => executar(inserirQuebraDe("pagina"), true)} />
      <MenuQuebras formato={formato} executar={executar} inserirQuebraLinha={inserirQuebra} />
    </div>,
    <div key="layout" className="tome-linha-faixa">
      <MenuPagina formato={formato} executar={executar} />
      <span className="tome-separador" aria-hidden="true" />
      <MenuColunas formato={formato} executar={executar} />
      <MenuQuebras formato={formato} executar={executar} inserirQuebraLinha={inserirQuebra} />
      <span className="tome-separador" aria-hidden="true" />
      <BotaoGrande rotulo="Estilos" icone="estilos" dica="Os estilos com prévia, no painel ao lado das páginas" onClick={() => abrirSecao("estilos")} />
      <BotaoGrande rotulo="Tema" icone="tema" dica="Fontes e cores do documento, no painel ao lado das páginas" onClick={() => abrirSecao("tema")} />
    </div>,
    <FerramentasReferencias key="referencias" formato={formato} executar={executar} destinos={destinos} />,
    ...formato?.tabela ? [<FerramentasTabela key="tabela" formato={formato} executar={executar} />] : [],
    ...guiaObjeto ? [<FerramentasObjeto key="objeto" formato={formato} executar={executar} acoes={acoes} />] : [],
  ]
  return <div className="tome-faixa">
    <div className="tome-faixa-topo">
      <button type="button" className="tome-faixa-alterna" aria-expanded={expandida} aria-controls={id + "-faixa"}
        onClick={() => setExpandida(v => !v)}>Ferramentas</button>
      <div className="tome-abas" id={id + "-faixa"} data-expandida={expandida} role="tablist" aria-label="Ferramentas do editor">
        {nomes.map((nome, i) => <button key={nome} ref={el => { abas.current[i] = el }} type="button" role="tab"
          id={id + "-aba-" + i} aria-controls={id + "-painel-" + i} aria-selected={ativa === i} tabIndex={ativa === i ? 0 : -1}
          data-contextual={i >= ABAS.length || undefined} onClick={() => setAtiva(nome)} onKeyDown={e => navegar(e, i)}>{nome}</button>)}
      </div>
      <div className="tome-faixa-atalhos">
        <button type="button" className="tome-icone-texto" aria-controls={inspetor.id} aria-expanded={inspetor.aberto} onClick={inspetor.alternar}><Icone nome="inspetor" />Inspetor</button>
        {salvar}
      </div>
    </div>
    <div className="tome-paineis" data-expandida={expandida}>
      {paineis.map((painel, i) => <div key={nomes[i]} role="tabpanel" id={id + "-painel-" + i}
        aria-labelledby={id + "-aba-" + i} hidden={ativa !== i}>{painel}</div>)}
    </div>
  </div>
}

const MEDIDAS = [
  { attr: "recuo", rotulo: "Recuo 1ª linha (mm)", valores: [0, 2.5, 5, 10, 15, 20, 30] },
  { attr: "entrelinha", rotulo: "Entrelinhas", valores: [1, 1.15, 1.5, 2, 2.5, 3] },
  { attr: "espacoAntes", rotulo: "Espaço antes (pt)", valores: [0, 3, 6, 12, 18, 24, 36, 48] },
  { attr: "espacoDepois", rotulo: "Espaço depois (pt)", valores: [0, 3, 6, 12, 18, 24, 36, 48] },
] as const satisfies readonly { attr: AtributoParagrafo; rotulo: string; valores: readonly number[] }[]

export function Inspetor({ id, aberto, formato, executar, estilos, pedida, acoes }: {
  id: string; aberto: boolean; formato: EstadoFormatacao | null; executar: (comando: Command, focar?: boolean) => void
  estilos: EstilosDocumento
  acoes: AcoesDeObjeto
  /** A seção que a faixa pediu (abre, rola até ela e põe o foco no título). `vez` muda a cada pedido. */
  pedida: { secao: SecaoInspetor; vez: number } | null
}) {
  const secoes = useRef<Partial<Record<SecaoInspetor, HTMLDetailsElement | null>>>({})
  useEffect(() => {
    const el = pedida && secoes.current[pedida.secao]
    if (!el) return
    el.open = true
    el.scrollIntoView({ block: "nearest" })
    el.querySelector("summary")?.focus()
  }, [pedida])
  const titulo = id + "-titulo"
  const capitular = formato?.paragrafo.capitular
  const alinhamento = formato?.paragrafo.alinhamento
  return <aside className="tome-inspetor" id={id} aria-labelledby={titulo} hidden={!aberto}>
    <h2 className="tome-oculto" id={titulo}>Inspetor</h2>
    <SecaoObjeto formato={formato} executar={executar} acoes={acoes} />
    <SecaoFicha formato={formato} executar={executar} />
    <details className="tome-secao" open>
      <summary>Parágrafo</summary>
      <label className="tome-linha-campo">Alinhamento
        <select value={alinhamento === "" ? "misto" : typeof alinhamento === "string" ? alinhamento : "padrao"} disabled={alinhamento === undefined}
          onChange={e => executar(formatarParagrafo("alinhamento", e.currentTarget.value === "padrao" ? null : e.currentTarget.value))}>
          {alinhamento === "" && <option value="misto" disabled>Valores variados</option>}
          <option value="padrao">Padrão</option>
          {ALINHAMENTOS.map(({ valor, rotulo }) => <option key={valor} value={valor}>{rotulo.replace("Alinhar à", "À")}</option>)}
        </select>
      </label>
      {MEDIDAS.map(({ attr, rotulo, valores }) => {
        const valor = formato?.paragrafo[attr]
        const personalizado = typeof valor === "number" && !(valores as readonly number[]).includes(valor)
        return <label key={attr} className="tome-linha-campo">{rotulo}
          <select value={valor === "" ? "misto" : valor == null ? "padrao" : String(valor)} disabled={valor === undefined}
            onChange={e => executar(formatarParagrafo(attr, e.currentTarget.value === "padrao" ? null : Number(e.currentTarget.value)))}>
            {valor === "" && <option value="misto" disabled>Valores variados</option>}
            <option value="padrao">Padrão</option>
            {personalizado && <option value={valor}>{valor.toLocaleString("pt-BR")}</option>}
            {valores.map(n => <option key={n} value={n}>{n.toLocaleString("pt-BR")}</option>)}
          </select>
        </label>
      })}
      <button type="button" aria-pressed={capitular === "" ? "mixed" : capitular === true} disabled={capitular === undefined}
        onClick={() => executar(formatarParagrafo("capitular", capitular !== true))}>Capitular</button>
    </details>
    {formato && <details className="tome-secao" open>
      <summary>Colunas</summary>
      <label className="tome-linha-campo">{formato.colunas.temSelecao ? "No texto selecionado" : "Nesta seção"}
        <select value={formato.colunas.colunas.n} disabled={formato.colunas.temSelecao && !formato.colunas.podeMarcar}
          onChange={e => executar(aplicarColunas({ ...formato.colunas.colunas, n: Number(e.currentTarget.value) }, formato.colunas.temSelecao ? "selecao" : "secao"))}>
          {Array.from({ length: MAX_COLUNAS }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n === 1 ? "Uma" : n === 2 ? "Duas" : n === 3 ? "Três" : n}</option>)}
        </select>
      </label>
    </details>}
    <details className="tome-secao" ref={el => { secoes.current.estilos = el }}>
      <summary>Estilos</summary>
      <ListaDeEstilos config={estilos} formato={formato} executar={executar} />
      <details className="tome-subsecao">
        <summary>Criar e editar estilos</summary>
        <EditarEstilos config={estilos} executar={executar} />
      </details>
    </details>
    <details className="tome-secao" ref={el => { secoes.current.tema = el }}>
      <summary>Tema</summary>
      <EditarTema config={estilos} executar={executar} />
    </details>
  </aside>
}
