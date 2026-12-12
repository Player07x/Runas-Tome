import type { Session } from "electron"

/**
 * O app não usa a rede (regra 5 do AGENTS.md): todo pedido http(s) ou ws(s) é cancelado. Em desenvolvimento, só o
 * servidor do Vite passa. O smoke exige zero pedidos.
 */
export function pedidoPermitido(endereco: string, servidorDev: string | undefined): boolean {
  let url: URL
  try { url = new URL(endereco) } catch { return false }
  if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return true
  if (!servidorDev) return false
  const dev = new URL(servidorDev)
  return url.hostname === dev.hostname && url.port === dev.port
}

export class BloqueioDeRede {
  readonly bloqueados: string[] = []

  constructor(private servidorDev = process.env.ELECTRON_RENDERER_URL) {}

  ligar(sessao: Session): void {
    sessao.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (detalhes, responder) => {
      const permitido = pedidoPermitido(detalhes.url, this.servidorDev)
      if (!permitido) this.bloqueados.push(detalhes.url)
      responder({ cancel: !permitido })
    })
  }
}
