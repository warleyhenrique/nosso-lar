"""Gera os recursos de letras e de ícones do app a partir dos pacotes @fontsource da web.

Uso (fora do repositório: um venv com `fonttools` e `brotli`):
    python -I android/tools/fontes.py

- Letras: converte os .woff (latin) em .ttf para `res/font` (o Android não lê woff).
- Ícones: lê a fonte Material Symbols Outlined (eixo FILL), pega o contorno de cada símbolo
  da tabela de `docs/design/tokens.md` e grava um vetor `res/drawable/ms_<símbolo>.xml` (24 dp).
  Os preenchidos (`FILL` 1) vão como `ms_<símbolo>_fill.xml`.
- Escreve o `NOTICE-fontes.md` com versão e SHA-256 de cada origem.
Os arquivos gerados entram no repositório; o script só roda quando os pacotes ou os ícones mudam.
"""

import hashlib
import json
import re
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

RAIZ = Path(__file__).resolve().parents[2]
NODE = RAIZ / "web" / "node_modules"
RES = RAIZ / "android" / "app" / "src" / "main" / "res"

LETRAS = [
    ("nunito", "nunito_700", "nunito-latin-700-normal"),
    ("nunito", "nunito_800", "nunito-latin-800-normal"),
    ("figtree", "figtree_400", "figtree-latin-400-normal"),
    ("figtree", "figtree_600", "figtree-latin-600-normal"),
    ("figtree", "figtree_700", "figtree-latin-700-normal"),
    ("source-code-pro", "source_code_pro_400", "source-code-pro-latin-400-normal"),
]
ICONES = "material-symbols-outlined-latin-fill-normal.woff2"
# Símbolos que só o app usa (a web não tem).
SO_APP = {"drag_indicator", "picture_as_pdf", "image", "offline_pin", "download", "rotate_right", "attach_file", "upload_file", "history"}
# Símbolos que também vão preenchidos (FILL 1).
CHEIOS = {"star", "check_box", "cottage"}

PACOTES = {
    "nunito": "@fontsource/nunito",
    "figtree": "@fontsource/figtree",
    "source-code-pro": "@fontsource/source-code-pro",
    "material": "@fontsource-variable/material-symbols-outlined",
}


def sha(caminho: Path) -> str:
    return hashlib.sha256(caminho.read_bytes()).hexdigest()


def versao(pacote: str) -> str:
    return json.loads((NODE / pacote / "package.json").read_text(encoding="utf-8"))["version"]


def simbolos() -> list[str]:
    """Os símbolos da web (`web/src/icons.tsx`) mais os que só o app usa (`SO_APP`)."""
    achados = set(re.findall(r":\s*'([a-z0-9_]+)',?\s*$", (RAIZ / "web/src/icons.tsx").read_text(encoding="utf-8").split("as const")[0], re.M))
    return sorted(achados | SO_APP)


def converter_letras(notas: list[str]) -> None:
    destino = RES / "font"
    destino.mkdir(parents=True, exist_ok=True)
    for pasta, nome, arquivo in LETRAS:
        origem = NODE / "@fontsource" / pasta / "files" / f"{arquivo}.woff"
        fonte = TTFont(origem)
        fonte.flavor = None
        fonte.save(destino / f"{nome}.ttf")
        notas.append(f"| `{nome}.ttf` | `@fontsource/{pasta}` {versao('@fontsource/' + pasta)} | `files/{arquivo}.woff` | `{sha(origem)}` |")


def glifo_de(fonte: TTFont, simbolo: str) -> str:
    """O glifo de um símbolo: pelo nome, ou pela ligadura de letras (como o navegador faz; ex.: smartphone -> mobile)."""
    if simbolo in fonte.getGlyphOrder():
        return simbolo
    cmap = fonte.getBestCmap()
    letras = [cmap[ord(c)] for c in simbolo]
    for busca in fonte["GSUB"].table.LookupList.Lookup:
        for sub in busca.SubTable:
            sub = getattr(sub, "ExtSubTable", sub)
            for lig in getattr(sub, "ligatures", {}).get(letras[0], []):
                if lig.Component == letras[1:]:
                    return lig.LigGlyph
    raise SystemExit(f"Símbolo sem glifo na fonte: {simbolo}")


def vetor(fonte: TTFont, glifo: str) -> str:
    conjunto = fonte.getGlyphSet()
    caneta = SVGPathPen(conjunto, ntos=lambda n: str(round(n)))
    # Fonte: y para cima, origem na linha de base. Vetor: y para baixo, 960 de altura.
    conjunto[glifo].draw(TransformPen(caneta, (1, 0, 0, -1, 0, 960)))
    return caneta.getCommands()


def gravar_icone(caminho: Path, dados: str) -> None:
    caminho.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:width="24dp"\n'
        '    android:height="24dp"\n'
        '    android:viewportWidth="960"\n'
        '    android:viewportHeight="960">\n'
        '    <path\n'
        '        android:fillColor="#FF000000"\n'
        f'        android:pathData="{dados}" />\n'
        '</vector>\n',
        encoding="utf-8",
        newline="\n",
    )


def converter_icones(notas: list[str]) -> int:
    origem = NODE / "@fontsource-variable" / "material-symbols-outlined" / "files" / ICONES
    fonte = instancer.instantiateVariableFont(TTFont(origem), {"wght": 400, "FILL": 0})
    destino = RES / "drawable"
    destino.mkdir(parents=True, exist_ok=True)
    for antigo in destino.glob("ms_*.xml"):
        antigo.unlink()
    total = 0
    for simbolo in simbolos():
        gravar_icone(destino / f"ms_{simbolo}.xml", vetor(fonte, glifo_de(fonte, simbolo)))
        total += 1
        if simbolo in CHEIOS:
            gravar_icone(destino / f"ms_{simbolo}_fill.xml", vetor(fonte, f"{glifo_de(fonte, simbolo)}.fill"))
            total += 1
    notas.append(f"| `ms_*.xml` ({total} vetores) | `@fontsource-variable/material-symbols-outlined` {versao('@fontsource-variable/material-symbols-outlined')} | `files/{ICONES}` | `{sha(origem)}` |")
    return total


def main() -> None:
    notas: list[str] = []
    converter_letras(notas)
    converter_icones(notas)
    texto = (
        "# Fontes e ícones do app\n\n"
        "Gerados por `android/tools/fontes.py` a partir dos pacotes `@fontsource` da web (licença OFL 1.1; textos em `assets/licenses/`).\n"
        "O SHA-256 é do arquivo de origem em `web/node_modules`. Não edite os arquivos gerados à mão.\n\n"
        "| Arquivo gerado | Pacote e versão | Origem | SHA-256 da origem |\n|---|---|---|---|\n"
        + "\n".join(notas)
        + "\n"
    )
    (RAIZ / "android" / "app" / "NOTICE-fontes.md").write_text(texto, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
