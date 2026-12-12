# Runas-Tome

Editor de documentos e livros direto nas páginas, como o Word, gratuito, offline e integrado ao
[Runas-Codex](https://github.com/Player07x/Runas-Codex): links automáticos, wiki e fichas de RPG dentro do livro.

**Estado:** versão 0.6. O editor nas páginas já abre os capítulos dentro do Runas-Codex, e o app Runas-Tome sozinho
abre e salva livros `.tom` no Linux e no Windows (instaladores em cada Release), com a logo nova e atualização pelo
próprio app. Exportar, o celular e o resto do editor vêm nas próximas fases.

## Como vai funcionar

- **Arquivo `.tom`**: o texto em Markdown, a formatação, as imagens e as fontes num arquivo só.
- **No cofre do Codex**, cada capítulo é um `.md` (Markdown básico, que o Obsidian abre) mais um arquivo auxiliar com
  a formatação. Editar o `.md` em outro app mantém a formatação do que não mudou.
- **Páginas de verdade**: o Tome compõe as linhas e as páginas, e o PDF sai com as mesmas quebras da tela.
- Base de edição [ProseMirror](https://prosemirror.net/) e medição com o
  [Pretext](https://github.com/chenglou/pretext), os dois MIT.

## Pastas

- `packages/tome`: o pacote `@runas/tome`, que o Codex e o app Runas-Tome instalam.
- `apps/desktop`: o app Runas-Tome sozinho no PC (Electron), que abre e salva `.tom` ([como é montado](docs/app.md)).
- `provas`: as provas técnicas da fase 0 ([resultados](docs/fase-0.md)).
- `docs`: [lançamentos](docs/lancamentos.md) e notas de cada versão.

## Desenvolver

Node 24.

```bash
npm ci
npm run typecheck
npm test
npm run pacote
npm run app        # o app sozinho em desenvolvimento
```

As regras para quem programa aqui estão no [AGENTS.md](AGENTS.md).

## Licença

MIT.
