# Fase 0: as quatro provas técnicas

Antes de construir o Tome, quatro provas pequenas testaram as partes de maior risco. O código está em
[`provas/`](../provas/README.md). Rodaram em 09/12/2026 num PC com Linux, no Chromium do navegador e no Electron
44.4.2 do Runas-Codex. O livro de teste é o texto de 47 arquivos de livro do dono repetido 6 vezes, até 297 páginas.
Esse texto fica fora do git; sem ele, as provas usam um texto escrito para o teste.
Os testes que dependiam do dono rodaram em 10/12/2026, no PC e num celular Samsung SM-A315G com Android 12, Chrome
158 e Gboard, ligado ao PC por cabo USB. No celular, o livro foi o texto de teste repetido até 280 páginas.

## Prova 1: medir

Medição com o Pretext 1.0.0 contra o navegador, nas fontes livres do Codex, com hífen discreto do `hyphen`.

- 98,9% das linhas quebram igual ao navegador. Com negrito e itálico, 100%; justificado, 100%; simples, 99,7%;
  hifenizado, 97,7%.
- As diferenças são empates: a linha cabe nos dois por menos de 1 px, e cada um quebra num lugar.
- Nenhuma linha pintada pelo Tome passa da coluna mais de 1 px; a que mais passa, passa 0,63 px.

**Decisão:** o Tome decide as quebras e pinta cada linha no lugar. A meta deixou de ser “igual ao navegador” e
passou a ser “a linha cabe na coluna, e a tela e o PDF têm as mesmas quebras”.

## Prova 2: editar nas páginas

ProseMirror num único campo de texto; cada bloco posto no seu lugar da pilha de páginas e cada pedaço de linha num
`<span>` posicionado. A paginação refaz só a partir do bloco editado e para quando os blocos voltam ao lugar.

- 297 páginas, 3.930 parágrafos e títulos, 7.002 linhas.
- Cada tecla leva 2 a 3 ms na mediana; 95% ficam abaixo de 7 ms, e a pior levou 15 ms.
- Abrir leva 0,7 a 1,3 s, porque tudo é composto ao abrir.
- Funcionaram com mouse e teclado: clicar e digitar, Enter, Backspace juntando parágrafos, setas atravessando a
  quebra de página sem perder a coluna, selecionar arrastando entre páginas, digitar sobre a seleção e desfazer tudo
  de volta ao original. Depois de cada teste, as linhas continuaram no lugar, com desvio máximo de 0,01 px.

**Limite:** para a tecla ser rápida, só os blocos perto da tela entram no desenho; os outros ficam escondidos. Por
isso a busca do navegador e o leitor de tela só alcançam o trecho perto da tela. **Decisão:** o Tome tem busca
própria, e a fase 3 testa um jeito de esconder que o leitor de tela ainda alcance (`content-visibility`).

**Com o dono, no PC (Chromium 156):** os acentos com tecla morta saem certos (À, õ, ô…), a palavra errada fica
sublinhada, e as linhas continuam no lugar depois de digitar e apagar.

**Com o dono, no celular:**

- 280 páginas abrem em 2,5 a 2,7 s. Cada tecla leva 6 a 9 ms na mediana; 95% ficam abaixo de 19 ms, pouco mais que
  um quadro de tela (16,7 ms), e a pior levou 43 ms. Depois de digitar e desfazer, as linhas continuam no lugar, e as
  justificadas terminam a até 0,18 px da margem.
- O Gboard funciona. Cada letra, com ou sem acento, chega como texto pronto (`insertText`), sem eventos de
  composição, e a correção do Gboard que troca a palavra inteira também funciona.
- **Problema:** tocar no espaço em branco à direita da última linha de um parágrafo põe o cursor no começo do
  parágrafo, não no fim da linha; tocar no vão entre duas linhas cheias leva à linha de cima. O navegador e o
  ProseMirror dão a mesma posição errada, porque as linhas são `<span>` posicionados. Não conferi se o PC faz o
  mesmo. **Para a fase 3:** o Tome converte o toque e o clique em posição pela geometria das linhas, que ele já
  conhece, sem depender do navegador.
- A ortografia ficou sem resposta: o celular não sublinhou a palavra errada nem no editor nem numa caixa de texto
  comum, então o corretor está desligado no próprio celular (o corretor do sistema é o do Teclado Samsung, e o dono
  digita com o Gboard).
- Uma página de teste mais larga que a tela, com um painel preso no topo, escondia o texto atrás do teclado. No Tome,
  a página precisa caber na largura do celular e nada fixo pode cobrir a linha onde se digita.

## Prova 3: auxiliar

O `.md` editado fora do Tome, em 300 sorteios de 100 parágrafos cada (199.800 parágrafos conferidos): trocar,
acrescentar e apagar palavras, apagar, inserir e mover blocos.

- Nenhum texto mudou, e nenhuma formatação caiu no lugar errado.
- Dos parágrafos mexidos, 1,7% perderam o estilo do parágrafo, e 2,5% dos trechos formatados se perderam.
- Reencontrar tudo leva cerca de 0,3 ms por arquivo.

**Exceção:** parágrafos gêmeos, com texto idêntico. Quando um é apagado por fora, não dá para saber qual foi, e o que
ficou perde a formatação (11 vezes em 300 sorteios). **Decisão:** gêmeos que tinham a mesma formatação ficam com ela;
só gêmeos com formatação diferente perdem, com aviso. Entra na fase 2.

## Prova 4: PDF igual à tela

As mesmas páginas compostas, impressas pelo `printToPDF` do Electron com as opções do Codex, e comparadas linha a
linha com `pdftotext -bbox`.

- 297 páginas em 3,1 s, marcado para leitor de tela e com 852 marcadores pelos títulos.
- As mesmas 297 páginas e 7.002 linhas da tela, com o mesmo texto em cada linha.
- Cada linha começa exatamente onde o Tome mandou (0,00 px), e as justificadas terminam na margem (±0,02 px). O
  Chrome 159 deu o mesmo resultado.
- O Electron 44 imprime o texto de 15 e 17 px 1 px acima da tela; o Chrome 159 não. Nenhuma quebra muda.
- O Chromium arredonda o tamanho da folha em até 0,2 mm (o A5 sai com 420 × 595,92 pt). Conferir na fase 6.

**Com o dono, no celular:** o PDF pelo Chrome 158 do Android (Compartilhar → Imprimir → Salvar como PDF), com 28
páginas.

- As mesmas 28 páginas e 750 linhas da tela, com o mesmo texto em cada linha e as fontes embutidas.
- Cada linha começa onde o Tome mandou (0,00 px), e as justificadas terminam na margem (±0,01 px). Os títulos de
  26 px saem 0,9 px abaixo do lugar, comparados com o texto. Nenhuma quebra muda.
- **Problema:** o Chrome do Android ignora o tamanho de página do livro (`@page`) e imprime no papel escolhido no
  diálogo, A4 por padrão. A página A5 sai no tamanho certo, mas centrada numa folha A4.
- O PDF não sai marcado para leitor de tela e não tem marcadores.
- **Para a fase 6:** no Android, o PDF do livro não pode depender só do imprimir do Chrome.
