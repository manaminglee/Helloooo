"""One-off v2 palette migration: map the old violet/teal/pink/amber palette onto the
Helloooo logo palette (purple #6E2CF2, coral #FF5E5B, yellow #FFC800, plum #380E63).
Gift art, flags, level frames and other content artwork are excluded on purpose."""
import re, sys, pathlib

HEX = {
  # violet / purple / indigo -> brand purple scale
  'a78bfa': 'B897FF', '8b5cf6': '6E2CF2', '7c3aed': '6E2CF2', '6d28d9': '5A1ED1', '5b21b6': '4816A8',
  '4c1d95': '380E63', 'a855f7': '9466FF', '9333ea': '6E2CF2', 'c084fc': 'B897FF', 'c4b5fd': 'D3BFFF',
  'ddd6fe': 'E9DFFF', 'e9d5ff': 'E9DFFF', 'd8b4fe': 'D3BFFF', '818cf8': '9466FF', '6366f1': '6E2CF2',
  '4f46e5': '5A1ED1', '1e1b4b': '1E0838', '7e22ce': '4816A8', '6b21a8': '42128F', '581c87': '380E63',
  # hot pink / rose / fuchsia -> coral
  'ff2d6f': 'FF5E5B', 'fb7185': 'FF7C79', 'f43f5e': 'FF5E5B', 'e11d48': 'E8433F', 'fda4af': 'FFB3B1',
  'fecdd3': 'FFD6D5', 'f472b6': 'FF7C79', 'ec4899': 'FF5E5B', 'e879f9': 'FF7C79', 'd946ef': 'FF5E5B',
  'db2777': 'E8433F', 'ffd0de': 'FFD6D5',
  # amber -> sunny yellow
  'fbbf24': 'FFC800', 'f59e0b': 'F0B400', 'fde68a': 'FFE699', 'fcd34d': 'FFD84D', 'd97706': 'C99700',
  # teal / cyan / blue -> lavender / purple (not part of the brand palette)
  '22d3ee': 'B897FF', '2dd4bf': 'B897FF', '5eead4': 'D3BFFF', '14b8a6': '9466FF', '06b6d4': '9466FF',
  '38bdf8': 'B897FF', '3b82f6': '9466FF', '60a5fa': 'B897FF', '2563eb': '6E2CF2', '93c5fd': 'D3BFFF',
  '1d4ed8': '5A1ED1', 'a5f3fc': 'E9DFFF', '0ea5e9': '9466FF', '0891b2': '5A1ED1', '0d9488': '5A1ED1',
  # midnight surfaces -> deep plum midnight
  '07060f': '0B0614', '08090f': '0B0614', '04050a': '07040D', '050505': '07040D', '0a0a10': '0E0819',
  '0a0a12': '0E0819', '0c0e1a': '120A20', '0c0e14': '120A20', '0d0f1c': '120A20', '10121c': '160C26',
  '12151c': '160C26', '161a22': '1B1030', '0e111f': '140B24', '12152a': '1B1030', '07080f': '0B0614',
  '0c0c0e': '0E0819', '0a0a0a': '0B0614',
}
RGB = {
  '167,139,250': '184,151,255', '139,92,246': '110,44,242', '124,58,237': '110,44,242',
  '168,85,247': '148,102,255', '196,181,253': '211,191,255', '192,132,252': '184,151,255',
  '196,132,252': '184,151,255', '232,121,249': '255,124,121', '244,114,182': '255,124,121',
  '255,45,111': '255,94,91', '244,63,94': '255,94,91', '251,113,133': '255,124,121', '225,29,72': '232,67,63',
  '251,191,36': '255,200,0', '245,158,11': '240,180,0',
  '59,130,246': '148,102,255', '37,99,235': '110,44,242', '96,165,250': '184,151,255',
  '56,189,248': '184,151,255', '6,182,212': '148,102,255', '45,212,191': '184,151,255',
  '20,184,166': '148,102,255', '99,102,241': '110,44,242', '124,92,255': '110,44,242', '30,58,138': '56,14,99',
  '232,234,246': '247,246,242', '8,9,15': '11,6,20', '8,10,18': '14,8,25', '4,5,10': '7,4,13',
  '7,8,17': '11,6,20', '10,12,20': '16,9,30', '7,6,15': '11,6,20', '8,8,14': '14,8,25', '14,17,31': '20,11,36',
}
EXCLUDE = ('gifts/', 'GiftArt.jsx', 'NutsSymbol.jsx', 'LevelFrame.jsx', 'AudioBadges.jsx', 'CountryFlag.jsx',
           'RaceTrackCanvas.jsx', 'CoinRaceGame.jsx', 'GiftAnimation3D.jsx', 'specsOnFace', 'audioNameStyle', 'webglScenes')

hex_re = re.compile(r'#(' + '|'.join(HEX) + r')\b', re.I)
rgb_re = re.compile(r'(rgba?\(\s*)(\d+)(\s*,\s*)(\d+)(\s*,\s*)(\d+)')

def fix(text):
    text = hex_re.sub(lambda m: '#' + HEX[m.group(1).lower()], text)
    def rgb(m):
        key = f'{m.group(2)},{m.group(4)},{m.group(6)}'
        if key in RGB:
            r, g, b = RGB[key].split(',')
            return m.group(1) + r + m.group(3) + g + m.group(5) + b  # keep original separators
        return m.group(0)
    return rgb_re.sub(rgb, text)

changed = 0
targets = []
for arg in sys.argv[1:]:
    root = pathlib.Path(arg)
    targets += [root] if root.is_file() else list(root.rglob('*.css')) + list(root.rglob('*.jsx')) + list(root.rglob('*.js'))
for p in targets:
    s = str(p)
    if any(x in s for x in EXCLUDE):
        continue
    t = p.read_text()
    n = fix(t)
    if n != t:
        p.write_text(n); changed += 1
print('files changed', changed)
