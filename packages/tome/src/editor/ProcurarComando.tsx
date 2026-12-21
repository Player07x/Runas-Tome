import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react"
import type { Command } from "prosemirror-state"
import { catalogoEstilos, type EstilosDocumento } from "../nucleo/estilos"
import { aplicarColunas } from "./colunas"
import { quebraDeSecao } from "./colunas"
import { aplicarEstiloParagrafo } from "./estilos"
import { alternarMarca, formatarParagrafo, limparFormatacao, MARCAS, type EstadoFormatacao } from "./formatacao"
import { aplicarLista, diminuirRecuoLista, recuarLista } from "./listas"
import { inserirNota } from "./notas"
import { inserirQuebraDe } from "./quebras"
import { criarAncora, inserirSumario } from "./referencias"
import { Icone } from "./icones"

/** Um comando do Tome: o nome, onde ele mora na interface e o atalho. `fazer` diz se deu certo. */
export type ComandoTome = { id: string; nome: string; caminho: string; atalho?: string; fazer: () => boolean | void }

/** O que os comandos precisam do editor aberto. */
export type ContextoComandos = {
  formato: EstadoFormatacao | null
  estilos: EstilosDocumento
  executar: (comando: Command, focar?: boolean) => boolean
  abrirBusca: (substituir?: boolean) => void
  abrirSecao: (secao: "estilos" | "tema" | "pagina") => void
  inserirQuebraLinha: () => void
  zoom: (passo: -1 | 0 | 1) => void
  irParaPagina: () => void
  alternarCapitulos?: () => void
  alternarInspetor: () => void
  salvar?: () => void
  historico: (direcao: "desfazer" | "refazer") => void
  configuracoes?: () => void
}

const atalho = (a: string) => a.replace("Mod", "Ctrl").replace(/-/g, "+").replace(/\+([a-z])$/, (_, l: string) => "+" + l.toUpperCase())

/** Todos os comandos, na ordem em que aparecem na interface. */
export function comandosDoTome(c: ContextoComandos): ComandoTome[] {
  const ex = (comando: Command) => () => c.executar(comando, true)
  const lista: ComandoTome[] = [
    ...c.salvar ? [{ id: "salvar", nome: "Salvar", caminho: "Livro", atalho: "Ctrl+S", fazer: c.salvar }] : [],
    { id: "desfazer", nome: "Desfazer", caminho: "Livro", atalho: "Ctrl+Z", fazer: () => c.historico("desfazer") },
    { id: "refazer", nome: "Refazer", caminho: "Livro", atalho: "Ctrl+Y", fazer: () => c.historico("refazer") },
    ...MARCAS.map(m => ({ id: "marca-" + m.nome, nome: m.rotulo, caminho: "Início › Texto", atalho: atalho(m.atalho), fazer: ex(alternarMarca(m.nome)) })),
    { id: "limpar", nome: "Limpar formatação", caminho: "Início › Texto", fazer: ex(limparFormatacao) },
    ...catalogoEstilos(c.estilos, "paragrafo").map(e => ({ id: "estilo-" + e.id, nome: "Estilo: " + e.nome, caminho: "Início › Estilo", fazer: ex(aplicarEstiloParagrafo(e.id)) })),
    { id: "alinhar-esquerda", nome: "Alinhar à esquerda", caminho: "Início › Alinhamento", fazer: ex(formatarParagrafo("alinhamento", "esquerda")) },
    { id: "alinhar-centro", nome: "Centralizar", caminho: "Início › Alinhamento", fazer: ex(formatarParagrafo("alinhamento", "centro")) },
    { id: "alinhar-direita", nome: "Alinhar à direita", caminho: "Início › Alinhamento", fazer: ex(formatarParagrafo("alinhamento", "direita")) },
    { id: "justificar", nome: "Justificar", caminho: "Início › Alinhamento", fazer: ex(formatarParagrafo("alinhamento", "justificado")) },
    { id: "lista-marcadores", nome: "Lista com marcadores", caminho: "Início › Listas", fazer: ex(aplicarLista("marcadores")) },
    { id: "lista-numerada", nome: "Lista numerada", caminho: "Início › Listas", fazer: ex(aplicarLista("numerada")) },
    { id: "lista-tarefas", nome: "Lista de tarefas", caminho: "Início › Listas", fazer: ex(aplicarLista("tarefas")) },
    { id: "recuar", nome: "Aumentar recuo", caminho: "Início › Listas", atalho: "Tab", fazer: ex(recuarLista) },
    { id: "desrecuar", nome: "Diminuir recuo", caminho: "Início › Listas", atalho: "Shift+Tab", fazer: ex(diminuirRecuoLista) },
    { id: "localizar", nome: "Localizar", caminho: "Início › Editar", atalho: "Ctrl+F", fazer: () => c.abrirBusca() },
    { id: "substituir", nome: "Localizar e substituir", caminho: "Início › Editar", atalho: "Ctrl+H", fazer: () => c.abrirBusca(true) },
    { id: "quebra-pagina", nome: "Quebra de página", caminho: "Inserir › Quebras", fazer: ex(inserirQuebraDe("pagina")) },
    { id: "quebra-coluna", nome: "Quebra de coluna", caminho: "Layout › Quebras", fazer: ex(inserirQuebraDe("coluna")) },
    { id: "quebra-direita", nome: "Quebra para a página ímpar", caminho: "Layout › Quebras", fazer: ex(inserirQuebraDe("direita")) },
    { id: "quebra-linha", nome: "Quebra de linha", caminho: "Layout › Quebras", atalho: "Shift+Enter", fazer: c.inserirQuebraLinha },
    { id: "secao-pagina", nome: "Seção na próxima página", caminho: "Layout › Quebras", fazer: ex(quebraDeSecao("pagina")) },
    { id: "secao-direita", nome: "Seção na página ímpar", caminho: "Layout › Quebras", fazer: ex(quebraDeSecao("direita")) },
    ...[1, 2, 3].map(n => ({ id: "colunas-" + n, nome: n === 1 ? "Uma coluna" : n === 2 ? "Duas colunas" : "Três colunas", caminho: "Layout › Colunas",
      fazer: () => c.formato ? c.executar(aplicarColunas({ ...c.formato.colunas.colunas, n }, c.formato.colunas.temSelecao ? "selecao" : "secao"), true) : false })),
    { id: "pagina", nome: "Configurar página", caminho: "Layout › Página", fazer: () => c.abrirSecao("pagina") },
    { id: "estilos", nome: "Estilos do documento", caminho: "Inspetor", fazer: () => c.abrirSecao("estilos") },
    { id: "tema", nome: "Tema do documento", caminho: "Inspetor", fazer: () => c.abrirSecao("tema") },
    { id: "nota", nome: "Nota de rodapé", caminho: "Referências › Notas", fazer: ex(inserirNota) },
    { id: "sumario", nome: "Sumário", caminho: "Referências › Sumário", fazer: ex(inserirSumario) },
    { id: "ancora", nome: "Âncora no parágrafo", caminho: "Referências", fazer: ex(criarAncora) },
    { id: "ir-pagina", nome: "Ir para a página…", caminho: "Barra de status", fazer: c.irParaPagina },
    { id: "zoom-mais", nome: "Aumentar zoom", caminho: "Barra de status", atalho: "Ctrl++", fazer: () => c.zoom(1) },
    { id: "zoom-menos", nome: "Diminuir zoom", caminho: "Barra de status", atalho: "Ctrl+-", fazer: () => c.zoom(-1) },
    { id: "zoom-100", nome: "Zoom de 100%", caminho: "Barra de status", atalho: "Ctrl+0", fazer: () => c.zoom(0) },
    ...c.alternarCapitulos ? [{ id: "painel-capitulos", nome: "Mostrar ou esconder os capítulos", caminho: "Painéis", fazer: c.alternarCapitulos }] : [],
    { id: "painel-inspetor", nome: "Mostrar ou esconder o inspetor", caminho: "Painéis", fazer: c.alternarInspetor },
    ...c.configuracoes ? [{ id: "configuracoes", nome: "Configurações", caminho: "Livro", fazer: c.configuracoes }] : [],
  ]
  return lista
}

/** Sem acento e sem caixa, para "colu" achar "Duas colunas" e "pagina" achar "Página". */
const simples = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

export function filtrarComandos(lista: readonly ComandoTome[], termo: string): ComandoTome[] {
  const partes = simples(termo).split(/\s+/).filter(Boolean)
  if (!partes.length) return [...lista]
  const pontos = (c: ComandoTome) => {
    const nome = simples(c.nome), tudo = nome + " " + simples(c.caminho)
    if (!partes.every(p => tudo.includes(p))) return -1
    return (nome.startsWith(partes[0]) ? 2 : 0) + (nome.includes(partes[0]) ? 1 : 0)
  }
  return lista.map(c => [c, pontos(c)] as const).filter(([, p]) => p >= 0).sort((a, b) => b[1] - a[1]).map(([c]) => c)
}

/**
 * Procurar comando (Ctrl+/): um campo e a lista dos comandos que batem, com o caminho na interface e o atalho. As setas
 * escolhem, Enter faz, Esc fecha e devolve o foco a quem abriu.
 */
export function ProcurarComando({ comandos, fechar }: { comandos: readonly ComandoTome[]; fechar: () => void }) {
  const id = useId()
  const [termo, setTermo] = useState("")
  const [ativo, setAtivo] = useState(0)
  const campo = useRef<HTMLInputElement>(null)
  const lista = useRef<HTMLUListElement>(null)
  const achados = useMemo(() => filtrarComandos(comandos, termo), [comandos, termo])
  useEffect(() => {
    // Ao fechar, o foco volta para onde estava (o texto, quase sempre); o comando, se mudar o foco, faz isso depois.
    const antes = document.activeElement instanceof HTMLElement ? document.activeElement : null
    campo.current?.focus()
    return () => antes?.focus({ preventScroll: true })
  }, [])
  useEffect(() => setAtivo(0), [termo])
  useEffect(() => { lista.current?.querySelector(`[data-indice="${ativo}"]`)?.scrollIntoView({ block: "nearest" }) }, [ativo])
  const fazer = (c: ComandoTome | undefined) => {
    if (!c) return
    fechar()
    // Depois de fechar: o comando pode pôr o foco em outro lugar (o texto, um painel).
    requestAnimationFrame(() => c.fazer())
  }
  function teclas(e: KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setAtivo(i => Math.min(achados.length - 1, i + 1)) }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAtivo(i => Math.max(0, i - 1)) }
    else if (e.key === "Enter") { e.preventDefault(); fazer(achados[ativo]) }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar() }
  }
  return <div className="tome-fundo-modal" onPointerDown={e => { if (e.target === e.currentTarget) fechar() }}>
    <div className="tome-procurar-janela" role="dialog" aria-modal="true" aria-label="Procurar comando" onKeyDown={teclas}>
      <div className="tome-procurar-campo">
        <Icone nome="localizar" />
        <input ref={campo} type="text" role="combobox" aria-expanded="true" aria-controls={id + "-lista"} aria-autocomplete="list"
          aria-activedescendant={achados[ativo] ? id + "-" + achados[ativo].id : undefined} placeholder="Procurar comando"
          value={termo} onChange={e => setTermo(e.currentTarget.value)} />
      </div>
      <ul ref={lista} id={id + "-lista"} role="listbox" aria-label="Comandos" className="tome-procurar-lista">
        {achados.map((c, i) => <li key={c.id} id={id + "-" + c.id} role="option" aria-selected={i === ativo} data-indice={i}
          onPointerMove={() => setAtivo(i)} onClick={() => fazer(c)}>
          <span className="tome-procurar-nome">{c.nome}</span>
          <span className="tome-procurar-caminho">{c.caminho}</span>
          {c.atalho && <kbd>{c.atalho}</kbd>}
        </li>)}
        {!achados.length && <li className="tome-procurar-nada" role="presentation">Nenhum comando com “{termo}”.</li>}
      </ul>
      <div className="tome-procurar-dicas" aria-hidden="true"><span>↑↓ escolher</span><span>Enter fazer</span><span>Esc fechar</span></div>
    </div>
  </div>
}
