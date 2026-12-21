# Regras do Runas-Tome para agentes de código

Este arquivo vale para qualquer agente (Codex, Claude Code…) que trabalhe neste repositório. As regras seguem as do
[Runas-Codex](https://github.com/Player07x/Runas-Codex/blob/main/AGENTS.md), com o que muda num repositório que
publica um pacote.

## O projeto

Runas-Tome: editor de documentos e livros **direto nas páginas**, como o Word, gratuito e **offline**. Roda dentro do
Runas-Codex e como app sozinho (Linux, Windows e Android). React 19 + TypeScript + Vite; base de edição ProseMirror
(MIT), medição de texto com o Pretext (MIT) e motor de páginas próprio.

Decisões já tomadas (não as contrarie sem dizer por quê no PR):

- **Formato `.tom`**: arquivo compactado com o texto em Markdown, a formatação, as imagens e as fontes.
- **No cofre do Codex, cada capítulo é um par**: o `.md` (Markdown básico, que o Obsidian abre) e um auxiliar em
  `.runas/tome/<id>.json` com o que o Markdown não guarda, ligados pela propriedade `tome` do `.md`. Sem o auxiliar,
  o `.md` abre como texto. A formatação se prende ao texto por citação (seletor de citação do W3C), para sobreviver à
  edição do `.md` fora do Tome.
- **O Tome decide as quebras de linha e de página** (compositor próprio) e pinta cada linha no lugar; a tela e o PDF
  usam as mesmas quebras. A meta não é quebrar igual ao navegador.
- **Um pacote, `@runas/tome`**, que o Codex e o app sozinho instalam pela Release do GitHub (não vai para o npm).
- O app sozinho tem links automáticos dentro do próprio documento e não sincroniza na v1 (quem sincroniza é o Codex).

Os números da fase 0, que sustentam essas decisões, estão em [`docs/fase-0.md`](docs/fase-0.md).
O formato do capítulo (`.md` + auxiliar), do `.tom` e da fusão está em [`docs/formato.md`](docs/formato.md).

## Ambiente e comandos

- Node 24. `npm ci` na raiz instala os workspaces: `packages/tome` (o pacote), `apps/desktop` (o app sozinho no PC,
  [docs/app.md](docs/app.md)) e `provas` (as provas da fase 0).
- Antes de abrir o PR, tudo isto precisa passar:

  ```bash
  npm run typecheck
  npm test
  npm run pacote
  ```

- `npm run pacote` monta o pacote como a Release publica (`pacote/runas-tome-X.Y.Z.tgz`, o SHA-256 e as notas) e
  falha se entrar nele algo além de `dist/`, `package.json`, `README.md` e `LICENSE`.

## Regras de arquitetura (não quebre)

1. **Pastas com fronteiras** dentro de `packages/tome/src/` (o teste `fronteiras.test.ts` cobra):
   - `nucleo/`: TypeScript puro, sem DOM e sem React (documento, `.tom`, par `.md` + auxiliar, âncoras, fusão). Roda
     no Node, no navegador e na sincronização do Codex.
   - `paginas/`: medir, compor e paginar. Usa o DOM (canvas), não o React nem o editor.
   - `editor/`: o editor em React e ProseMirror, as telas e os painéis.
   - `exportar/`: PDF, DOCX e os outros formatos, a partir das páginas compostas, sem o editor.

   Testes `*.test.ts` ao lado do código.
2. **A interface pública é o que `src/index.ts` exporta.** Mudar ou tirar algo de lá quebra o Codex e pede versão
   maior. O React vem de quem abre o Tome (`peerDependencies`), nunca de dentro do pacote. O CSS sai à parte, em
   `@runas/tome/estilo.css`.
3. **O Tome não toca em arquivos sozinho.** Quem abre o Tome (o cofre do Codex ou o app sozinho) fornece ler, gravar
   e os links. Nada de `fs`, Electron ou Capacitor dentro do pacote.
4. **O texto nunca muda por causa do auxiliar.** Se uma formatação não for reencontrada, ela se perde com aviso; o
   texto do `.md` fica como está.
5. **Nenhuma chamada de rede.** Nem fontes, nem imagens, nem verificação de nada. Tudo vem do pacote ou do cofre.
6. **Dependências:** versão exata (`--save-exact`), publicada há **mais de duas semanas**, sem script de instalação
   novo (só os de `allowScripts` no `package.json` da raiz). Prefira o que o Codex já usa, na mesma versão. Explique
   cada dependência nova no PR. As dependências de `packages/tome` entram no `package-lock.json` do Codex: cada uma
   pesa nos dois repositórios.
7. **Interface em português (pt-BR)**, com as cores de quem abre o Tome: no Codex, as variáveis do visual Órbita
   (`--panel`, `--text`, `--muted`, `--line`…), sempre com um valor padrão para o app sozinho. CSS só dentro de
   `.runas-tome`.
8. **UX/UI e acessibilidade são regras de aceite**, como no Codex: WCAG 2.2 AA, teclado e leitor de tela, contraste
   nos temas claro e escuro, reflow em 320 px, alvos de toque de 44 px no celular, redução de movimento.
9. **O texto dos livros do dono é privado.** Os livros do cofre só entram em `provas/dados/` (no `.gitignore`) e
   nunca em commit, issue, PR ou nota de versão. Testes versionados usam texto escrito para o teste.

## Regras de design (obrigatórias)

Vêm da maquete do novo visual, aprovada pelo dono em 21/12/2026. **Toda mudança visual tem de cumpri-las**; um PR
que quebre uma delas não se mescla, mesmo com o CI verde. Se uma regra atrapalhar de verdade, explique no PR e
pergunte ao dono antes de mudar a regra aqui. As medidas são em px CSS, com a interface a 100%.

1. **Só tokens.** Cores, raios, espaços e sombras vêm das variáveis do Órbita (as do Codex, em
   `app/src/styles/tokens.css` de lá), sempre com um valor padrão para o app sozinho. A folha usa `--tome-folha` e
   `--tome-tinta`. Nenhuma cor escrita direto no CSS da interface.
2. **Grade de 4 px.** Toda altura, margem, espaço e posição de painel é múltiplo de 4.
3. **Alturas fixas.** Barra do livro **48**, abas **36**, linha de ferramentas **44**, controle **32** (no toque,
   **44**), cabeçalho de painel **40**, barra de status **28**.
4. **Botão.** Ícone de **16 px** com traço de **1,5**, texto Geist **13 px** peso **500**, espaço de **6 px** entre
   ícone e texto, centro vertical comum e `line-height: 1`. Rótulo e ícone nunca quebram linha.
5. **A linha de ferramentas não quebra.** Cada grupo tem uma prioridade. Quando falta espaço, os grupos de prioridade
   menor vão **inteiros** para o menu "Mais", nunca pela metade.
6. **Abas.** Abas são texto com sublinhado de **2 px** na aba ativa, nunca botões com borda, e alinham à esquerda com
   a primeira ferramenta.
7. **Rótulo e campo.** No inspetor, uma grade de **112 px** para o rótulo e o resto para o campo. A unidade fica
   dentro do campo. O valor herdado aparece esmaecido, com o botão de voltar ao padrão, e nunca como a palavra
   "Padrão".
8. **Painéis.** O de capítulos tem **248 px** e o inspetor **300 px**; os dois podem ir de **200 a 420 px**. Cada
   painel rola sozinho, ocupa a altura toda e recolhe para um trilho de **44 px**.
9. **Folhas centralizadas.** Cada folha fica centralizada na área livre, inclusive quando as larguras são
   diferentes, com pelo menos **24 px** de cada lado. Nada da interface cobre a folha, só os menus.
10. **Estados de todo controle.** Padrão, passar o mouse, foco (anel de **2 px** `--cyan`, afastado **2 px**), ativo
    (fundo `--cyan` a **18%**), desabilitado e carregando, todos num componente comum.
11. **Ícones.** Um conjunto só, em grade de 16 px. Ícone sem texto tem `aria-label` e dica com o atalho.
12. **Contraste.** Texto a **4,5:1** e bordas de controle a **3:1**, nos dois temas, nas três paletas e no contraste
    alto, conferidos em teste.
13. **Alinhamento testado.** Um teste percorre a faixa, o inspetor e a barra de status em **1024×768**, **1366×768** e
    **1920×1080**. Ele falha se um controle tiver mais de uma linha, se os itens de uma mesma linha não dividirem o
    centro vertical (**±1 px**) ou se algo passar da janela.
14. **Capturas no CI.** Cada tela é capturada em **1366×768**, **390×844** e **320 px** de largura, nos temas claro e
    escuro, e comparada com a referência aprovada. Uma diferença exige uma captura nova, aprovada no PR.

As regras 13 e 14 são testes do CI desde a 0.12.0: o app empacotado roda com `--smoke --visual` (código em
`apps/desktop/src/main/visual.ts`), e as referências das capturas ficam em `apps/desktop/capturas/`. Quando o visual
muda de propósito, baixe as capturas novas do artefato `capturas` do CI, troque as referências e mostre a diferença no
PR. A regra 12 (contraste) ainda não tem teste: confira à mão e diga no PR como conferiu.

## Fluxo de trabalho

- **Trabalhe numa cópia própria** (`git worktree add` ou outro clone), nunca na pasta principal do dono.
- Um branch e um PR por fase ou tarefa, a partir da `main` atualizada (nomes como `nucleo/f2-auxiliar`).
- **Nunca** faça push na `main` e nunca use `--force` em branch dos outros.
- **O agente pode mesclar PR** (autorizado pelo dono em 10/12/2026), seu ou de outro agente, quando: todos os checks
  do CI estão verdes, o branch está em dia com a `main` e o PR diz o que ficou sem verificar. Mescle com merge commit
  (`gh pr merge --merge`). Se um check falhar por algo que já falha na `main`, corrija primeiro na `main`, num PR
  próprio; não mescle por cima do vermelho. PR que diz esperar um teste ou uma aprovação do dono só se mescla depois
  que ele disser. O mesmo vale para o PR que o Tome abre no Codex (regras do `AGENTS.md` de lá).
- PR em português: o que mudou, como verificou (comandos e resultados) e **o que ficou sem verificar**.
- Mudança que o Codex precisa ver vira versão nova do pacote e um PR no Codex trocando o endereço
  ([`docs/lancamentos.md`](docs/lancamentos.md)).

## Estilo

- Comentários, mensagens, commits e textos da interface em português, com comentários curtos que explicam o porquê.
- TypeScript estrito; sem `any`.
- Testes descrevem o comportamento em português (`it("reencontra o trecho depois de uma palavra nova", …)`).

## Lançamento de versões

Resumo de [`docs/lancamentos.md`](docs/lancamentos.md): versão no `package.json` e em `src/versao.ts`, notas em
`docs/versoes/X.Y.Z.md`, PR, e depois do merge a tag `vX.Y.Z` na `main`. O workflow **Release** publica o pacote.
Uma Release publicada nunca troca de arquivo: o Codex guarda o hash e a instalação falharia.
