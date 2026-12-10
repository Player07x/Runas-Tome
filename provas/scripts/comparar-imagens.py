# Prova 4: compara a página desenhada pelo Electron (tela) com a mesma página do PDF rasterizada a 96 dpi.
# Para cada linha que o compositor mandou desenhar (saida/esperado.json), mede nas duas imagens o centro vertical
# da tinta e onde a tinta começa e termina. O contorno das letras muda de um rasterizador para outro (suavização);
# o lugar das linhas e das palavras não pode mudar.
# Uso: python3 -I scripts/comparar-imagens.py saida/esperado.json 5 saida/tela-5.png saida/pdf-5.png
import json, sys
from PIL import Image

esperado, pagina, tela, pdf = json.load(open(sys.argv[1])), int(sys.argv[2]), sys.argv[3], sys.argv[4]
A = Image.open(tela).convert("L"); B = Image.open(pdf).convert("L").crop((0, 0) + A.size)
pa, pb, (W, H) = A.load(), B.load(), A.size

def medir(px, x0, y0, x1, y1):
    linhas = [sum(255 - px[x, y] for x in range(x0, x1)) for y in range(y0, y1)]
    colunas = [sum(255 - px[x, y] for y in range(y0, y1)) for x in range(x0, x1)]
    total = sum(linhas)
    if total == 0: return None
    cy = y0 + sum(i * v for i, v in enumerate(linhas)) / total
    cheias = [i for i, v in enumerate(colunas) if v > 60]
    return {"cy": cy, "esq": x0 + cheias[0], "dir": x0 + cheias[-1], "tinta": total}

linhas = sorted([e for e in esperado if e["pagina"] == pagina - 1], key=lambda e: e["y"])
dy, de, dd, dt = [], [], [], []
for e in linhas:
    caixa = (max(0, int(e["x"]) - 3), int(e["y"]), min(W, int(e["direita"]) + 6), min(H, int(e["y"] + e["lh"])))
    a, b = medir(pa, *caixa), medir(pb, *caixa)
    if not a or not b: continue
    dy.append(a["cy"] - b["cy"]); de.append(a["esq"] - b["esq"]); dd.append(a["dir"] - b["dir"]); dt.append(a["tinta"] / b["tinta"] - 1)
faixa = lambda xs: [round(min(xs), 2), round(max(xs), 2)]
print(json.dumps({"pagina": pagina, "linhas": len(dy), "centroVertical_px": faixa(dy), "inicioDaTinta_px": faixa(de), "fimDaTinta_px": faixa(dd), "tintaTelaSobrePdf_%": [round(100 * x, 1) for x in faixa(dt)]}))
