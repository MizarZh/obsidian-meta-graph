# Developing Meta Graph

[Meta Graph](../README.md) · [User guide](guide.md)

## Development

This project uses pnpm, TypeScript, Svelte, Sigma.js, Graphology, D3,
ForceAtlas2, ELK.js, esbuild, and Vitest.

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm lint
pnpm build
```

Run `pnpm test:parallel-ui` with Chromium installed (set `CHROME_BIN` if the
executable is not `chromium-browser`). The test starts a disposable headless
profile over a CDP pipe, draws synthetic notes with Sigma and the legacy G6 source, compares lane
positions and badge placement at three zoom levels, and clicks both directions
in Sigma. Screenshots and measurements go to `reports/parallel-edges/`.
This check runs the renderers outside Obsidian.

On Linux, run `pnpm test:gpu` with Chromium and the private Wayland display
dependencies below. The test rejects software rendering. It measures a fixed
Network and a Stable layered Flowchart with 1,000 and 5,000 synthetic notes.
Each run saves raw timings, screenshots and environment details in a new
`reports/gpu/run-*` directory. Use `pnpm test:gpu reports/gpu/run-XYZ/results.json`
with a previous run on the same GPU and browser for a regression check.
The check flags a median motion or wheel response above 1.3 times the
reference plus 5 ms. Repeat flagged runs under similar system load.
Startup, layout and P95 are reported separately. The first scene includes
WebGL startup. Wheel response ends when Sigma submits the draw.
These measurements exclude vault indexing and live force simulation.

For Obsidian CDP tests on Linux, run the test command under
`bash scripts/ui/with-virtual-display.sh COMMAND [ARG...]`. It starts a private
Wayland display and D-Bus session, keeping test windows and dialogs off the
desktop. It requires KWin Wayland, `wayland-info` and `dbus-run-session`.
The launcher starts with an empty temporary home. Use a dedicated test
profile and vault, pass `--ozone-platform=wayland` to Electron and check the
WebGL renderer in the graph canvas before reporting GPU results. If the
display fails to start, the command is skipped and the launcher returns an
error. For a smoke test, use `wayland-info` as the command.

`pnpm dev` runs the esbuild watcher. The production build writes `main.js` at
the plugin root; generated build artifacts are not committed.

## Architecture

```text
Obsidian MetadataCache
  -> MetadataIndexer
  -> KnowledgeIndex
  -> GraphQueryEngine or CuratedProjectionEngine
  -> GraphProjection
  -> GraphologyAdapter
  -> LayoutEngine
  -> SigmaRenderer / Force3DRenderer / Cube3DRenderer
```

The canonical knowledge model uses plain TypeScript maps and sets. Graphology is
created from each projection and is only the runtime container used by the
layout and rendering layers. Hierarchical edge bundling uses D3 hierarchy for
layout calculation, then renders the positioned graph through Sigma.js.
Older planar charts may contain `extensions.meta-graph.renderer: g6`.
Opening and saving these charts preserves that value for compatibility.
The plugin uses Sigma for them and offers no renderer selector. Legacy G6
source remains in the repository outside the plugin bundle.

On the first animation frame the workspace starts reading its index without
the normal 300 ms edit delay. Sigma creates WebGL programs when a shape or
line style first needs them and reuses them across later frames.

Workspace rendering separates structural changes from display changes. Query,
projection, source, mode, and layout changes rebuild the runtime graph. Display
settings and style-only edits update the existing renderer or runtime graph in
place, avoiding unnecessary layout work while users tune visual settings.

Large vault mode keeps startup indexing behind Obsidian layout readiness and
shares one index service across open workspaces. Metadata edits replace one
cached file record and patch affected nodes, edges, tag/domain counts, and
unresolved-link ownership in place. Large first renders yield between stages.
Network waits for the initial positions before unfolding. Flowchart, Arc
and HEB wait until link paths are ready to draw. Large ForceAtlas2 layouts
run in a Web Worker when the host supports workers. The Debug panel records
index, projection, runtime graph, layout, renderer application, and total
render timings.

### Performance diagnostics

Enable **Settings -> Community plugins -> Meta Graph -> Diagnostics -> Performance logs**.
Reproduce the problem for 10–15 seconds in the affected view, then copy the console
lines prefixed `[Meta Graph performance]`. Disable the setting afterward.
The switch applies immediately to open Sigma views and defaults to off.
Summaries contain counts/timings only, never note text or paths; idle windows do
not log. A final partial summary is emitted when an instrumented view closes.

`simulationSolve` measures D3's force evaluation and velocity/position integration
before position publication. It includes catch-up steps within the same update
and excludes scheduling waits and rendering. Pointer-only publication does not increment it.
`simulationPublish` measures copying positions to the runtime graph.
Sigma's `render` includes `process`, so do not add those times.
`activePaintInterval` excludes idle gaps of one second or more and is not monitor
FPS. Sigma's edge-label count excludes its
custom Canvas edge layer. Samples are capped at 4096 per metric/window; full
counts, averages and maxima remain available. Each view has an anonymous session
number. Diagnostics add some overhead and do not require a full browser trace.

### Development baselines

Run `pnpm baseline` to generate production JS size/dependency reports and deterministic
CPU measurements. See [baseline instructions](baselines/README.md) for scope,
comparison rules, recorded results, and the Obsidian runtime measurement protocol.
