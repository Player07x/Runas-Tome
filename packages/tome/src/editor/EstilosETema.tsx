import { useEffect, useState, type FormEvent } from "react"
import type { Command } from "prosemirror-state"
import { catalogoEstilos, fonteDoTema, type EstiloNomeado, type EstilosDocumento, type TemaDocumento, type TipoEstilo } from "../nucleo/estilos"
import { EscolherFonte } from "./EscolherFonte"
import { aplicarEstiloCaractere, aplicarEstiloParagrafo, salvarEstilo, trocarTema } from "./estilos"
import type { EstadoFormatacao } from "./formatacao"
import { SeparadorMenu, Suspenso, segurar } from "./Menus"

type Edicao = { config: EstilosDocumento; executar: (comando: Command, focar?: boolean) => void }

export function AplicarEstilos({ config, formato, executar, compacto }: Edicao & { formato: EstadoFormatacao | null; compacto?: boolean }) {
  const paragrafos = catalogoEstilos(config, "paragrafo"), caracteres = catalogoEstilos(config, "caractere")
  const p = formato?.estiloParagrafo
  const c = formato?.estiloCaractere
  // Na faixa compacta os rótulos continuam para o leitor de tela, só fora da vista.
  const Rotulo = ({ children }: { children: string }) => compacto ? <span className="tome-oculto">{children}</span> : <>{children}</>
  return <fieldset className={compacto ? "tome-acoes tome-estilos-compactos" : "tome-acoes tome-campos"}>
    <legend className={compacto ? "tome-oculto" : undefined}>Estilos</legend>
    <label title={compacto ? "Estilo de parágrafo" : undefined}><Rotulo>Estilo de parágrafo</Rotulo>
      <select value={paragrafos.some(e => e.id === p) ? p : "normal"} disabled={!formato || formato.paragrafo.alinhamento === undefined}
        onChange={e => executar(aplicarEstiloParagrafo(e.currentTarget.value))}>
        {paragrafos.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
      </select>
    </label>
    <label title={compacto ? "Estilo de caractere" : undefined}><Rotulo>Estilo de caractere</Rotulo>
      <select value={caracteres.some(e => e.id === c) ? c : ""} disabled={!formato?.permiteMarcas}
        onChange={e => executar(aplicarEstiloCaractere(e.currentTarget.value || null))}>
        <option value="">Sem estilo</option>
        {caracteres.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
      </select>
    </label>
  </fieldset>
}

/**
 * A galeria de estilos da faixa: um botão com o estilo do parágrafo ("¶ Corpo") que abre os estilos de parágrafo e, abaixo,
 * os de trecho, cada um com a prévia. Junta o que antes eram duas listas soltas, sem dizer qual era qual.
 */
export function GaleriaEstilos({ config, formato, executar, gerenciar }: Edicao & { formato: EstadoFormatacao | null; gerenciar(): void }) {
  const paragrafos = catalogoEstilos(config, "paragrafo"), caracteres = catalogoEstilos(config, "caractere")
  const p = paragrafos.find(e => e.id === formato?.estiloParagrafo) ?? paragrafos.find(e => e.id === "normal")
  const c = formato?.estiloCaractere
  const semParagrafo = !formato || formato.paragrafo.alinhamento === undefined
  const item = (e: EstiloNomeado | null, marcado: boolean, desativado: boolean, fazer: () => void) =>
    <button key={e?.id ?? ""} type="button" role="menuitemradio" aria-checked={marcado} disabled={desativado}
      style={e ? previa(e, config.tema) : undefined} onMouseDown={segurar} onClick={fazer}>
      <span className="tome-item-texto">{e?.nome ?? "Sem estilo"}</span>{marcado && <span className="tome-item-marca" aria-hidden="true">✓</span>}
    </button>
  return <Suspenso rotulo={formato?.estiloParagrafo === "" ? "Vários" : p?.nome ?? "Normal"} nome={"Estilo do parágrafo: " + (p?.nome ?? "Normal")}
    forma="pequeno" classe="tome-galeria" antes={<span className="tome-pilcrow" aria-hidden="true">¶</span>}
    dica="Estilos do parágrafo e do trecho" desativado={!formato}>
    {fechar => <div className="tome-galeria-lista">
      <div className="tome-menu-titulo" aria-hidden="true">Estilo do parágrafo</div>
      {paragrafos.map(e => item(e, formato?.estiloParagrafo === e.id, semParagrafo, () => { executar(aplicarEstiloParagrafo(e.id), true); fechar() }))}
      <SeparadorMenu />
      <div className="tome-menu-titulo" aria-hidden="true">Estilo do trecho</div>
      {item(null, !c, !formato?.permiteMarcas, () => { executar(aplicarEstiloCaractere(null), true); fechar() })}
      {caracteres.map(e => item(e, c === e.id, !formato?.permiteMarcas, () => { executar(aplicarEstiloCaractere(e.id), true); fechar() }))}
      <SeparadorMenu />
      <button type="button" role="menuitem" onMouseDown={segurar} onClick={() => { fechar(); gerenciar() }}>
        <span className="tome-item-texto">Gerenciar estilos…</span></button>
    </div>}
  </Suspenso>
}

/** Como o estilo aparece na lista: o nome escrito com a fonte, o peso, a inclinação e a cor dele. */
function previa(e: EstiloNomeado, tema: TemaDocumento) {
  const titulo = /^titulo-\d$/.test(e.id)
  const fonte = e.fonte ?? (titulo ? tema.titulos : tema.corpo)
  const nivel = titulo ? Number(e.id.slice(-1)) : 0
  return {
    fontFamily: fonte ? JSON.stringify(fonte) + ", Georgia, serif" : titulo ? "Cinzel, Georgia, serif" : "\"EB Garamond\", Georgia, serif",
    fontWeight: e.negrito ?? titulo ? 700 : 400, fontStyle: e.italico ? "italic" : undefined,
    fontSize: Math.min(20, Math.max(12, e.tamanho ?? (nivel === 1 ? 20 : nivel === 2 ? 17 : nivel ? 15 : 14))) + "px",
    color: e.cor ?? undefined,
  }
}

/** Os estilos com a prévia de cada um, como o painel Estilos do Word: clicar aplica no texto do cursor. */
export function ListaDeEstilos({ config, formato, executar }: Edicao & { formato: EstadoFormatacao | null }) {
  const [tipo, setTipo] = useState<TipoEstilo>("paragrafo")
  const lista = catalogoEstilos(config, tipo)
  const atual = tipo === "paragrafo" ? formato?.estiloParagrafo : formato?.estiloCaractere
  const desativado = tipo === "paragrafo" ? !formato || formato.paragrafo.alinhamento === undefined : !formato?.permiteMarcas
  return <div className="tome-estilos-lista">
    <div className="tome-segmentado" role="radiogroup" aria-label="Tipo de estilo">
      {(["paragrafo", "caractere"] as const).map(t => <button key={t} type="button" role="radio" aria-checked={tipo === t}
        onClick={() => setTipo(t)}>{t === "paragrafo" ? "Parágrafo" : "Caractere"}</button>)}
    </div>
    <ul aria-label={tipo === "paragrafo" ? "Estilos de parágrafo" : "Estilos de caractere"}>
      {tipo === "caractere" && <li><button type="button" aria-pressed={!atual} disabled={desativado}
        onMouseDown={e => e.preventDefault()} onClick={() => executar(aplicarEstiloCaractere(null), true)}>Sem estilo</button></li>}
      {lista.map(e => <li key={e.id}><button type="button" aria-pressed={atual === e.id} disabled={desativado} style={previa(e, config.tema)}
        onMouseDown={ev => ev.preventDefault()} onClick={() => executar(tipo === "paragrafo" ? aplicarEstiloParagrafo(e.id) : aplicarEstiloCaractere(e.id), true)}>{e.nome}</button></li>)}
    </ul>
  </div>
}

export function EditarEstilos({ config, executar }: Edicao) {
  const [tipo, setTipo] = useState<TipoEstilo>("paragrafo")
  const [id, setId] = useState("normal")
  const [erro, setErro] = useState("")
  const [mensagem, setMensagem] = useState("")
  const catalogo = catalogoEstilos(config, tipo)
  const atual = catalogo.find(e => e.id === id)
  const [nome, setNome] = useState("")
  const [fonte, setFonte] = useState("")
  const [tamanho, setTamanho] = useState("")
  const [cor, setCor] = useState("")
  const [negrito, setNegrito] = useState("")
  const [italico, setItalico] = useState("")
  useEffect(() => {
    setNome(atual?.nome ?? "")
    setFonte(atual?.fonte ?? "")
    setTamanho(atual?.tamanho?.toString() ?? "")
    setCor(atual?.cor ?? "")
    setNegrito(atual?.negrito?.toString() ?? "")
    setItalico(atual?.italico?.toString() ?? "")
    setErro("")
  }, [atual, tipo])

  function salvar(ev: FormEvent) {
    ev.preventDefault()
    const nomeLimpo = nome.trim()
    if (!nomeLimpo) { setErro("Informe o nome do estilo."); return }
    if (catalogo.some(e => e.id !== id && e.nome.toLocaleLowerCase("pt-BR") === nomeLimpo.toLocaleLowerCase("pt-BR"))) {
      setErro("Já existe um estilo com esse nome.")
      return
    }
    const chave = id || "estilo-" + crypto.getRandomValues(new Uint32Array(2)).join("-")
    executar(salvarEstilo(tipo, {
      id: chave, nome: nomeLimpo, fonte, tamanho: tamanho ? Number(tamanho) : undefined, cor,
      negrito: negrito ? negrito === "true" : undefined, italico: italico ? italico === "true" : undefined,
    }))
    setId(chave)
    setErro("")
    setMensagem("Estilo salvo no documento.")
  }

  return <form className="tome-formulario tome-formulario-duplo" onSubmit={salvar} aria-label="Editar estilos">
      <label>Tipo de estilo
        <select value={tipo} onChange={e => {
          const t = e.currentTarget.value === "caractere" ? "caractere" : "paragrafo"
          setTipo(t); setId(t === "paragrafo" ? "normal" : "enfase"); setMensagem("")
        }}><option value="paragrafo">Parágrafo</option><option value="caractere">Caractere</option></select>
      </label>
      <label>Estilo a editar
        <select value={id} onChange={e => { setId(e.currentTarget.value); setMensagem("") }}>
          <option value="">Novo estilo</option>
          {catalogo.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </select>
      </label>
      <label>Nome do estilo<input required maxLength={64} value={nome} onChange={e => setNome(e.currentTarget.value)} /></label>
      <EscolherFonte rotulo="Fonte do estilo" valor={fonte} aoEscolher={setFonte} />
      <label>Tamanho do estilo (pt)<input type="number" min={6} max={48} step="any" value={tamanho} onChange={e => setTamanho(e.currentTarget.value)} /></label>
      <label>Cor do estilo<input value={cor} pattern="#[0-9A-Fa-f]{6}" placeholder="#334466" onChange={e => setCor(e.currentTarget.value)} /></label>
      <label>Peso do estilo<select value={negrito} onChange={e => setNegrito(e.currentTarget.value)}>
        <option value="">Padrão</option><option value="true">Negrito</option><option value="false">Regular</option>
      </select></label>
      <label>Inclinação do estilo<select value={italico} onChange={e => setItalico(e.currentTarget.value)}>
        <option value="">Padrão</option><option value="true">Itálico</option><option value="false">Regular</option>
      </select></label>
      <div className="tome-acoes tome-largo"><button type="submit" className="tome-principal">Salvar estilo</button>
        <span role="status" aria-atomic="true" className="tome-nota-painel">{erro || mensagem}</span></div>
  </form>
}

export function EditarTema({ config, executar }: Edicao) {
  const [tema, setTema] = useState<TemaDocumento>(config.tema)
  const [mensagem, setMensagem] = useState("")
  useEffect(() => { setTema(config.tema) }, [config.tema])
  return <form className="tome-formulario tome-formulario-duplo" aria-label="Tema do documento" onSubmit={e => {
      e.preventDefault()
      executar(trocarTema(tema))
      setMensagem("Tema aplicado ao documento.")
    }}>
      <EscolherFonte rotulo="Fonte do corpo" valor={tema.corpo ?? ""} aoEscolher={f => { const corpo = fonteDoTema(f); setTema(t => ({ ...t, corpo })) }} />
      <EscolherFonte rotulo="Fonte dos títulos" valor={tema.titulos ?? ""} aoEscolher={f => { const titulos = fonteDoTema(f); setTema(t => ({ ...t, titulos })) }} />
      <label>Cor do texto<input value={tema.texto ?? ""} pattern="#[0-9A-Fa-f]{6}" placeholder="#334466"
        onChange={e => { const texto = e.currentTarget.value; setTema(t => ({ ...t, texto })) }} /></label>
      <label>Cor do papel<input value={tema.papel ?? ""} pattern="#[0-9A-Fa-f]{6}" placeholder="#F5F1E8"
        onChange={e => { const papel = e.currentTarget.value; setTema(t => ({ ...t, papel })) }} /></label>
      <div className="tome-acoes tome-largo">
        <button type="submit" className="tome-principal">Aplicar tema</button>
        <button type="button" onClick={() => { executar(trocarTema({})); setMensagem("Tema padrão aplicado.") }}>Tema padrão</button>
        <span role="status" aria-atomic="true" className="tome-nota-painel">{mensagem}</span>
      </div>
  </form>
}
