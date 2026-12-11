import { useState, type FormEvent, type MouseEvent } from "react"
import type { Command } from "prosemirror-state"
import type { EstadoFormatacao } from "./formatacao"
import { alternarNota, inserirNota } from "./notas"
import { criarAncora, inserirReferencia, inserirSumario, mostrarReferencia, type Destino, type Mostrar } from "./referencias"

type Props = {
  formato: EstadoFormatacao | null
  executar: (comando: Command, focar?: boolean) => void
  /** Os destinos do capítulo agora (lidos só quando a lista vai ser usada: percorrem o documento). */
  destinos: () => Destino[]
}
const manterSelecao = (e: MouseEvent) => { if (e.button === 0) e.preventDefault() }
const MOSTRAR: { valor: Mostrar; rotulo: string }[] = [
  { valor: "titulo", rotulo: "Título" }, { valor: "pagina", rotulo: "Número da página" }, { valor: "ambos", rotulo: "Título e página" },
]

export function FerramentasReferencias({ formato, executar, destinos }: Props) {
  const [lista, setLista] = useState<Destino[]>([])
  const [escolhido, setEscolhido] = useState("")
  const [mostrar, setMostrar] = useState<Mostrar>("titulo")
  const atualizar = () => {
    const nova = destinos()
    setLista(nova)
    if (!nova.some(d => String(d.pos) === escolhido)) setEscolhido(nova[0] ? String(nova[0].pos) : "")
  }
  function inserir(e: FormEvent) {
    e.preventDefault()
    const destino = lista.find(d => String(d.pos) === escolhido)
    if (destino) executar(inserirReferencia(destino, mostrar), true)
    atualizar()
  }
  const referencia = formato?.referencia
  return <div className="tome-grupos-faixa">
    <fieldset className="tome-acoes">
      <legend>Notas de rodapé</legend>
      <button type="button" disabled={!formato?.nota.podeInserir} onMouseDown={manterSelecao}
        onClick={() => executar(inserirNota, true)}>Inserir nota de rodapé</button>
      <button type="button" disabled={!formato?.nota.podeAlternar} onMouseDown={manterSelecao}
        onClick={() => executar(alternarNota, true)}>{formato?.nota.naNota ? "Voltar à chamada" : "Ir para a nota"}</button>
    </fieldset>
    <fieldset className="tome-acoes">
      <legend>Sumário</legend>
      <button type="button" disabled={!formato} onMouseDown={manterSelecao}
        onClick={() => executar(inserirSumario, true)}>Inserir sumário</button>
    </fieldset>
    <form className="tome-acoes tome-campos" onSubmit={inserir} aria-label="Referência cruzada">
      <label>Referência a<select value={escolhido} onFocus={atualizar} onMouseDown={atualizar}
        onChange={e => setEscolhido(e.currentTarget.value)}>
        {!lista.length && <option value="">Sem títulos nem âncoras</option>}
        {lista.map(d => <option key={d.pos} value={d.pos}>
          {d.nivel ? " ".repeat(d.nivel - 1) + (d.texto || "(título vazio)") : "^" + d.ancora + " — " + (d.texto.slice(0, 40) || "(vazio)")}
        </option>)}
      </select></label>
      <label>Mostrar<select value={mostrar} onChange={e => setMostrar(e.currentTarget.value as Mostrar)}>
        {MOSTRAR.map(m => <option key={m.valor} value={m.valor}>{m.rotulo}</option>)}
      </select></label>
      <button type="submit" disabled={!referencia?.podeInserir || !escolhido}>Inserir referência</button>
    </form>
    {referencia?.mostrar && <label className="tome-acoes">Esta referência mostra
      <select value={referencia.mostrar} onChange={e => executar(mostrarReferencia(e.currentTarget.value as Mostrar))}>
        {MOSTRAR.map(m => <option key={m.valor} value={m.valor}>{m.rotulo}</option>)}
      </select>
    </label>}
    <div className="tome-acoes">
      <button type="button" disabled={!referencia?.podeAncorar} onMouseDown={manterSelecao}
        onClick={() => executar(criarAncora, true)}>Criar âncora no parágrafo</button>
    </div>
  </div>
}
