/**
 * Atualização do app (o mesmo caminho do Runas-Codex, ADR 0017 e 0038 de lá): o app consulta as Releases do
 * Runas-Tome no GitHub uma vez por dia (ou quando o usuário pede), e só baixa e instala quando o usuário clica. O
 * arquivo baixado é conferido pela soma SHA-256 publicada ao lado dele na mesma Release (`<arquivo>.sha256`).
 * Nada aqui faz rede: o processo principal busca e passa os dados.
 */
export const REPOSITORIO = "Player07x/Runas-Tome"

export type Anexo = { nome: string; tamanho: number; url: string }
export type Versao = { tag: string; versao: string; prerelease: boolean; url: string; anexos: Anexo[] }
/** Qual instalador serve para este app: o `.exe` (NSIS), o AppImage (troca o próprio arquivo) ou o `.deb`. */
export type Alvo = "windows" | "appimage" | "deb"
export type Encontrada = { atual: string; nova: Versao | null; instalador: Anexo | null; soma: Anexo | null }

/** O que a janela mostra. `disponivel`: versão nova com instalador para este sistema. */
export type EstadoAtualizacao = {
  versao: string
  /** Null onde o app não se atualiza sozinho (rodando do código-fonte ou em outro sistema). */
  alvo: Alvo | null
  automatica: boolean
  fase: "parado" | "procurando" | "baixando" | "instalando"
  disponivel: { versao: string; url: string } | null
  progresso: { recebido: number; total: number } | null
  erro: string
  /** Quando foi a última consulta que deu certo (ms desde 1970), para "Procurado hoje". */
  consultado: number | null
}

type Partes = { nucleo: [number, number, number]; pre: (string | number)[] }

/** Versão no formato do SemVer (`1.2.3`, `v0.6.0-beta.2`); `null` se não for. */
export function lerVersao(valor: string): Partes | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(valor.trim())
  if (!m) return null
  const pre = m[4] ? m[4].split(".").map(p => (/^\d+$/.test(p) ? Number(p) : p)) : []
  return { nucleo: [Number(m[1]), Number(m[2]), Number(m[3])], pre }
}

/** Precedência do SemVer: `0.6.0-beta.1` < `0.6.0` < `0.6.1`. Inválidas ficam por último. */
export function compararVersoes(a: string, b: string): number {
  const x = lerVersao(a), y = lerVersao(b)
  if (!x || !y) return x ? 1 : y ? -1 : 0
  for (let i = 0; i < 3; i++) if (x.nucleo[i] !== y.nucleo[i]) return x.nucleo[i] - y.nucleo[i]
  if (!x.pre.length || !y.pre.length) return x.pre.length ? -1 : y.pre.length ? 1 : 0
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    if (p === q) continue
    if (typeof p === "number" && typeof q === "number") return p - q
    if (typeof p === "number") return -1
    if (typeof q === "number") return 1
    return p < q ? -1 : 1
  }
  return 0
}

const registro = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null

/** A resposta da API de releases do GitHub; ignora rascunhos e tags que não são versão. */
export function lerReleases(json: unknown): Versao[] {
  if (!Array.isArray(json)) return []
  const lista: Versao[] = []
  for (const item of json) {
    if (!registro(item) || item.draft === true || typeof item.tag_name !== "string") continue
    const versao = item.tag_name.replace(/^v/, "")
    if (!lerVersao(versao)) continue
    const anexos = Array.isArray(item.assets) ? item.assets.filter(registro).flatMap(a =>
      typeof a.name === "string" && typeof a.browser_download_url === "string"
        ? [{ nome: a.name, tamanho: typeof a.size === "number" ? a.size : 0, url: a.browser_download_url }] : []) : []
    lista.push({
      tag: item.tag_name, versao, prerelease: item.prerelease === true, anexos,
      url: typeof item.html_url === "string" ? item.html_url : `https://github.com/${REPOSITORIO}/releases/tag/${item.tag_name}`,
    })
  }
  return lista
}

/** O instalador deste sistema numa versão, pelos nomes que o workflow Release gera. */
export function instaladorPara(v: Versao, alvo: Alvo): Anexo | null {
  const padrao = alvo === "windows" ? /^Runas-Tome-Setup-.+\.exe$/ : alvo === "appimage" ? /^Runas-Tome-.+-linux-x86_64\.AppImage$/ : /^Runas-Tome-.+-linux-amd64\.deb$/
  return v.anexos.find(a => padrao.test(a.nome)) ?? null
}

/**
 * A versão mais nova que serve. Enquanto o Tome está na 0.x, toda Release sai marcada como pré-lançamento no GitHub,
 * então quem está na 0.x recebe as marcadas também; de 1.0 em diante, só quem está numa beta recebe betas.
 */
export function escolherVersao(atual: string, versoes: Versao[], alvo: Alvo): Encontrada {
  const partes = lerVersao(atual)
  const aceitaPre = !partes || partes.pre.length > 0 || partes.nucleo[0] === 0
  const nova = versoes.filter(v => aceitaPre || !v.prerelease).sort((a, b) => compararVersoes(b.versao, a.versao))[0] ?? null
  const instalador = nova ? instaladorPara(nova, alvo) : null
  const servida = nova && compararVersoes(nova.versao, atual) > 0 ? nova : null
  return {
    atual, nova: servida, instalador: servida ? instalador : null,
    soma: servida && instalador ? servida.anexos.find(a => a.nome === instalador.nome + ".sha256") ?? null : null,
  }
}

/** A soma do arquivo `.sha256` (`<hash>  <nome>`), se ela for mesmo do arquivo esperado. */
export function somaDoArquivo(texto: string, nome: string): string | null {
  for (const linha of texto.split(/\r?\n/)) {
    const m = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(linha.trim())
    if (m && m[2].trim() === nome) return m[1].toLowerCase()
  }
  return null
}

/** Consulta sozinha: uma vez por dia, contado pela data local (como no Codex). */
export function consultaVencida(ultima: number | null, agora: number): boolean {
  if (ultima === null) return true
  const dia = (ms: number) => new Date(ms).toDateString()
  return dia(ultima) !== dia(agora) || agora < ultima
}
