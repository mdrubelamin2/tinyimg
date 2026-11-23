# Theme and FAQ

A user switches between light and dark mode and expands questions in the FAQ section at the bottom of the page.

## Sub-features

- `theme.toggle`, the header button switches the `dark` class on the page and persists the choice.
- `faq.expand`, a question opens to show its answer.

## How to get to it (user POV)

- Click the moon or sun button in the header ("Switch to dark mode").
- Scroll to the end of the page and click a question such as "Are there any file size limits?".

## Driving it with the drive script

Preconditions: a launched instance, doctor reports OK.

- Command: `drive.mjs --feature theme-faq`. It clicks `Switch to dark mode`, checks `document.documentElement.classList` for `dark`, then scrolls to and clicks the file size question.
- Pass state: the `dark` class is present, and the answer text "upload ZIP archives up to 2GB" is hidden before the click and visible after it.
- Evidence: `theme-faq-dark.png`, `theme-faq-faq.png`.

## Gotchas

- The repo's own e2e spec expects the question "What is the file size limit?". The real text is "Are there any file size limits?".
- The FAQ is lazy loaded, so it exists only after the page settles.
- The accordion open animation is not asserted.
