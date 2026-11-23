# Preview and compare

A user opens a finished row to see the original and the optimized image side by side with a draggable slider, zoom controls and a download button for the result.

## Sub-features

- `preview.open`, the preview dialog opens for a finished row.
- `preview.close`, the close button dismisses it.
- `preview.compare`, the slider shows Optimized against Original.

## How to get to it (user POV)

- Click the eye icon (`Preview <filename>`) in a finished row.
- Escape and clicking the backdrop are advertised as ways to close it.

## Driving it with the drive script

Preconditions: a launched instance, doctor reports OK.

- Command: `drive.mjs --feature preview-compare`. It adds `png-1.png`, waits for the result, clicks the `Preview png-1.png` button.
- Pass state: a `Close preview` button is visible, the screenshot shows the compare viewer, and clicking `Close preview` removes it.
- Evidence: `preview-compare-open.png`, `preview-compare-evidence.json`.

## Gotchas

- Escape does not close the preview, also on `main`. The recipe uses the Close button. A fix would change this recipe.
- Backdrop click is not driven.
- The compare viewer loads a third-party component, so give it a second to paint before the screenshot.
