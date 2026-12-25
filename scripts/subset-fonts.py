"""Split the web fonts into one WOFF2 file per script, so a page downloads only the scripts it shows.

    uv run --no-project --with fonttools==4.60.1 --with brotli==1.1.0 scripts/subset-fonts.py writer <folder of source TTF files>
    uv run --no-project --with fonttools==4.60.1 --with brotli==1.1.0 scripts/subset-fonts.py inter

`writer` reads the full TTF of each Writer face, at the path `WRITER_WEIGHTS` names inside the folder,
and writes `suite/public/drive/fonts/`, `frontend/src/apps/writer/styles/fontFaces.css` and
`scripts/writer-font-coverage.json`, which `subset-fonts.test.mjs` checks the split files against. The full
files were last in the repository at commit f40ff56774, in `suite/public/drive/fonts/`.

`inter` reads the interface font from the installed frappe-ui, and writes `frontend/src/platform/fonts/`.
`vite.config.ts` puts its `inter.css` in place of frappe-ui's own. Run it again when frappe-ui updates Inter.

Every character of a source font lands in one file: the first of `SCRIPTS` that lists it. A browser applies
kerning and places accents only within one file, so the letters of European languages, Vietnamese,
Azerbaijani and pinyin stay together with basic Latin, and every other alphabet's file repeats the
combining marks. The Latin rule comes last, which a browser tries first, so an accent on a Latin letter
does not fetch the others. Cyrillic and Greek letters still lose their kerning with punctuation: one file
for all three nearly doubles what an English page downloads. Inter keeps the characters frappe-ui's own rules use it for.

Writer faces keep the OpenType features a browser applies by itself, and lose the ones only CSS turns
on (small capitals, alternates), which Writer has no control for. Inter keeps them all, because the
interface uses some.
"""

import hashlib
import io
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[1]
WRITER_FONTS = ROOT / "suite/public/drive/fonts"
WRITER_CSS = ROOT / "frontend/src/apps/writer/styles/fontFaces.css"
WRITER_COVERAGE = ROOT / "scripts/writer-font-coverage.json"
INTER_SOURCE = ROOT / "node_modules/frappe-ui/src/fonts/Inter"
INTER_FONTS = ROOT / "frontend/src/platform/fonts"

SCRIPTS = {
    "latin": (
        "0000-017F 018F 01A0-01A1 01AF-01B0 01CD-01DC 01E6-01E7 01F8-01F9 0218-021B 0259 02BB-02BC 02C6 02DA 02DC 0300-036F 1DC4-1DC9 "
        "1E3E-1E3F 1E80-1E85 1E9E 1EA0-1EF9 "
        "2000-200B 2010-2027 202F-205F 20A0-20BF 2122 2191 2193 2212 2215"
    ),
    "cyrillic": "0400-045F 0490-04FF 2116",
    "greek": "0370-03FF",
    "latin-ext": "0180-02FF 1D00-1DBF 1E00-1EFF 2C60-2C7F A720-A7FF AB30-AB6F",
    "cyrillic-ext": "0460-052F 1C80-1C8F 2DE0-2DFF A640-A69F",
    "greek-ext": "1F00-1FFF",
}
FRAPPE_UI_INTER = "0000-05FF 0700-1FFF 2000-200B 2010-2027 202F-205F 20A0-20BF 2C00-2FFF 4E00-9FFF AC00-D7AF"
REST = "other"
COMBINING_MARKS = "0300-036F 1DC4-1DC9"
ALSO_WITH_MARKS = ("latin-ext", "cyrillic", "greek", "cyrillic-ext", "greek-ext")


WRITER_WEIGHTS = {
    "IBM_Plex_Sans/IBMPlexSans-VariableFont_wdth_wght.ttf": "100 700",
    "IBM_Plex_Sans/IBMPlexSans-Italic-VariableFont_wdth_wght.ttf": "100 700",
    "EB_Garamond/EBGaramond-VariableFont_wght.ttf": "400 800",
    "EB_Garamond/EBGaramond-Italic-VariableFont_wght.ttf": "400 800",
    "Comic_Sans_MS/Comic-Sans-MS.ttf": "400 800",
    "Comic_Sans_MS/Comic-Sans-MS-Italics.ttf": "400 800",
    "Comfortaa/Comfortaa-VariableFont_wght.ttf": "300 700",
    "Cormorant/Cormorant-VariableFont_wght.ttf": "300 700",
    "Cormorant/Cormorant-Italic-VariableFont_wght.ttf": "300 700",
    "Merriweather/Merriweather-VariableFont_opsz_wdth_wght.ttf": "300 900",
    "Merriweather/Merriweather-Italic-VariableFont_opsz_wdth_wght.ttf": "300 900",
    "Lora/Lora-VariableFont_wght.ttf": "400 700",
    "Lora/Lora-Italic-VariableFont_wght.ttf": "400 700",
    "Nunito/Nunito-VariableFont_wght.ttf": "200 1000",
    "Roboto/Roboto-VariableFont_wght.ttf": "100 900",
    "Roboto/Roboto-Italic-VariableFont_wght.ttf": "100 900",
    "Geist/Geist-VariableFont_wght.ttf": "100 900",
    "Caveat/Caveat-VariableFont_wght.ttf": "400 700",
}


def codepoints(ranges: str) -> set[int]:
    found: set[int] = set()
    for part in ranges.split():
        first, _, last = part.partition("-")
        found.update(range(int(first, 16), int(last or first, 16) + 1))
    return found


def by_script(characters: set[int]) -> dict[str, set[int]]:
    left = set(characters)
    split = {}
    for script, ranges in SCRIPTS.items():
        split[script] = left & codepoints(ranges)
        left -= split[script]
    split[REST] = left
    for script in ALSO_WITH_MARKS:
        if split[script]:
            split[script] |= characters & codepoints(COMBINING_MARKS)
    return {script: found for script, found in reversed(split.items()) if found}


def css_range(characters: set[int]) -> str:
    runs: list[list[int]] = []
    for character in sorted(characters):
        if runs and character == runs[-1][1] + 1:
            runs[-1][1] = character
        else:
            runs.append([character, character])
    return ", ".join(f"U+{a:04X}" if a == b else f"U+{a:04X}-{b:04X}" for a, b in runs)


def subset(source: bytes, characters: set[int], *, every_feature: bool) -> bytes:
    font = TTFont(io.BytesIO(source))
    options = Options()
    if every_feature:
        options.layout_features = ["*"]
    options.drop_tables += ["meta"]
    subsetter = Subsetter(options)
    subsetter.populate(unicodes=characters)
    subsetter.subset(font)
    font.flavor = "woff2"
    written = io.BytesIO()
    font.save(written)
    return written.getvalue()


def at_normal_width(path: Path) -> bytes:
    """The font without its width axis, which Writer never sets."""
    font = TTFont(path)
    if "fvar" in font and any(axis.axisTag == "wdth" for axis in font["fvar"].axes):
        font = instantiateVariableFont(font, {"wdth": 100})
    written = io.BytesIO()
    font.save(written)
    return written.getvalue()


def font_face(family: str, url: str, weight: str, style: str, characters: set[int]) -> str:
    return (
        f"@font-face {{ font-family: '{family}'; src: url('{url}') format('woff2'); "
        f"font-weight: {weight}; font-style: {style}; font-display: swap; "
        f"unicode-range: {css_range(characters)}; }}\n"
    )


def write_face(sources: Path, path: str, weight: str) -> list[str]:
    source = at_normal_width(sources / path)
    characters = set(TTFont(io.BytesIO(source)).getBestCmap())
    folder = Path(path).parent.name
    style = "italic" if "Italic" in path else "normal"
    stem = folder.replace("_", "") + ("-Italic" if style == "italic" else "")
    (WRITER_FONTS / folder).mkdir(parents=True, exist_ok=True)
    rules = []
    for script, found in by_script(characters).items():
        target = f"{folder}/{stem}-{script}.woff2"
        (WRITER_FONTS / target).write_bytes(subset(source, found, every_feature=False))
        url = f"/assets/suite/drive/fonts/{target}"
        rules.append(font_face(folder.replace("_", " "), url, weight, style, found))
    return rules


def coverage(sources: Path) -> dict[str, str]:
    """A fingerprint of the characters each full TTF draws, by its path."""
    found = {}
    for path in WRITER_WEIGHTS:
        characters = sorted(TTFont(sources / path).getBestCmap())
        found[path] = hashlib.sha256(",".join(map(str, characters)).encode()).hexdigest()
    return found


def write_writer(sources: Path) -> None:
    WRITER_COVERAGE.write_text(json.dumps(coverage(sources), indent=2) + "\n")
    with ProcessPoolExecutor(max_workers=6) as pool:
        faces = pool.map(write_face, [sources] * len(WRITER_WEIGHTS), WRITER_WEIGHTS, WRITER_WEIGHTS.values())
        WRITER_CSS.write_text("".join(rule for rules in faces for rule in rules))


def write_inter() -> None:
    INTER_FONTS.mkdir(parents=True, exist_ok=True)
    rules = []
    for name, style in (("Inter", "normal"), ("Inter-Italic", "italic")):
        source = (INTER_SOURCE / f"{name}.var.woff2").read_bytes()
        characters = set(TTFont(io.BytesIO(source)).getBestCmap()) & codepoints(FRAPPE_UI_INTER)
        for script, found in by_script(characters).items():
            target = f"{name}-{script}.woff2"
            (INTER_FONTS / target).write_bytes(subset(source, found, every_feature=True))
            for family in ("InterVar", "Inter"):
                rules.append(font_face(family, f"./{target}", "100 900", style, found))
    (INTER_FONTS / "inter.css").write_text("".join(rules))


if __name__ == "__main__":
    match sys.argv[1:]:
        case ["writer", sources]:
            write_writer(Path(sources))
        case ["inter"]:
            write_inter()
        case _:
            sys.exit(__doc__)
