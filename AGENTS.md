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
