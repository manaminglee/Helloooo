# Helloooo brand v2 generator

Source of the vector marks in `client/public/`:

| File | Use |
| --- | --- |
| `helloooo-wordmark-dark.svg` | Wordmark for dark UI (off-white sticker halo around plum outlines) |
| `helloooo-wordmark.svg` | Wordmark for light canvas (#F7F6F2) |
| `helloooo-wordmark-compact(-dark).svg` | Letters only, for small headers |
| `helloooo-icon-dark.svg` / `helloooo-icon.svg` | Transparent app glyph (dark / light UI) |
| `helloooo-app-icon.svg` | Rounded-square app icon (PWA "any", Apple touch) |
| `helloooo-icon-maskable.svg` | Full-bleed icon with the glyph inside the maskable safe zone |
| `favicon.svg` | Simplified glyph: purple bubble, yellow play, coral wave |

Palette: purple `#6E2CF2`, coral `#FF5E5B`, yellow `#FFC800`, plum outline `#380E63`, off-white `#F7F6F2`.

Letters are real outlines from **Fredoka** (SIL Open Font License, see `OFL-Fredoka.txt`), instanced at weight 600,
so the SVGs need no web font.

Regenerate:

```bash
pip install fonttools
curl -L -o Fredoka-var.ttf "https://raw.githubusercontent.com/google/fonts/main/ofl/fredoka/Fredoka%5Bwdth,wght%5D.ttf"
python3 -c "from fontTools.ttLib import TTFont; from fontTools.varLib import instancer; instancer.instantiateVariableFont(TTFont('Fredoka-var.ttf'), {'wght':600,'wdth':100}).save('Fredoka-Bold.ttf')"
python3 generate_brand.py          # writes out/*.svg
npm i sharp png-to-ico && node raster.js   # writes raster/*.png, favicon.ico, OG image, iOS icon + splash
```
