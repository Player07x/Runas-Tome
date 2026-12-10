/**
 * Prova 3: edita o .md "por fora" em 100 blocos sorteados (troca, acrescenta e apaga palavras, apaga, insere e move
 * blocos) e confere que só os blocos mexidos perdem formatação. Usa os livros do cofre se `npm run dados` já rodou;
 * senão, o texto de teste.
 */
import { describe, expect, it } from "vitest"
import { blocos, frontmatter, type Bloco } from "./texto"
import { TEXTO_TESTE } from "./texto-teste"
import { citar, criarAuxiliar, hash, reancorar, textosDoMd, type Trecho } from "./auxiliar"

// glob devolve vazio quando o arquivo não existe (os livros ficam fora do git)
const dados = Object.values(import.meta.glob<{ arquivo: string; md: string }[]>("../dados/livros.json", { eager: true, import: "default" }))[0]
const arquivos = dados ?? [{ arquivo: "teste.md", md: TEXTO_TESTE }]

function sorteio(semente: number) {
  let s = semente >>> 0
  const r = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  return { r, int: (n: number) => Math.floor(r() * n), um: <T>(xs: T[]) => xs[Math.floor(r() * xs.length)] }
}

const montar = (md: string, bs: Bloco[]): string => {
  const fm = frontmatter(md)
  return (fm ? `---\n${fm}\n---\n` : "") + bs.map(b => b.md).join("\n\n") + "\n"
}

type Edicao = "trocar palavra" | "acrescentar frase" | "apagar palavra" | "apagar bloco" | "inserir bloco" | "mover bloco"
const EDICOES: Edicao[] = ["trocar palavra", "acrescentar frase", "apagar palavra", "apagar bloco", "inserir bloco", "mover bloco"]
const PALAVRA = /\p{L}{3,}/gu
/** 20 sorteios rodam em ~1 s; a prova foi feita também com 300 (quase 200 mil blocos), com o mesmo resultado. */
const SORTEIOS = 20

function formatar(rng: ReturnType<typeof sorteio>) {
  return (texto: string) => {
    const palavras = [...texto.matchAll(/\S+/g)]
    const trechos: Trecho[] = []
    if (palavras.length >= 3 && rng.r() < 0.7) {
      for (let k = 1 + rng.int(3); k > 0; k--) {
        const a = rng.int(palavras.length), b = Math.min(palavras.length - 1, a + rng.int(4))
        const ini = palavras[a].index!, fim = palavras[b].index! + palavras[b][0].length
        if (!trechos.some(t => ini < t.pos + t.exato.length && t.pos < fim)) trechos.push(citar(texto, ini, fim, { cor: rng.um(["ouro", "coral", "índigo"]) }))
      }
    }
    return { estilo: rng.um(["Corpo", "Citação", "Abertura"]), ...(trechos.length ? { trechos } : {}) }
  }
}

describe("prova 3: auxiliar", () => {
  it("a leitura dos blocos é estável quando o .md é remontado sem mudanças", () => {
    for (const a of arquivos) expect(textosDoMd(montar(a.md, blocos(a.md)))).toEqual(textosDoMd(a.md))
  })

  it("casos pequenos: trecho editado por dentro, parágrafo que ganhou frase, bloco apagado ao lado de um editado", () => {
    const md = "# Forja\n\nO escudo de bronze brilha na forja do anão.\n\nPsicologia: Muito Difícil -6.\n\nRúnico: Muito Difícil -6.\n\nQuímica: Muito Difícil -6.\n"
    const aux = criarAuxiliar(md, (t, i) => i === 1 ? { estilo: "Abertura", trechos: [citar(t, 2, 18, { cor: "ouro" })] } : { estilo: `E${i}` })
    expect(aux.blocos[1].trechos![0].exato).toBe("escudo de bronze")
    const ed = md.replace("escudo de bronze", "escudo grande de bronze").replace("Psicologia: Muito Difícil -6.", "Psicologia: Muito Difícil -6. Uma frase nova.")
      .replace("Rúnico: Muito Difícil -6.\n\n", "").replace("Química", "Alquimia")
    const r = reancorar(aux, ed)
    const est = r.aux.blocos.map(b => b.estilo ?? "-")
    expect(r.aux.blocos[1].trechos![0].exato).toBe("escudo grande de bronze")
    expect(est).toEqual(["E0", "Abertura", "E2", "-"]) // Química virou Alquimia: empata com Rúnico, apagado; ninguém herda
    expect(r.perdas.map(p => p.bloco)).toEqual(["b4", "b5"])
  })

  it("100 blocos editados por fora: só os mexidos perdem formatação", { timeout: 120_000 }, () => {
    const total = {
      rodadas: 0, blocos: 0, trechos: 0,
      perdasIntocados: 0, erradosLugar: 0, auxForaDoMd: 0,
      tocados: 0, tocadosSemPar: 0, trechosTocados: 0, perdidosTocados: 0,
      apagados: 0, apagadosOk: 0, gemeosApagados: 0, gemeosIntocados: 0, ms: 0,
    }
    const falhas: string[] = []
    const porEdicao = Object.fromEntries(EDICOES.map(e => [e, 0])) as Record<Edicao, number>
    for (let semente = 1; semente <= SORTEIOS; semente++) {
      const rng = sorteio(semente)
      const docs = arquivos.map(a => {
        const bs = blocos(a.md)
        return { a, bs, aux: criarAuxiliar(montar(a.md, bs), formatar(rng)) }
      })
      // sorteia 100 blocos de texto entre todos os arquivos
      const candidatos = docs.flatMap((d, di) => d.bs.map((b, bi) => ({ di, bi, b }))).filter(x => x.b.tipo !== "tabela" && x.b.tipo !== "codigo" && (x.b.texto.match(PALAVRA)?.length ?? 0) >= 3)
      const escolhidos = new Map<string, Edicao>()
      while (escolhidos.size < Math.min(100, candidatos.length)) { const c = rng.um(candidatos); escolhidos.set(`${c.di}:${c.bi}`, rng.um(EDICOES)) }
      for (const [di, d] of docs.entries()) {
        const tocados = new Set<number>(), apagados = new Set<number>()
        let bs: (Bloco & { orig: number })[] = d.bs.map((b, i) => ({ ...b, orig: i }))
        for (const [chave, ed] of escolhidos) {
          const [x, y] = chave.split(":").map(Number)
          if (x !== di) continue
          porEdicao[ed]++
          const k = bs.findIndex(b => b.orig === y)
          if (k < 0) continue
          const b = bs[k], ws = [...b.md.matchAll(PALAVRA)]
          if (ed === "trocar palavra" && ws.length) { const w = rng.um(ws); bs[k] = { ...b, md: b.md.slice(0, w.index) + "Xilofone" + b.md.slice(w.index! + w[0].length) }; tocados.add(y) }
          if (ed === "acrescentar frase") { bs[k] = { ...b, md: b.md.replace(/\s*$/, "") + " Uma frase nova entrou aqui." }; tocados.add(y) }
          if (ed === "apagar palavra" && ws.length) { const w = rng.um(ws); bs[k] = { ...b, md: b.md.slice(0, w.index) + b.md.slice(w.index! + w[0].length).replace(/^ /, "") }; tocados.add(y) }
          if (ed === "apagar bloco") { bs.splice(k, 1); apagados.add(y) }
          if (ed === "inserir bloco") bs.splice(k + 1, 0, { tipo: "paragrafo", md: "Um parágrafo novo, escrito no Obsidian.", runs: [], texto: "", orig: -1 })
          if (ed === "mover bloco") { const [m] = bs.splice(k, 1); bs.splice(rng.int(bs.length + 1), 0, m) }
        }
        const novoMd = montar(d.a.md, bs)
        const t0 = performance.now()
        const r = reancorar(d.aux, novoMd)
        total.ms += performance.now() - t0
        const textos = textosDoMd(novoMd)
        // o auxiliar novo descreve exatamente o .md novo, bloco a bloco
        if (r.aux.blocos.length !== textos.length || r.aux.blocos.some((b, j) => b.hash !== hash(textos[j]))) total.auxForaDoMd++
        total.rodadas++
        total.blocos += d.aux.blocos.length
        const porId = new Map(r.aux.blocos.map((b, j) => [b.id, { b, texto: textos[j] }]))
        // blocos com um gêmeo de texto idêntico no mesmo arquivo: se um dos dois some, não há como saber qual foi
        const vezes = new Map<string, number>()
        for (const b of d.bs) vezes.set(b.texto, (vezes.get(b.texto) ?? 0) + 1)
        d.aux.blocos.forEach((velho, i) => {
          total.trechos += velho.trechos?.length ?? 0
          const novo = porId.get(velho.id), gemeo = (vezes.get(d.bs[i].texto) ?? 0) > 1
          const onde = `${d.a.arquivo} ${velho.id} ${JSON.stringify(d.bs[i].texto.slice(0, 50))}`
          if (apagados.has(i)) {
            total.apagados++
            if (!novo) total.apagadosOk++
            else if (gemeo) total.gemeosApagados++
            else falhas.push(`apagado, mas a formatação foi para ${JSON.stringify(novo.texto.slice(0, 50))}: ${onde}`)
            return
          }
          const n = velho.trechos?.length ?? 0, ficou = novo?.b.trechos?.length ?? 0
          for (const t of novo?.b.trechos ?? []) if (novo!.texto.slice(t.pos, t.pos + t.exato.length) !== t.exato) total.erradosLugar++
          if (tocados.has(i)) { total.tocados++; if (!novo) total.tocadosSemPar++; total.trechosTocados += n; total.perdidosTocados += n - ficou; return }
          const perdeu = !novo || novo.b.estilo !== velho.estilo ? 1 + n : n - ficou
          if (!perdeu) return
          if (gemeo) { total.gemeosIntocados++; return }
          total.perdasIntocados += perdeu
          falhas.push(`intocado perdeu ${perdeu} (${novo ? `${ficou}/${n} trechos` : "sumiu"}): ${onde}`)
        })
      }
    }
    console.log(`Prova 3 (${arquivos.length} arquivos, ${SORTEIOS} sorteios de 100 blocos):`, JSON.stringify({ ...total, ms: Math.round(total.ms) }), JSON.stringify(porEdicao))
    if (falhas.length) console.log(falhas.slice(0, 20).join("\n"))
    expect(total.perdasIntocados).toBe(0)
    expect(total.erradosLugar).toBe(0)
    expect(total.auxForaDoMd).toBe(0)
    expect(total.apagadosOk + total.gemeosApagados).toBe(total.apagados)
    expect(falhas).toEqual([])
  })
})
