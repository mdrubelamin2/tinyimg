---
name: verify-tinyimg
description: Drives the real TinyIMG web app (browser-only image optimizer, React and Vite, runs on Bun) in headless Chromium to prove behavior. Use after changing the UI, queue, workers, codecs, storage, service worker or downloads, to launch the app, exercise a mapped feature as a user would, capture screenshots and JSON evidence, and clean up.
---

# Verify TinyIMG

TinyIMG is a client-only web app. There is no backend and no database. A user drops images on the page, watches them optimize in Web Workers, previews, tweaks the output config and downloads results or a ZIP. Everything below drives that real UI.

Run everything from the repo root. Needs Bun and the Playwright Chromium build (`bunx playwright install chromium` if the driver cannot launch it).

## Launch

```sh
.claude/skills/verify-tinyimg/scripts/launch.sh dev     # most features
.claude/skills/verify-tinyimg/scripts/launch.sh prod    # downloads and service worker features
```

It prints two lines, `RUN_DIR=...` and `BASE_URL=...`. Keep both, every other script takes `RUN_DIR`.

- **dev** serves the Vite dev server over plain HTTP (the script sets `CI=true`, because without it the repo serves HTTPS through mkcert, which needs a trusted local CA). It picks a free port, so several runs can coexist.
- **prod** runs `bun run build` and then `vite preview` on a free port. Use it for anything that needs the service worker. The dev server cannot register `/sw.js`, so Download All fails there.
- Both start from an empty state. The app has no seed data and stores nothing server side.
- Ready means the page answers HTTP 200 and the driver has loaded it once to warm Vite's dependency cache. Without that warm-up, the first browser load after a cache clear fails, which is a known cold-start problem.
- Evidence and logs go to `$RUN_DIR/evidence`, under `$TMPDIR/tinyimg-verify/`, outside the repo.

## Doctor

```sh
.claude/skills/verify-tinyimg/scripts/doctor.sh "$RUN_DIR"
```

Read-only. It checks that the server process is ours and alive, that our process tree owns the port, that the page serves TinyIMG, that the production build serves `/sw.js` as JavaScript, and it warns when `HEAD` moved after a production build. Run it first whenever a drive fails or looks odd.

## Drive

```sh
bun .claude/skills/verify-tinyimg/scripts/drive.mjs --base "$BASE_URL" --feature <name> --out "$RUN_DIR/evidence"
```

Features, each is also described in `features/`.

| Feature           | Needs       | Proves                                                    |
| ----------------- | ----------- | --------------------------------------------------------- |
| `intake-optimize` | dev or prod | files dropped in are optimized and listed with savings    |
| `preview-compare` | dev or prod | the before/after preview opens and closes                 |
| `config-apply`    | dev or prod | changing formats and sizes re-optimizes with more results |
| `downloads`       | prod        | a single result and the batch ZIP download as real files  |
| `theme-faq`       | dev or prod | dark mode and the FAQ accordion work                      |
| `warm`            | dev or prod | the shell renders, used by `launch.sh`                    |

Exit code 0 means every check passed. The driver uses accessible names and test ids, never coordinates. The handles it relies on are the file input `input[type="file"]`, rows `[data-testid^="queue-row-"]`, result chips `button[aria-label^="Download "]` inside a row, `Preview <filename>`, `Close preview`, `Download all as ZIP`, `Custom`, `AVIF`, `Apply to All`, `Switch to dark mode`, and the busy marker `.animate-shimmer`.

Test files come from `test-images/` in the repo (`png-1.png`, `png-3.png`, `svg-vector.svg`, `svg-raster.svg`, `heic.heic`). They are read, never modified.

## Evidence

Each drive writes into `$RUN_DIR/evidence`.

- `<feature>-evidence.json`, the checks with their details, console errors, page errors and a `passed` flag.
- `<feature>-*.png`, screenshots. Look at them. A blank page means the launch failed.
- `rows.json` (intake), the text of every queue row.
- `downloads-batch.zip` (downloads), the real ZIP the app produced.
- `server-<mode>.log`, `build.log`.

Proof standards for a report.

- Use the real user path, which here means dropping files in the file input and clicking real buttons. Do not call store setters or workers from the page.
- Capture the action and the result. A savings percentage on a row is the result, the screenshot before and after is the action.
- Check side effects next to what is visible. A download chip is not proof, a downloaded file with bytes is. Open the ZIP magic bytes and size.
- Console errors are evidence too. On `prod` the expected count is zero. On `dev` the service worker registration error `unsupported MIME type ('text/html')` is expected and is not a regression.
- No mocks. Optimization runs in the browser, so there is no external system to isolate.

## Cleanup

```sh
.claude/skills/verify-tinyimg/scripts/cleanup.sh "$RUN_DIR"
```

It stops the server process tree this run started and confirms the port is free. It never matches processes by name, so it cannot touch another project's dev server. It keeps `$RUN_DIR/evidence`. Run it after every attempt, including failed ones.

## Isolation

Each run gets its own port and run directory, so two runs can coexist. They share Vite's dependency cache in `node_modules/.vite`. If two dev runs start at the same moment on a cold cache, one may fail its first load, so warm one before starting the next.

## Known gotchas

- Escape does not close the preview, on `main` as well. `preview-compare` uses the Close button.
- The repo's own `src/tests/e2e/basic.spec.ts` expects FAQ and hero text that no longer exists. Do not copy its strings.
- Playwright's config needs `CI=true` to use HTTP. The launch script sets it for the server, the driver is independent of that config.
- Firefox and WebKit are not driven by this skill.

Keep the feature map honest as the app changes with `/maintain-verification-skill`.
