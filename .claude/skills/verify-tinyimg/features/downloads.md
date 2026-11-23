# Downloads

A user saves one optimized result by clicking its chip, or all results at once as a ZIP.

## Sub-features

- `download.single`, a chip downloads one optimized file with a `tinyimg-` prefixed name.
- `download.zip`, "Download All (ZIP)" streams a ZIP through the service worker.

## How to get to it (user POV)

- Click a result chip in a finished row.
- Click "Download All (ZIP)" in the Processing Queue header.
- Press Ctrl or Cmd plus S after something finished.

## Driving it with the drive script

Preconditions: a launched instance, use `launch.sh prod`. The ZIP needs the service worker.

- Command: `drive.mjs --feature downloads`. It adds `png-1.png` and `svg-vector.svg`, clicks the first chip in the first row, then clicks `Download all as ZIP`.
- Pass state: the single download has bytes, the ZIP has bytes and starts with `PK`. The ZIP is copied to `downloads-batch.zip` in the evidence folder.
- Reference run: a 21,331 byte single file and a ZIP of about 534,000 bytes for a larger set.

## Gotchas

- On `launch.sh dev` the ZIP step fails by design. The dev server answers `/sw.js` with HTML, so the service worker never registers.
- The Ctrl or Cmd plus S shortcut is not driven.
- The ZIP request shows as aborted in the network log. That is how a download looks, not an error.
- The first load after a production service worker installs reloads the page once. The driver waits for the worker before acting.
