import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import type { Command } from "prosemirror-state"
import type { EstilosDocumento } from "../nucleo/estilos"
import { AplicarEstilos, EditarEstilos, EditarTema } from "./EstilosETema"
import { FerramentasLista } from "./FerramentasLista"
import { FerramentasTabela, InserirTabela } from "./FerramentasTabela"
import { FerramentasReferencias } from "./FerramentasReferencias"
import { Icone, type NomeIcone } from "./icones"
import type { Destino } from "./referencias"
import { alternarMarca, formatarParagrafo, MARCAS, type AtributoParagrafo, type EstadoFormatacao } from "./formatacao"

// "Tabela" só aparece com o cursor numa tabela, como as guias contextuais do Word.
const ABAS = ["Início", "Inserir", "Layout", "Referências", "Revisão", "Tabela"] as const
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
}

export function Faixa({ formato, estilos, executar, inserirQuebra, abrirBusca, inspetor, destinos, salvar }: FaixaProps) {
  const id = useId()
  const abas = useRef<(HTMLButtonElement | null)[]>([])
  const [escolhida, setAtiva] = useState(0)
  const [expandida, setExpandida] = useState(false)
  const visiveis = formato?.tabela ? ABAS.length : ABAS.length - 1
  // Saindo da tabela com a guia dela aberta, volta para a primeira.
  const ativa = escolhida < visiveis ? escolhida : 0
  function navegar(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const destino = e.key === "Home" ? 0 : e.key === "End" ? visiveis - 1 :
      e.key === "ArrowLeft" ? (i + visiveis - 1) % visiveis :
        e.key === "ArrowRight" ? (i + 1) % visiveis : null
    if (destino === null) return
    e.preventDefault()
    setAtiva(destino)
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
    <div key="inserir" className="tome-grupos-faixa">
      <div className="tome-acoes"><button type="button" onClick={inserirQuebra}>Quebra de linha</button></div>
      <InserirTabela formato={formato} executar={executar} />
    </div>,
    <div key="layout" className="tome-grupos-faixa"><EditarEstilos config={estilos} executar={executar} /><EditarTema config={estilos} executar={executar} /></div>,
    <FerramentasReferencias key="referencias" formato={formato} executar={executar} destinos={destinos} />,
    <div key="revisao" className="tome-acoes">
      <button type="button" onClick={() => abrirBusca()}>Localizar</button>
      <button type="button" onClick={() => abrirBusca(true)}>Substituir</button>
    </div>,
    <FerramentasTabela key="tabela" formato={formato} executar={executar} />,
  ]
  return <div className="tome-faixa">
    <div className="tome-faixa-topo">
      <button type="button" className="tome-faixa-alterna" aria-expanded={expandida} aria-controls={id + "-faixa"}
        onClick={() => setExpandida(v => !v)}>Ferramentas</button>
      <div className="tome-abas" id={id + "-faixa"} data-expandida={expandida} role="tablist" aria-label="Ferramentas do editor">
        {ABAS.slice(0, visiveis).map((nome, i) => <button key={nome} ref={el => { abas.current[i] = el }} type="button" role="tab"
          id={id + "-aba-" + i} aria-controls={id + "-painel-" + i} aria-selected={ativa === i} tabIndex={ativa === i ? 0 : -1}
          onClick={() => setAtiva(i)} onKeyDown={e => navegar(e, i)}>{nome}</button>)}
      </div>
      <div className="tome-faixa-atalhos">
        <button type="button" className="tome-icone-texto" aria-controls={inspetor.id} aria-expanded={inspetor.aberto} onClick={inspetor.alternar}><Icone nome="inspetor" />Inspetor</button>
        {salvar}
      </div>
    </div>
    <div className="tome-paineis" data-expandida={expandida}>
      {paineis.slice(0, visiveis).map((painel, i) => <div key={ABAS[i]} role="tabpanel" id={id + "-painel-" + i}
        aria-labelledby={id + "-aba-" + i} hidden={ativa !== i}>{painel}</div>)}
    </div>
  </div>
}

const MEDIDAS = [
  { attr: "recuo", rotulo: "Recuo da primeira linha (mm)", valores: [0, 2.5, 5, 10, 15, 20, 30] },
  { attr: "entrelinha", rotulo: "Entrelinhas", valores: [1, 1.15, 1.5, 2, 2.5, 3] },
  { attr: "espacoAntes", rotulo: "Espaço antes (pt)", valores: [0, 3, 6, 12, 18, 24, 36, 48] },
  { attr: "espacoDepois", rotulo: "Espaço depois (pt)", valores: [0, 3, 6, 12, 18, 24, 36, 48] },
] as const satisfies readonly { attr: AtributoParagrafo; rotulo: string; valores: readonly number[] }[]

export function Inspetor({ id, aberto, formato, executar }: {
  id: string; aberto: boolean; formato: EstadoFormatacao | null; executar: (comando: Command, focar?: boolean) => void
}) {
  const titulo = id + "-titulo"
  const capitular = formato?.paragrafo.capitular
  const alinhamento = formato?.paragrafo.alinhamento
  return <aside className="tome-inspetor" id={id} aria-labelledby={titulo} hidden={!aberto}>
    <div className="tome-inspetor-titulo" id={titulo}>Parágrafo</div>
    <label>Alinhamento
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
      return <label key={attr}>{rotulo}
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
  </aside>
}
