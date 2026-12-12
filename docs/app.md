# O app Runas-Tome sozinho

O Tome fora do Codex, para quem não usa um cofre: abre e salva livros `.tom`. Mora em `apps/desktop` (Electron, Linux
e Windows); o Android vem na segunda parte da fase 8.

## Como é montado

- **O pacote pelo código-fonte**: o app usa `packages/tome/src` direto (apelidos no `electron.vite.config.ts`). O que
  sai no app é o que está na branch, sem esperar uma Release.
- **Processo principal** (`src/main`): janelas, diálogos, leitura e gravação dos arquivos, recentes, corretor. A
  janela nunca escolhe um caminho: só abre o que veio do diálogo, da linha de comando ou da lista de recentes, e só
  grava no arquivo da própria janela (ou onde o diálogo de salvar mandar).
- **Gravação segura**: um temporário na mesma pasta, gravado até o disco, e a troca de uma vez; no Windows, tenta de
  novo enquanto outro programa lê o arquivo.
- **Janela** (`src/renderer`): a lista de capítulos e o `TomeApp`. Trocar de capítulo guarda o texto na memória;
  Salvar grava o livro inteiro (`escreverTom`).
- **Sem rede** (regra 5): o processo principal cancela todo pedido http(s) e ws(s), a CSP do build não deixa a página
  buscar nada, as fontes vêm dos pacotes `@fontsource` e o dicionário pt-BR vem em `resources/dicionarios`.
- **Mesma versão do pacote**: `apps/desktop/package.json` e `packages/tome/package.json` andam juntos (um teste
  confere).

## Comandos

```bash
npm run app                       # o app em desenvolvimento (Vite + Electron)
npm run build -w @runas/tome-app  # só o build
npm test -w @runas/tome-app
npm run smoke -w @runas/tome-app  # build e smoke só de leitura
npm run dist:linux -w @runas/tome-app   # .deb e AppImage em apps/desktop/release
npm run dist:win -w @runas/tome-app     # instalador .exe (no Windows)
```

## O smoke

`runas-tome --smoke [--write] [--shot=<arquivo.png>]` cria um livro de teste com dois capítulos numa pasta temporária,
abre, confere a lista de capítulos e o realce dos links automáticos e abre o outro capítulo com Alt+Enter. Com
`--write`, digita e salva com Ctrl+S, e confere no arquivo que o capítulo editado mudou e o outro ficou igual, byte a
byte. Falha se o app fizer qualquer pedido de rede ou se o Chromium tentar baixar o dicionário. O CI roda os dois
modos no app empacotado, no Linux (Xvfb) e no Windows.
