# O formato do Tome

O núcleo (`packages/tome/src/nucleo/`) lê e grava os capítulos. Ele não toca em arquivos: quem abre o Tome passa o
texto e recebe o texto (AGENTS.md, regra 3).

## O capítulo no cofre: `.md` + auxiliar

Cada capítulo é um par:

- **O `.md`**, em Markdown básico do Obsidian. O texto vem sempre dele.
- **O auxiliar**, em `.runas/tome/<id>.json`, com o que o Markdown não guarda: o estilo, o alinhamento, a capitular e
  a quebra antes do parágrafo; o sublinhado, o sobrescrito, o subscrito e a cor e a fonte de um trecho; a largura e a
  mesclagem das células; a volta do texto, o recorte, o giro e o resto da aparência das imagens; o desenho das caixas
  de texto.

A propriedade `tome: <id>` no frontmatter liga o `.md` ao auxiliar. Renomear ou mover o `.md`, em qualquer app, não
desfaz o par. `vincularAuxiliar` põe a propriedade mexendo só nessa linha, e `idDoAuxiliar` a lê.

| Função | O que faz |
| --- | --- |
| `abrirPar(md, aux)` | Abre o capítulo. Sem auxiliar, ou com um estragado, abre só com o `.md`. |
| `salvarPar(doc, fonte, aux)` | Devolve o `.md` e o auxiliar para gravar. Quem grava compara e só grava o que mudou. |
| `gravarCapitulo(doc, par, { idDeOutro })` | O mesmo que `salvarPar`, já com a propriedade `tome` no `.md` e o caminho do auxiliar. É o que o Codex usa para gravar. |
| `caminhoDoAuxiliar(id)` / `idDoCaminho(caminho)` | O caminho do auxiliar no cofre e o caminho de volta para o id. |

### Listas, estilos e tema do documento

O Markdown guarda a estrutura das listas, a numeração e o estado das tarefas. O auxiliar guarda o marcador visual
e, quando necessário, o separador de numeração que o editor deve mostrar. O Markdown pode usar outro separador
para manter duas listas vizinhas distintas.

A chave `tomeEstilos` do auxiliar guarda o catálogo de estilos de parágrafo e de caractere e o tema do documento,
com fontes locais e cores. Parágrafos e trechos guardam apenas o identificador do estilo. Os títulos continuam
sendo títulos do Markdown. Os estilos decorativos e o tema são reaplicados ao reabrir o par ou o capítulo do `.tom`.
A regra dos parágrafos gêmeos também vale para os identificadores de estilo.

### Colunas e quebras

As colunas do documento ficam no tema (`tomeEstilos.tema.colunas`: `{ n, vao, fio }`, com `n` de 1 a 6, `vao` em mm e
`fio` para a linha entre as colunas). Um parágrafo ou título do topo do texto com o atributo `secao` (o mesmo objeto)
abre ali uma seção contínua com essas colunas, que vai até o próximo bloco com `secao`, como a quebra de seção
contínua do Word. Assim uma página pode ter partes com colunas diferentes. O atributo `quebraAntes` (`pagina`,
`coluna` ou `direita`) põe a quebra antes do parágrafo. Os dois ficam só no auxiliar: o `.md` não muda.

Desde a 0.11, o objeto de `secao` também pode ter `comeca` (`pagina` ou `direita`): a seção começa numa página nova
(ou na próxima página ímpar), como a quebra de seção "próxima página" do Word. Uma seção assim pode ter a própria
página em `pagina` (o mesmo objeto de `tema.pagina`, abaixo), que vale até a próxima seção de página nova. Sem `n`,
as colunas continuam as da seção de antes; sem `comeca`, `pagina` é ignorada. Arquivos de antes da 0.11, só com
`{ n, vao, fio }`, continuam abrindo como seções contínuas. Na página de uma seção, `inicio` recomeça a numeração
nesse número (também em 1); sem ele, a numeração continua a de antes, e `primeiraSemCabecalho` não vale.

### Página do documento

`tomeEstilos.tema.pagina` guarda a página do documento; sem ela, a página é a A4 de antes. Todas as chaves são
opcionais:

- `tamanho`: `A4`, `A5`, `Carta`, `6x9` ou `personalizado` (aí com `largura` e `altura` em mm, de 50 a 600);
- `paisagem`: `true` deita a folha;
- `margens`: `{ cima, baixo, esquerda, direita }` em mm, as quatro juntas; com `espelhada`, `esquerda` é a margem
  interna e `direita` a externa, e as páginas pares trocam os lados (e as faixas) como num livro impresso;
- `cabecalho` e `rodape`: `{ esquerda, centro, direita }`, textos de até 120 caracteres com os campos `{pagina}`,
  `{paginas}`, `{capitulo}` e `{livro}`;
- `numeracao`: `arabico`, `romano` ou `romano-maiusculo`; `inicio`: o número da primeira página;
- `primeiraSemCabecalho`: `false` põe o cabeçalho e o rodapé também na primeira página do capítulo.

### Tabelas e células mescladas

A tabela do `.md` é a do Markdown, com a primeira linha como cabeçalho e o alinhamento de cada coluna na linha
`| :--- |`. O auxiliar guarda a mesclagem (`colspan` e `rowspan`) na célula onde ela começa. No `.md`, cada posição
coberta por uma célula mesclada continua lá, vazia, e o texto da mesclada fica na primeira coluna dela: no Obsidian a
tabela aparece sem mesclar, com todo o texto.

Ao abrir, o Tome tira as posições cobertas. Se alguém escreveu numa delas fora do Tome, ou se a tabela mudou e a
mesclagem passaria por cima de texto, a célula volta a ocupar uma posição só: o texto nunca some por causa do
auxiliar.

### Sumário e notas de rodapé

O sumário é o bloco ```` ```table-of-contents ```` (ou ```` ```toc ````) do plugin Automatic Table of Contents, que o
Codex também desenha. O texto de dentro do bloco fica como está; o Tome usa `title:`, `minLevel:` e `maxLevel:`. Sem
`title:`, o título é "Sumário". O Tome lista os títulos do capítulo com a página de cada um.

As notas de rodapé são as do Markdown: a chamada `[^rótulo]` no texto, a definição `[^rótulo]: texto` (o Tome põe as
novas no fim do capítulo) e a nota escrita na chamada, `^[texto]`. Na página, as notas são numeradas na ordem das
chamadas, seja qual for o rótulo, como o Obsidian mostra.

### Referências cruzadas

Uma referência cruzada é o link do Obsidian para um lugar do próprio capítulo, sem apelido: `[[#Título]]` (ou
`[[#Título#Subtítulo]]`) e `[[#^id]]`, para um bloco com âncora (`^id` no fim do bloco). No Obsidian é um link; no
Tome mostra o título do destino, o número da página dele ou os dois. Essa escolha (`mostrar`) fica no auxiliar: o
`.md` não muda quando a página muda. Com apelido (`[[#Título|texto]]`) é um link comum.

Quando o nome do título não serve de alvo (repetido no capítulo, ou com `#`, `|`, `^`, `[` ou `]`), o Tome dá ao
título uma âncora e usa `[[#^id]]`.

### O id e a pasta dos auxiliares

O id tem de 1 a 64 letras sem acento, algarismos, `-` e `_`, porque vira nome de arquivo. Um id novo tem 12 letras e
algarismos sorteados, então dois aparelhos que criam capítulos ao mesmo tempo não escolhem o mesmo.

`.runas/tome/` só tem auxiliares, um por capítulo, sem subpastas. `idDoCaminho` diz o que é auxiliar: uma cópia de
conflito (`<id>.sync-conflict-….json`) ou um arquivo numa subpasta não é. A sincronização do Codex leva só o que é.

Quem copia um capítulo no gerenciador de arquivos copia a propriedade `tome` junto, e os dois `.md` passariam a gravar
o mesmo auxiliar. Por isso `gravarCapitulo` recebe `idDeOutro`: se outro `.md` do cofre já usa o id, a cópia ganha um
id só dela ao salvar, e leva a formatação junto.

Renomear uma nota do cofre reescreve os links dos capítulos (`[[Velha]]` vira `[[Nova]]`), e o texto do bloco muda
quando o link não tem texto próprio. A formatação se reencontra pela citação, então nada se perde, inclusive quando a
nota é renomeada num aparelho e o capítulo é formatado em outro.

### O `.md` não muda à toa

Abrir e salvar sem mexer devolve o mesmo `.md`, byte a byte: o BOM, o CRLF, o frontmatter, os espaços entre os
blocos e o jeito de escrever cada bloco. Ao editar, só os blocos mudados são escritos de novo.

A exceção é o HTML que o Codex escreve no `.md` para o que o Markdown não tem: `<u>`, `<ins>`, `<sup>`, `<sub>`,
`<span style>`, `<span class="capitular">`, `<p align>` e as `<div>` de quebra de página e de coluna. Ao salvar no
Tome, essa formatação vai para o auxiliar, e o bloco fica em Markdown puro. Os outros blocos não mudam.

### Quando o `.md` muda fora do Tome

No Obsidian ou num merge do git, por exemplo. Cada formatação guarda o trecho a que pertence e um pedaço do texto antes
e depois (o seletor de citação das anotações da W3C), e cada bloco guarda o hash do texto e uma assinatura das
palavras: só números, sem o texto. Ao abrir, `abrirPar` reencontra os blocos iguais, os movidos e os editados, e os
trechos dentro deles.

- O texto nunca muda por causa do auxiliar. O que não se acha se perde, e `perdas` diz o quê.
- Bloco apagado: a formatação dele não vai para outro bloco.
- **Parágrafos gêmeos** (texto idêntico): se um some e os dois tinham a mesma formatação, o que ficou fica com ela.
  Se a formatação era diferente, o que ficou perde a dele, e o Tome avisa (`gêmeos com formatação diferente`).

Nos 47 arquivos dos livros, com 20 sorteios de 100 blocos editados por fora (`livros.test.ts`, só local): nenhum bloco
intocado perdeu formatação, nenhuma caiu no lugar errado, e 10 dos 323 blocos editados (3%) perderam o estilo.

### O que o Markdown não guarda como está

O núcleo escreve qualquer documento em Markdown e lê de volta o mesmo texto (`markdown.test.ts` sorteia 2.000
documentos por teste). Estes casos não voltam iguais:

- Parágrafo vazio: o Markdown não guarda.
- Espaços no começo ou no fim de um trecho formatado saem para fora da formatação.
- Quebra de linha dentro de título ou de célula de tabela vira `<br>`.
- Numa célula de tabela, `\` logo antes de `|` dentro de código ou de link do cofre não tem como ser escrito.
- O texto de `[[alvo|texto]]` não pode ter `[[` ou `]]`, nem terminar em `]`.

### Imagens, formas e caixas de texto

- **Imagem**: no `.md`, o embed do Obsidian, com o texto alternativo, o alinhamento e o tamanho em px
  (`![[mapas/reino.png|Mapa do reino|esquerda|300x200]]`). O arquivo fica no cofre (ou em `imagens/` no `.tom`); o
  Tome não grava arquivos: quem o abre guarda a imagem inserida (`guardarImagem`) e diz onde ela está
  (`resolverImagem`). No auxiliar, como átomo do parágrafo, fica o que o Markdown não tem: `volta` (`linha`,
  `quadrado`, `acima-abaixo`, `atras`, `frente`), `livre` (o lugar fixo na página, em mm a partir do canto da
  folha), `recorte`, `giro`, `espelhar`, `borda`, `sombra`, `filtro`, `mascara` e `camada`.
- **Forma** (retângulos, setas, linhas, balões, separadores): uma imagem SVG embutida no próprio `.md`
  (`![Estrela|centro|120x115](data:image/svg+xml,…)`), que o Obsidian e qualquer leitor de Markdown mostram. O
  auxiliar guarda em `forma` o tipo, as cores e o contorno, para o Tome desenhar de novo quando a forma muda de
  tamanho; sem ele, a forma continua sendo a imagem.
- **Legenda**: um parágrafo comum com o estilo `legenda`, logo depois da imagem ("Figura 1: …"). O Tome renumera as
  legendas do capítulo quando uma imagem entra ou sai.
- **Caixa de texto e balão**: o callout `> [!quadro]` do Obsidian, com o texto dentro. O desenho (largura, altura,
  forma, cauda do balão, fundo, contorno, margem, lado, volta, lugar fixo e camada) fica em `quadro`, nos atributos
  da caixa no auxiliar. No Obsidian, aparece como um callout com o mesmo texto.

## O arquivo `.tom`

O livro inteiro num arquivo compactado (zip), para o app Tome sozinho e para levar um livro para fora do cofre:

```text
mimetype              application/vnd.runas.tome, o primeiro e sem compactar
tome.json             { "formato": "tome/1", "capitulos": [{ "id", "nome" }], … o resto do livro }
capitulos/<id>.md     o mesmo .md do cofre
capitulos/<id>.json   o auxiliar, se houver
imagens/…, fontes/…
```

- Passar do cofre para o `.tom` e de volta não muda nenhum byte do `.md` nem do auxiliar.
- O mesmo livro dá sempre o mesmo `.tom`: a data dos arquivos é fixa, e a ordem também.
- Arquivos e chaves do `tome.json` que esta versão não conhece voltam como estão.
- `lerTom` recusa um zip que passe de 512 MB descompactado ou de 20.000 arquivos, antes de descompactar, e qualquer
  caminho que saia da pasta (`..`, caminho absoluto, `\`, `:`). O `nome` de cada capítulo passa pela mesma regra
  (`caminhoSeguro`), porque o cofre grava o capítulo com esse nome.

## A fusão para a sincronização

Quando o mesmo capítulo muda em dois aparelhos, o Codex funde o `.md` em três vias, como já faz com as notas. Depois,
`fundirAuxiliares(md, base, nosso, deles)` funde os auxiliares sobre o `.md` fundido:

1. Os três auxiliares (a última versão comum, o nosso e o deles) são reancorados no `.md` fundido. Daí em diante os
   três descrevem os mesmos blocos, na mesma ordem.
2. Cada formatação é fundida em três vias. O que só um lado mudou entra. O que os dois mudaram igual entra. O que os
   dois mudaram diferente é conflito: fica o nosso, e `conflitos` diz onde.
   - Atributos do bloco: um por um, então estilo de um lado e alinhamento do outro se somam.
   - Trechos formatados: como conjuntos. Entra o que os dois têm e o que um lado acrescentou; sai o que um lado tirou.
   - Átomos (a volta do texto numa imagem) e células: cada um inteiro.
3. Os ids seguem o nosso lado. Se os dois aparelhos criaram o mesmo id para blocos diferentes, o deles ganha um novo.
