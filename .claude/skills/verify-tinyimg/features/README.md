# TinyIMG verification map

This directory is the maintained source for verifying the user-facing behavior of TinyIMG. Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch with `scripts/launch.sh dev` or `scripts/launch.sh prod` and keep the printed `RUN_DIR` and `BASE_URL`.
- The app has no backend, no accounts and no seed data. Every browser context starts empty.
- Run `scripts/doctor.sh "$RUN_DIR"` and require an `OK` line before driving.
- Never drive an instance that was not started by this verification run.
- Fixtures are the files in `test-images/`. The drive script only reads them.

## Driving conventions

- Run every recipe with `bun .claude/skills/verify-tinyimg/scripts/drive.mjs --base "$BASE_URL" --feature <id> --out "$RUN_DIR/evidence"`.
- Each run uses a new browser context, so features do not share state.
- Prefer accessible names and test ids. The handles are listed in `SKILL.md`.
- Stop with `scripts/cleanup.sh "$RUN_DIR"`. Cleanup keeps `$RUN_DIR/evidence`.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof is a screenshot with the TinyIMG header visible plus the `*-evidence.json` file.
- Download proof is a file on disk with its size, and for ZIPs the `PK` magic bytes.
- Record the feature ID and the server mode (dev or prod) with every artifact.
- Report an unreachable path with the attempted command and the unmet precondition.
- Do not report a skipped entry point as verified through a different path. The drive script uses the hidden file input, so paste, drag and drop and the native file picker are not verified by it.

## Features

| ID                | File                                     | What it proves                                                   |
| ----------------- | ---------------------------------------- | ---------------------------------------------------------------- |
| `intake-optimize` | [intake-optimize.md](intake-optimize.md) | dropped images are optimized and listed with savings             |
| `preview-compare` | [preview-compare.md](preview-compare.md) | the before and after preview opens and closes                    |
| `config-apply`    | [config-apply.md](config-apply.md)       | changing output formats and sizes re-optimizes with more results |
| `downloads`       | [downloads.md](downloads.md)             | a single result and the batch ZIP download as real files         |
| `theme-faq`       | [theme-faq.md](theme-faq.md)             | dark mode and the FAQ accordion work                             |
