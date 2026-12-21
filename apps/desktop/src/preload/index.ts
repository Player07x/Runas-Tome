import { contextBridge, ipcRenderer } from "electron"
import { IPC, type PonteTome } from "../compartilhado/ipc"

// A janela só vê estas funções: nada de caminhos livres, nada de Node.
const ponte: PonteTome = {
  versao: () => ipcRenderer.invoke(IPC.versao),
  inicial: () => ipcRenderer.invoke(IPC.inicial),
  abrir: aqui => ipcRenderer.invoke(IPC.abrir, aqui),
  abrirRecente: (caminho, aqui) => ipcRenderer.invoke(IPC.abrirRecente, caminho, aqui),
  recentes: () => ipcRenderer.invoke(IPC.recentes),
  esquecerRecente: caminho => ipcRenderer.invoke(IPC.esquecerRecente, caminho),
  gravar: (bytes, como, nome) => ipcRenderer.invoke(IPC.gravar, bytes, como, nome),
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
