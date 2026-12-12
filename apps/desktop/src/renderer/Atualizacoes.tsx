import type { EstadoAtualizacao } from "../compartilhado/atualizacoes"


const mb = (bytes: number) => Math.round(bytes / 1048576).toLocaleString("pt-BR")
const porcento = (p: EstadoAtualizacao["progresso"]) => p && p.total ? Math.min(100, Math.round(p.recebido / p.total * 100)) : null

/** O quadro da tela inicial: ligar a consulta diária, procurar agora, ver o andamento e o erro. */
export function Atualizacoes({ estado, atualizar }: { estado: EstadoAtualizacao; atualizar: () => void }) {
  const ponte = window.tome.atualizacao
  const pct = porcento(estado.progresso)
  return <section className="app-atualizacoes" aria-labelledby="atualizacoes-titulo">
    <h2 id="atualizacoes-titulo">Atualizações</h2>
    {!estado.alvo ? <p className="app-suave">A atualização pelo app existe no app instalado (Windows, .deb ou AppImage).</p> : <>
      <label className="app-opcao">
        <input type="checkbox" checked={estado.automatica} onChange={e => void ponte.automatica(e.currentTarget.checked)} />
        <span>Procurar versões novas sozinho<span className="app-suave">Uma vez por dia, ao abrir o app. Instalar é sempre você quem pede.</span></span>
      </label>
      <div className="app-andamento" role="status" aria-live="polite">
        {estado.fase === "procurando" && <span>Procurando…</span>}
        {estado.fase === "baixando" && <>
          <span>Baixando a versão <b>{estado.disponivel?.versao}</b>{pct !== null && ` · ${pct}%`}</span>
          <progress max={estado.progresso?.total || undefined} value={estado.progresso?.recebido ?? 0} aria-label="Download da atualização" />
          {estado.progresso && estado.progresso.total > 0 && <span className="app-suave">{mb(estado.progresso.recebido)} de {mb(estado.progresso.total)} MB · a soma SHA-256 é conferida no fim</span>}
        </>}
        {estado.fase === "instalando" && <span>Instalando a versão {estado.disponivel?.versao}…</span>}
        {estado.fase === "parado" && (estado.disponivel
          ? <span>A versão <b>{estado.disponivel.versao}</b> está disponível.</span>
          : estado.consultado ? <span className="app-suave">Você está na versão mais nova.</span> : null)}
      </div>
      {estado.erro && <p className="app-aviso" role="alert">{estado.erro}</p>}
      <div className="app-acoes">
        {estado.disponivel && estado.fase === "parado" && <button type="button" className="app-principal" onClick={atualizar}>Atualizar para {estado.disponivel.versao}</button>}
        <button type="button" disabled={estado.fase !== "parado"} onClick={() => void ponte.procurar()}>Procurar agora</button>
        {estado.disponivel && <a href={estado.disponivel.url} target="_blank" rel="noreferrer">O que muda na {estado.disponivel.versao}</a>}
      </div>
      <p className="app-suave app-nota">O app só fala com as Releases do Runas-Tome no GitHub, e só para isso. Com a caixa desmarcada, ele só procura quando você clica.</p>
    </>}
  </section>
}

/** O aviso da barra de status do editor: aparece só quando há versão nova (ou o download dela). */
export function AvisoAtualizacao({ estado, atualizar }: { estado: EstadoAtualizacao; atualizar: () => void }) {
  if (!estado.disponivel) return null
  const pct = porcento(estado.progresso)
  if (estado.fase === "baixando") return <span className="app-aviso-versao" role="status">Baixando a {estado.disponivel.versao}{pct !== null && ` · ${pct}%`}</span>
  if (estado.fase === "instalando") return <span className="app-aviso-versao" role="status">Instalando a {estado.disponivel.versao}…</span>
  return <button type="button" className="app-aviso-versao" onClick={atualizar}>
    <span className="app-ponto" aria-hidden="true" />Versão {estado.disponivel.versao} disponível · Atualizar
  </button>
}
