# Provas da fase 0

As quatro provas técnicas que decidiram o caminho do Tome. Os resultados estão em [`docs/fase-0.md`](../docs/fase-0.md).
Este código é de prova: o Tome de verdade fica em `packages/tome`, e o que servir daqui é reescrito lá.

## Texto de teste

As provas medem melhor com livros de verdade. `npm run dados` copia os `.md` da pasta `Livros/` de um cofre para
`provas/dados/livros.json`, que fica fora do git:

```bash
COFRE=/caminho/do/cofre npm run dados -w @runas/tome-provas
```

Sem esse arquivo, as provas usam o texto de `src/texto-teste.ts`, escrito para o teste.

## Rodar

```bash
npm run dev -w @runas/tome-provas
```

Abre o servidor em http://127.0.0.1:5310:

- `medir.html` (Prova 1): o Pretext contra o navegador, linha por linha, nas fontes do Codex.
- `editar.html` (Prova 2): o editor nas páginas com o livro de teste de cerca de 300 páginas; os números ficam em
  `window.prova2.resultado`.
- `imprimir.html` (Prova 4): as mesmas páginas compostas, prontas para imprimir.

A Prova 3 é um teste: `npm test -w @runas/tome-provas`.

## PDF (Prova 4)

Usa o Electron já instalado no Runas-Codex, sem instalar outro (o pacote do Electron tem script de instalação).
`CODEX` é a pasta do repositório do Codex; o servidor das provas precisa estar aberto.

```bash
cd provas
$CODEX/node_modules/electron/dist/electron scripts/pdf-electron.mjs
node scripts/comparar-pdf.mjs saida/prova4-electron.pdf saida/esperado.json
$CODEX/node_modules/electron/dist/electron scripts/tela-electron.mjs 1 5 150
mutool draw -r 96 -o saida/pdf-5.png saida/prova4-electron.pdf 5
python3 -I scripts/comparar-imagens.py saida/esperado.json 5 saida/tela-5.png saida/pdf-5.png
```

`comparar-pdf.mjs` precisa do `pdftotext` (Poppler); `comparar-imagens.py`, do Pillow. Tudo o que sai fica em
`provas/saida/`, fora do git, porque tem o texto dos livros.

## Motor de páginas (Fase 3)

- `editar.html?lotes` usa o livro sintético de 300 páginas, agrupa os blocos na vista do ProseMirror
  e aplica `content-visibility: auto`. `window.prova2.resultado` tem as medidas da digitação.
- `paginas.html` mede a composição, a pintura e a edição no motor do pacote.
  Os números aparecem em `window.resultadoPaginas`.
- `paginas.html?local` lê `provas/dados/valknut.json` se houver uma entrada preparada no computador.
  O arquivo tem o título, as seções em Markdown e, quando disponíveis, as opções do modelo e as medidas
  das imagens. O texto e os anexos privados ficam no diretório ignorado.

## Editor paginado (Fase 4)

- `editor.html` abre o editor, com um documento sintético para verificar as ferramentas sem usar livros do cofre.
- `editor.html?medicao&cadencia` usa o livro sintético de 300 páginas e mede 60 edições por posição,
  uma a cada 90 ms, no início, na divisa do primeiro grupo, no meio e no fim. A saída
  `window.provaEditor.digitacao` traz o p95 síncrono e o p95 até o próximo quadro.
