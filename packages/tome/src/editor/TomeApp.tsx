import { VERSAO } from "../versao"

/** Quem abre o Tome: o Runas-Codex (o cofre fornece os arquivos e os links) ou o app Runas-Tome sozinho (um .tom). */
export type Anfitriao = "codex" | "sozinho"

export type TomeAppProps = { anfitriao: Anfitriao }

const NOME_DO_ANFITRIAO: Record<Anfitriao, string> = { codex: "Runas-Codex", sozinho: "app Runas-Tome" }

/**
 * A área de trabalho do Tome, sem título próprio: o título da tela é de quem abre o Tome. Na versão 0.1 ela só mostra
 * que o pacote chegou ao app; o editor direto nas páginas entra nas fases 3 e 4. As cores vêm das variáveis de quem
 * abre (no Codex, as do visual Órbita), com um padrão claro para quando não houver nenhuma.
 */
export function TomeApp({ anfitriao }: TomeAppProps) {
  return (
    <section className="runas-tome" aria-labelledby="runas-tome-estado">
      <div className="runas-tome-folha" aria-hidden="true">
        <span />
        <span />
        <span />
        <span className="curta" />
      </div>
      <div className="runas-tome-texto">
        <h2 id="runas-tome-estado">Editor em construção</h2>
        <p>Aqui vai abrir o editor de documentos e livros direto nas páginas, como no Word.</p>
        <dl>
          <div>
            <dt>Versão do Tome</dt>
            <dd>{VERSAO}</dd>
          </div>
          <div>
            <dt>Aberto no</dt>
            <dd>{NOME_DO_ANFITRIAO[anfitriao]}</dd>
          </div>
        </dl>
      </div>
    </section>
  )
}
