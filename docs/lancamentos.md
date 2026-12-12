# Lançamentos do Tome

O Runas-Codex e o app Runas-Tome instalam o pacote `@runas/tome` pela Release do GitHub. Não há conta, senha nem
registro de pacotes no meio: o `package-lock.json` de quem instala guarda o endereço do arquivo e o hash dele.

## Números de versão

- `0.x`: antes da v1. Cada Release sai como pré-lançamento.
- Depois da 1.0.0, versão semântica: mudar ou tirar algo que `src/index.ts` exporta é versão maior; recurso novo é
  versão menor; correção é a última casa.
- O número sempre cresce, e a tag só é criada na `main`.

## Publicar uma versão

1. Num branch, mude a versão em `packages/tome/package.json`, em `packages/tome/src/versao.ts` e em
   `apps/desktop/package.json` (os testes conferem que são iguais) e escreva as notas em `docs/versoes/X.Y.Z.md`, com as seções **Pronto para testar**, **Em
   construção** e **Problemas conhecidos**.
2. `npm run pacote` precisa passar. Abra o PR; com o CI verde, ele é mesclado como diz o `AGENTS.md`.
3. Na `main` atualizada: `git tag vX.Y.Z && git push origin vX.Y.Z`.
4. O workflow **Release** confere que a tag é a versão do pacote e está na `main`, roda os testes, monta o pacote e
   publica a Release com o `.tgz`, o `.sha256` e as notas, já com o endereço e o hash para o Codex. Depois, dois jobs
   geram os instaladores do app sozinho (`.deb` e AppImage no Linux, `.exe` no Windows), rodam o smoke neles e os
   anexam à mesma Release, cada um com o seu `.sha256`.

O pacote sai idêntico em qualquer máquina (o npm grava datas fixas no `.tgz`), então o SHA-256 da Release confere
com o de um `npm run pacote` local do mesmo commit.

## Levar a versão para o Codex

Num branch do Runas-Codex, troque o endereço em `app/package.json` e rode `npm install`:

```json
"@runas/tome": "https://github.com/Player07x/Runas-Tome/releases/download/vX.Y.Z/runas-tome-X.Y.Z.tgz"
```

O `package-lock.json` passa a guardar o hash do arquivo. O PR no Codex diz qual versão do Tome entra e o que muda.

## Nunca troque o arquivo de uma Release publicada

Se o arquivo mudar, o `npm ci` do Codex falha, porque o hash não confere mais. Para corrigir uma versão publicada,
publique a próxima.
