# Intake and optimize

A user gives TinyIMG images, the app optimizes each one in Web Workers, and the queue lists every file with its new size and the percentage saved. Mixed inputs take different paths. PNG is quantized and recompressed, vector SVG is minified, raster-heavy SVG is converted to WebP, and HEIC is decoded and re-encoded.

## Sub-features

- `intake.add`, files appear as queue rows.
- `intake.png`, PNGs shrink with a savings badge.
- `intake.svg-vector`, a vector SVG stays an SVG and shrinks.
- `intake.svg-raster`, a raster-heavy SVG becomes WebP.
- `intake.heic`, a HEIC file produces a result.
- `intake.summary`, the queue header shows done over total and the total savings.

## How to get to it (user POV)

- Click the dropzone ("Drop images or folders here") and choose files in the native picker.
- Drag files onto the dropzone or anywhere on the page.
- Paste images or files.
- Drop a folder or a ZIP.

## Driving it with the drive script

Preconditions: a launched instance, doctor reports OK.

- Command: `drive.mjs --feature intake-optimize`. It sets five files on the hidden `input[type="file"]`, which is what the dropzone's picker fills. Result: five rows `[data-testid^="queue-row-"]`.
- Wait rule: a row is done when it has no `.animate-shimmer` and has a `button[aria-label^="Download "]` chip or an `Error` badge.
- Pass state: 5 of 5 rows done, no `Error`, every row text contains `-N%`, the header shows `5/5`.
- Reference run at the time of writing: png-1 -78%, png-3 -84%, svg-vector -46%, svg-raster -98% (as WebP), heic -10%. Treat these as a sanity range, not exact assertions, codec versions move them.
- Evidence: `intake-optimize-home.png`, `intake-optimize-results.png`, `rows.json`, `intake-optimize-evidence.json`.

## Gotchas

- Paste, drag and drop, folder and ZIP intake are not driven. Verify them separately and say so.
- The native picker is not used. The drive script sets files on the hidden input instead.
- A row's text always contains the original size in KB, so a regex for "KB" cannot detect completion. Use the shimmer and chip rule.
- The toast can say "Optimized 4 of 5" for a moment after the header shows 5/5. Trust the rows.
- Images over 25 MB and ZIPs over 2 GB are rejected by design.
