import { contextBridge, ipcRenderer } from "electron"
import { ARGUMENTO_DA_BARRA, IPC, type PonteTome } from "../compartilhado/ipc"
import type { ModoDaBarra } from "../compartilhado/janela"

const modo = process.argv.find(a => a.startsWith(ARGUMENTO_DA_BARRA))?.slice(ARGUMENTO_DA_BARRA.length)

// A janela só vê estas funções: nada de caminhos livres, nada de Node.
const ponte: PonteTome = {
  versao: () => ipcRenderer.invoke(IPC.versao),
  inicial: () => ipcRenderer.invoke(IPC.inicial),
  abrir: aqui => ipcRenderer.invoke(IPC.abrir, aqui),
  abrirRecente: (caminho, aqui) => ipcRenderer.invoke(IPC.abrirRecente, caminho, aqui),
  recentes: () => ipcRenderer.invoke(IPC.recentes),
  esquecerRecente: caminho => ipcRenderer.invoke(IPC.esquecerRecente, caminho),
  gravar: (bytes, como, nome) => ipcRenderer.invoke(IPC.gravar, bytes, como, nome),
  exportar: (bytes, nome, formato) => ipcRenderer.invoke(IPC.exportar, bytes, nome, formato),
  pdf: (nome, perfil) => ipcRenderer.invoke(IPC.pdf, nome, perfil),
  novaJanela: () => ipcRenderer.invoke(IPC.novaJanela),
  fecharLivro: () => ipcRenderer.send(IPC.fecharLivro),
  aoPedirAbrir: fn => { ipcRenderer.on(IPC.abrirPedido, () => fn()) },
  estado: sujo => ipcRenderer.send(IPC.estado, sujo),
  fechar: () => ipcRenderer.send(IPC.fechar),
  aoPedirSalvarEFechar: fn => { ipcRenderer.on(IPC.salvarEFechar, () => fn()) },
  aoPedirMenu: fn => {
    ipcRenderer.on(IPC.menuPedido, (_: unknown, pedido: Parameters<typeof fn>[0]) => { if (!fn(pedido)) ipcRenderer.send(IPC.menuNativo) })
  },
  adicionarPalavra: palavra => ipcRenderer.send(IPC.adicionarPalavra, palavra),
  janela: {
    modo: modo === "propria" || modo === "sobreposta" ? modo : "sistema" satisfies ModoDaBarra,
    estado: () => ipcRenderer.invoke(IPC.barra),
    aoMudar: fn => {
      const ouvir = (_: unknown, barra: Parameters<typeof fn>[0]) => fn(barra)
      ipcRenderer.on(IPC.mudouBarra, ouvir)
      return () => { ipcRenderer.removeListener(IPC.mudouBarra, ouvir) }
    },
    botao: botao => ipcRenderer.send(IPC.botaoDaJanela, botao),
    escolher: barra => ipcRenderer.invoke(IPC.escolherBarra, barra),
    reabrir: () => ipcRenderer.invoke(IPC.reabrir),
  },
  atualizacao: {
    estado: () => ipcRenderer.invoke(IPC.atualizacao),
    procurar: () => ipcRenderer.invoke(IPC.procurarAtualizacao),
    instalar: () => ipcRenderer.invoke(IPC.instalarAtualizacao),
    automatica: ligada => ipcRenderer.invoke(IPC.atualizacaoAutomatica, ligada),
    aoMudar: fn => {
      const ouvir = (_: unknown, estado: Parameters<typeof fn>[0]) => fn(estado)
      ipcRenderer.on(IPC.mudouAtualizacao, ouvir)
      return () => { ipcRenderer.removeListener(IPC.mudouAtualizacao, ouvir) }
    },
  },
}

contextBridge.exposeInMainWorld("tome", ponte)
