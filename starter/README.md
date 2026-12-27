# __NAME__

Edit `index.html`, `surface.css`, and `main.ts` (plus cohesive modules) for the requested workflow.
`main.ts` calls `mountSurface(setup)` from `@ponpoko-app/surface-sdk`. It wires tooltips, the
`#host-banner` error surface, `data-pp-ready`, the Host client, theme binding, storage and
`pagehide` cleanup, and it never short-circuits on `window.parent === window`. `setup` receives
`{ host, storage, layout, showBanner, clearBanner, signal }`; `host` is `null` when the Host client
cannot be created (`stale_view` / `host_unavailable`) and `storage` then falls back to a local adapter.

- `build.mjs` bundles `main.ts`, copies `surface.css` automatically, and ships SDK `tokens` and `base` stylesheets (`sdk-tokens.css`, `sdk-base.css`). `mountSurface` binds the theme so `--pp-*` roles inherit the active Host palette and typography automatically. Other static files can be listed under `assets` in `build.mjs`.
- Style your controls directly in `surface.css` on top of `@layer pp.base` using `--pp-*` tokens (`--pp-canvas`, `--pp-panel`, `--pp-surface`, `--pp-raised`, `--pp-text`, `--pp-muted`, `--pp-accent`, `--pp-border`). Keep desktop chrome tight (`34–38px` bars, hairline `1px` borders, `4–6px` radii, full-bleed `100dvh`) and responsive down to `390×844` mobile.
- Import tree-shakeable Lucide SVG icons from `@ponpoko-app/surface-sdk/icons`: `import { renderIconSvg, PanelLeft, Plus } from "@ponpoko-app/surface-sdk/icons"`.
- For Canvas / Chart / xterm / CodeMirror colors that follow Light/Dark switching live, use `readHostThemeColors()` and `watchHostThemeColors(host, cb)` from `@ponpoko-app/surface-sdk/ui`.
- Keep the single navigation contribution in `surface.json`. Its icon is a PNG or SVG (`<= 32 KB`) that ships in the bundle, or leave `icon` out to use the Host's default mark.
- `package.json` configures `"test": "bun test"`. Write real `*.test.ts` unit tests covering core state, persistence, and edge cases.
- Run `bun install --frozen-lockfile --ignore-scripts` and `bun run build`.
- Run `npx ponpoko-surface check .ponpoko-build` for the offline bundle check.
- Include `.ponpoko-build/ponpoko-sdk-license.txt` when distributing the bundle.
