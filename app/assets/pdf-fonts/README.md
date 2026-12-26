# Symbol fonts for PDFs

The brand fonts have letters and punctuation only. These two files give proposal and contract PDFs the symbols people
paste into them (≤, ☐, ✓, →): `app/lib/proposal-pdf.server.tsx` uses them after the brand fonts.

| File | From | Characters |
| --- | --- | --- |
| `noto-sans-math-subset.woff` | Noto Sans Math (`@fontsource/noto-sans-math` 6.0.0) | U+2032–2037, 2070–209C, 0391–03C9, 2190–21FF, 2200–22FF, 2300–23FF |
| `noto-sans-symbols-2-subset.woff` | Noto Sans Symbols 2 (`@fontsource/noto-sans-symbols-2` 6.0.0) | U+25A0–25FF, 2600–26FF, 2700–27BF, 2B00–2BFF |

They are cut down with fontTools (`pyftsubset … --flavor=woff --layout-features=''`) and kept here because the packages
ship WOFF2 only, which React-PDF can't embed. Both are © The Noto Project Authors under the SIL Open Font License 1.1
(`OFL.txt`).
