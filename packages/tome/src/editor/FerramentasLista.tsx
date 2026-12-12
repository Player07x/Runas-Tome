import { useEffect, useState, type FormEvent } from "react"
import type { Command } from "prosemirror-state"
import type { EstadoFormatacao } from "./formatacao"
import { Icone } from "./icones"
import { Suspenso, segurar } from "./Menus"
import { alternarTarefa, aplicarLista, configurarMarcador, configurarNumeracao, diminuirRecuoLista, MARCADORES_LISTA, recuarLista } from "./listas"

type Props = { formato: EstadoFormatacao | null; executar: (comando: Command, focar?: boolean) => void; compacto?: boolean }
const TIPOS = [
  { tipo: "marcadores", rotulo: "Marcadores" },
  { tipo: "numerada", rotulo: "Numeração" },
  { tipo: "tarefas", rotulo: "Tarefas" },
] as const
const SIMBOLOS = ["Ponto cheio", "Círculo", "Quadrado", "Traço"]

export function FerramentasLista({ formato, executar, compacto }: Props) {
  const lista = formato?.lista
  const presente = lista ? lista.tarefa !== null ? "tarefas" : lista.numerada ? "numerada" : "marcadores" : null
  const [inicio, setInicio] = useState("1")
  const [separador, setSeparador] = useState(".")
  useEffect(() => {
    setInicio(String(lista?.inicio ?? 1))
    setSeparador(lista?.separador ?? ".")
  }, [lista?.inicio, lista?.separador])
  function aplicarNumeracao(ev: FormEvent) {
    ev.preventDefault()
    executar(configurarNumeracao(Number(inicio), separador))
  }
  const nomeLista = (rotulo: string) => rotulo === "Numeração" ? "Lista numerada" : rotulo === "Tarefas" ? "Lista de tarefas" : "Lista com marcadores"
  const opcoes = <>
    {lista?.numerada && <form className={compacto ? "tome-formulario" : "tome-acoes tome-campos"} onSubmit={aplicarNumeracao} aria-label="Numeração">
      <label>Número de início<input type="number" min={0} max={999999999} required value={inicio}
        onChange={e => setInicio(e.currentTarget.value)} /></label>
      <label>Separador<select value={separador} onChange={e => setSeparador(e.currentTarget.value)}>
        <option value=".">Ponto</option><option value=")">Parêntese</option>
      </select></label>
      <button type="submit" className={compacto ? "tome-principal" : undefined}>Aplicar numeração</button>
    </form>}
    {lista && !lista.numerada && lista.tarefa === null && <label className={compacto ? "tome-formulario" : "tome-escolher-marcador"}>Marcador visual
      <select value={lista.marcador} onChange={e => executar(configurarMarcador(e.currentTarget.value || null))}>
        <option value="">Padrão</option>
        {MARCADORES_LISTA.map((m, i) => <option key={m} value={m}>{m} {SIMBOLOS[i]}</option>)}
      </select>
    </label>}
  </>
  return <div className={compacto ? "tome-ferramentas-lista tome-lista-compacta" : "tome-ferramentas-lista"}>
    <fieldset className={compacto ? "tome-acoes tome-icones" : "tome-acoes"}>
      <legend className={compacto ? "tome-oculto" : undefined}>Listas</legend>
      {TIPOS.map(({ tipo, rotulo }) => <button key={tipo} type="button" aria-pressed={presente === tipo}
        aria-label={compacto ? nomeLista(rotulo) : undefined} title={compacto ? nomeLista(rotulo) : undefined}
        onMouseDown={segurar} onClick={() => executar(aplicarLista(tipo))}>{compacto ? <Icone nome={tipo} /> : rotulo}</button>)}
      {lista && <>
        <button type="button" aria-label={compacto ? "Recuar item" : undefined} title={compacto ? "Recuar item (Tab)" : undefined}
          onMouseDown={segurar} onClick={() => executar(recuarLista)}>{compacto ? <Icone nome="recuar" /> : "Recuar item"}</button>
        <button type="button" aria-label={compacto ? "Diminuir recuo" : undefined} title={compacto ? "Diminuir recuo (Shift+Tab)" : undefined}
          onMouseDown={segurar} onClick={() => executar(diminuirRecuoLista)}>{compacto ? <Icone nome="desrecuar" /> : "Diminuir recuo"}</button>
      </>}
      {lista && lista.tarefa !== null && <button type="button" aria-pressed={lista.tarefa}
        aria-label={compacto ? "Tarefa concluída" : undefined} title={compacto ? "Tarefa concluída" : undefined}
        onMouseDown={segurar} onClick={() => executar(alternarTarefa)}>{compacto ? <Icone nome="concluida" /> : "Tarefa concluída"}</button>}
    </fieldset>
    {compacto && lista && lista.tarefa === null && <Suspenso rotulo="Opções da lista" forma="icone" papel="dialog"
      dica={lista.numerada ? "Número de início e separador da lista" : "Marcador da lista"}>{() => opcoes}</Suspenso>}
    {!compacto && opcoes}
  </div>
}
