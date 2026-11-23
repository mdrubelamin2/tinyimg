# Preview and compare

A user opens a finished row to see the original and the optimized image side by side with a draggable slider, zoom controls and a download button for the result.

## Sub-features

- `preview.open`, the preview dialog opens for a finished row.
- `preview.close`, the close button dismisses it.
- `preview.compare`, the slider shows Optimized against Original.

## How to get to it (user POV)

- Click the eye icon (`Preview <filename>`) in a finished row.
- Press Escape, click the close button, or click the backdrop.

## Driving it with the drive script

Preconditions: a launched instance, doctor reports OK.

- Command: `drive.mjs --feature preview-compare`. It adds `png-1.png`, waits for the result, clicks the `Preview png-1.png` button.
- Pass state: a `Close preview` button is visible and the screenshot shows the compare viewer. Pressing Escape removes the button. The recipe then reopens the preview and clicking `Close preview` removes it too.
- Evidence: `preview-compare-open.png`, `preview-compare-evidence.json`.

## Gotchas

- Escape works since the keyboard shortcut reads the preview state at keypress time. Before that fix it silently did nothing.
- Backdrop click is not driven.
- The compare viewer loads a third-party component, so give it a second to paint before the screenshot.
