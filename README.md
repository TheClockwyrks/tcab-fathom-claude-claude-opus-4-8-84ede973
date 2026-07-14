# Fathom — Hunt in the Dark

**Fathom** is a bioluminescent deep-sea maze chase that runs entirely in the
browser. You are a small glowing forager threading the flooded corridors of a
pitch-dark trench, grazing drifting **plankton** while three very different
predators hunt you. The trench is dark: you only ever see what your own light has
touched or what a **sonar** pulse has revealed — so the game is as much about
*sensing* where the danger is as about outrunning it.

Clear a trench by eating every plankton and you descend to a deeper, faster one.
Lose your last life and the dive is over.

- **Rendered** with HTML5 Canvas 2D from the provided pixel-art sprites and tiles.
- **No backend, no network, no credentials.** Everything needed to play is bundled.
- **Audio** is synthesized live with the Web Audio API (no audio files).

## The three hunters

Each predator answers to a different signal you give off, and each has a distinct
tell and counter:

| Hunter | Hunts your… | Tell | Counter |
| --- | --- | --- | --- |
| **Lanternjaw** (amber) | **light** | its always-visible amber bulb (looks just like a bonus drifter) | go dim, or drop ink |
| **Gloamfin** (violet) | **sound** | its periodic violet sonar pings | cut corners to shake it (ink is useless) |
| **Flarefish** (orange) | its own **flare** | the flare bloom (and its charge-up) | don't stand in the bloom, or ink it |

Sonar reveals the maze around corners and finds hunters — but you are *heard*,
so pinging near a Gloamfin hands it a fix. Eating brightens you: it widens your
view, but lights you up for the Lanternjaw. Amber glimmers are a gamble — a
**bonus drifter** is worth points, but the thing that looks just like it may be
the Lanternjaw's bulb.

## Controls

- **Move** — Arrow keys or `W` `A` `S` `D`
- **Sonar pulse** — `Space` (off a short cooldown)
- **Ink cloud** — `Shift` (off an 8s cooldown)
- **Pause** — `Esc` or `P`
- **Mute** — `M`
- **Menus** — `Up`/`Down` to move, `Enter`/`Space` to confirm, `Esc` to go back

## Running it

Requires only Node.js and npm — no other toolchain.

```bash
npm ci          # install exact dependencies from package-lock.json
npm run dev     # start the Vite dev server, then open the printed URL
```

### Production build

```bash
npm ci
npm run build   # type-checks, then bundles the static site into dist/
npm run preview # optional: serve the built dist/ locally
```

`npm run build` produces a fully static site in **`dist/`** with `index.html` at
its root. Serve that directory with any static file server and the game runs. All
asset and script URLs are page-relative (Vite `base: './'`), so it works
correctly when served from **any** sub-path, not just the origin root.

## Project layout

```
assets/                provided sprite/tile art (loaded via Vite globs)
src/
  config.ts            palette, grid, and all gameplay tunables
  maze/                the board (generated + validated) and maze queries
  sim/                 fixed-step simulation: movement, predators, sonar, sensing, game state
  render/              Canvas 2D renderer, HUD, menus, fog-of-war + vision circle
  assets.ts            sprite-sheet loader
  audio.ts             Web Audio cues
  input.ts             keyboard handling
  main.ts              bootstrap, stage scaling, and the main loop
scripts/
  gen-maze.mjs         regenerates + validates the maze board (src/maze/board.ts)
  capture.mjs          Playwright harness that records the proof/ artifacts
proof/                 screenshots + clips evidencing the build (see specs/proof.md)
```

The maze is generated offline by `scripts/gen-maze.mjs` (a mirror-symmetric,
looped, one-tile-wide corridor board with a central den and a wrap tunnel) and
committed as `src/maze/board.ts`; the generator validates every geometric
constraint and reports the openness / corridor-length metrics.

## Simulation notes

The simulation runs on a fixed **120 Hz** timestep decoupled from rendering, so
movement and timing are reproducible regardless of frame rate. The stage is a
fixed `1280 × 720` logical space that scales uniformly to fit any window,
letterboxed and centered, with pixel-art sampled nearest-neighbor so it stays
crisp.
