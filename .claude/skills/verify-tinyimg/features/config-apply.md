# Output config and apply to all

A user picks output formats and target sizes in the Configuration panel, then applies them to the queue. Each file then produces one result per format and size combination.

## Sub-features

- `config.formats`, switch output formats from Original to Custom and pick formats such as AVIF.
- `config.sizes`, switch target dimensions to Custom.
- `config.apply`, "Apply to All" re-optimizes every queued file with the new options.
- `config.lossless` and `config.svg-format`, the two selects at the bottom of the panel (not driven).

## How to get to it (user POV)

- Open the page. The Configuration panel is on the right at desktop width and below the queue on narrow screens.

## Driving it with the drive script

Preconditions: a launched instance, doctor reports OK.

- Command: `drive.mjs --feature config-apply`. Steps: add `png-1.png`, wait, count its result chips, click the first `Custom`, click `AVIF`, click the second `Custom`, click `Apply to All`, wait for the row to finish again.
- Pass state: the row has more download chips than before. Reference run, one chip became several (seven chips overall across the page in the earlier full run).
- Evidence: `config-apply-applied.png`, `config-apply-evidence.json`.

## Gotchas

- The two `Custom` buttons are matched by position. The first belongs to Output Formats, the second to Target Dimensions. If the panel layout changes, update the recipe.
- Selecting formats without clicking Apply to All changes nothing in the queue. That is intended, the draft is local.
- Width and height inputs truncate fractions. The select dropdowns are not driven.
