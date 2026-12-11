import { expect, it } from "vitest"
import { lerMarkdown } from "../nucleo/markdown/ler"
import { DocumentoDaVista } from "./documento"

it("agrupa o documento apenas na vista e preserva o esquema e as marcas do núcleo", () => {
  const md = Array.from({ length: 70 }, (_, i) => `Trecho **forte** número ${i} com [descrição](#alvo).`).join("\n\n")
  const original = lerMarkdown(md).doc
  const adaptador = new DocumentoDaVista()
  const daVista = adaptador.abrir(original)
  const projecao = adaptador.projetar(daVista)
  expect(daVista.childCount).toBe(3)
  expect(projecao.doc.eq(original)).toBe(true)
  const local = projecao.localizar(original.child(34))!
  expect(daVista.nodeAt(local.offset)).toBe(local.no)
  expect(adaptador.origem(local.no)).toBe(original.child(34))
})
