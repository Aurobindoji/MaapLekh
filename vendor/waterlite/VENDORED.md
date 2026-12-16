# WaterLite parser (vendored, unchanged)

Source: github.com/Aurobindoji/WaterLite, commit 7513378 (14-Dec-2026, after v3.2.0), MIT licence (LICENSE here).
Files copied byte for byte; the only local change is marked `[MaapLekh fix]`: src/io/dxf_reader.js, dxf_finalize.js, dxf_parser.js,
pdf_core.js, pdf_parser.js, xlsx_builder.js (zip reader only) and src/core/spatial.js (needed by xlsx_builder).
To update: copy the same files from a newer WaterLite and run `node tests/run.js`.

## Local fix (16-Dec-2026)
- `src/io/pdf_core.js` `parseToUnicodeCMap`: the range-form regex also matched hex codes inside array-form
  bfrange entries (`<0030> <0039> [<0030> <0031> ...]`), so digits / letters of PDF texts were read shifted
  (J-1 -> J-3, 0123456789 -> 2325658989). Fix: array entries are removed before the range scan.
- `src/io/pdf_core.js` `tryExtractRibbonCenterline` & `src/io/pdf_parser.js` ribbon dedup key: AutoCAD plots wide
  polylines as chains of paired skinny triangles; taking the longest triangle edge left ~width gaps at joints
  and dropped short (< 4x width) bend pieces. Fix: consecutive triangle pairs are rebuilt into quads, chained
  along shared cross-section caps into continuous mid-point centerlines, and keyed by both ends + point count.
The same fixes belong in WaterLite itself; once they are there, copy the files again and this note goes.
