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
- **Sem rede na janela** (regra 5): o processo principal cancela todo pedido http(s) e ws(s) da janela, a CSP do
  build não deixa a página buscar nada, as fontes vêm dos pacotes `@fontsource` e o dicionário pt-BR vem em
  `resources/dicionarios`.
- **Atualização** (`src/main/atualizacoes.ts`, regras em `src/compartilhado/atualizacoes.ts`): a única ida à internet,
  feita pelo processo principal, só à API das Releases do Runas-Tome e aos arquivos delas, como no Codex. Uma consulta
  por dia ao abrir (desliga na tela inicial; a escolha fica em `atualizacao.json` no perfil) e a instalação só quando
  o usuário clica. O instalador é conferido pela soma do `<arquivo>.sha256` da mesma Release. Rodando do código-fonte
  ou no smoke, o app não procura.
- **Logo** (`src/compartilhado/logo.ts`): a geometria da logo para a interface (`Logo.tsx`) e para o ícone
  (`build/icon.svg`, conferido por teste). Mudou a logo? Os comandos para gerar o SVG e o PNG de novo estão no começo de
  `scripts/gerar-icone.cjs`.
- **Barra de título** (`src/main/barra.ts`, `src/main/tema-gtk.ts`, `src/renderer/BotoesDaJanela.tsx`): sem a barra do
  sistema, os botões da janela ficam na barra do livro. No Linux a janela não tem moldura e os botões são do app, com
  as imagens que o tema GTK põe em `.titlebar .titlebutton.close` etc. (lidas do `gtk.css` do tema, só dentro da pasta
  dele) e na ordem do `button-layout` do GNOME; no Windows, os do sistema por cima do canto (Window Controls Overlay).
  A escolha "Barra de título do sistema" fica em `janela.json` no perfil e vale ao reabrir. No smoke, o tema do
  sistema não é lido (as capturas saem iguais em qualquer PC).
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
abre, confere a logo, a barra de status, a página de início de cada capítulo, o realce dos links automáticos, abre o
outro capítulo com Alt+Enter e volta com Ctrl + clique com o zoom em 125%. Com
`--write`, digita, insere uma tabela, cola uma imagem e insere uma forma, salva com Ctrl+S e confere no arquivo que o
capítulo editado mudou (com a imagem guardada no livro e a forma no `.md`) e o outro ficou igual, byte a byte. Falha se o app fizer qualquer pedido de rede ou se o Chromium tentar baixar o dicionário. O CI roda os dois
modos no app empacotado, no Linux (Xvfb) e no Windows.
