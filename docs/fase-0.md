# Fase 0: as quatro provas técnicas

Antes de construir o Tome, quatro provas pequenas testaram as partes de maior risco. O código está em
[`provas/`](../provas/README.md). Rodaram em 09/12/2026 num PC com Linux, no Chromium do navegador e no Electron
44.4.2 do Runas-Codex. O livro de teste é o texto de 47 arquivos de livro do dono repetido 6 vezes, até 297 páginas.
Esse texto fica fora do git; sem ele, as provas usam um texto escrito para o teste.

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

**Falta testar com o dono:** acentos com tecla morta, ortografia e o Gboard no Android.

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

**Falta testar:** o PDF pelo Android.
