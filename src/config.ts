// Central tunables and palette for Fathom. All distances in logical pixels on
// the fixed 1280x720 stage; all times in seconds. Values trace directly to the
// specs (overview / playfield / sensing / movement / predators / flow).

export const STAGE_W = 1280;
export const STAGE_H = 720;

export const TILE = 32;
export const GRID_COLS = 36;
export const GRID_ROWS = 18;
export const ORIGIN_X = 64;
export const ORIGIN_Y = 80;

export const SIM_HZ = 120;
export const SIM_DT = 1 / SIM_HZ;

// Palette (specs/overview.md)
export const COLORS = {
  fog: "#03060c",
  floor: "#0a1422",
  wall: "#16293d",
  rim: "#24506b",
  forager: "#46f0e0",
  plankton: "#b8f5c8",
  sonar: "#5ef2ff",
  lanternjaw: "#ffd166",
  drifter: "#ffd166",
  amber: "#ffd166",
  gloamfin: "#c46bff",
  flarefish: "#ff7a59",
  ink: "#0b0a1f",
  text: "#e6edf3",
  textDim: "#8a94a6",
  lostYou: "#ff9a3c", // Gloamfin "lost you" ping — distinct orange
} as const;

export const FONT = '"SF Mono", "SFMono-Regular", "Menlo", "Consolas", "DejaVu Sans Mono", "Liberation Mono", monospace';

// Movement / speeds (px/s)
export const FORAGER_SPEED = 128;
export const DRIFTER_SPEED = 64;
export const LANTERNJAW_HUNT = 116;
export const LANTERNJAW_WANDER = DRIFTER_SPEED;
export const GLOAMFIN_WANDER = 116;
export const GLOAMFIN_CHASE_CAP = 134;
export const GLOAMFIN_CORNER_SPEED = 115;
export const GLOAMFIN_RAMP_TIME = 2.0; // s from corner speed back to cap
export const FLAREFISH_SPEED = 116;

// Brightness (specs/sensing.md)
export const BRIGHT_PER_PLANKTON = 0.34;
export const BRIGHT_HOLD = 1.0;
export const BRIGHT_HALFLIFE = 0.9;
export const lightRadius = (g: number) => 96 + 64 * g; // V
export const visionRadius = (g: number) => 192 + 128 * g; // R

// Sonar (specs/sensing.md)
export const SONAR_COOLDOWN = 1.5;
export const SONAR_MARK_TIME = 1.5;
export const sonarRange = (depth: number) => Math.max(5, 9 - (depth - 1)); // E tiles
export const SONAR_STEP_TIME = 0.055; // s per corridor step of the wavefront
export const SONAR_TRAIL = 5; // tiles behind the crest still drawn

// Ink (specs/movement.md)
export const INK_COOLDOWN = 8.0;
export const INK_RADIUS = 80;
export const INK_LINGER = 3.0;

// Scoring / lives / depth (specs/flow.md)
export const SCORE_PLANKTON = 10;
export const SCORE_DRIFTER = 200;
export const SCORE_CLEAR = 500;
export const START_LIVES = 3;
export const depthSpeedMult = (d: number) => Math.min(1.4, 1 + 0.08 * (d - 1));

// Detection alert (specs/predators.md)
export const ALERT_TIME = 0.5;

// Den release schedule (specs/predators.md), seconds after (re)start.
export const RELEASE_LANTERNJAW = 0;
export const RELEASE_GLOAMFIN = 5;
export const RELEASE_FLAREFISH = 10;

// Lanternjaw / Flarefish light sense: R = 128 + 192*G
export const lightSenseRange = (g: number) => 128 + 192 * g;
export const LANTERNJAW_LINGER = 2.0;

// Gloamfin
export const GLOAMFIN_HEAR_TILES = 2;
export const GLOAMFIN_PING_INTERVAL = 4.0;
export const GLOAMFIN_LOSTYOU_DELAY = 1.2;
export const GLOAMFIN_PING_FLOOR = 3.0;
export const GLOAMFIN_GIVEUP = 5.0;

// Flarefish flare
export const FLARE_INTERVAL = 7.0;
export const FLARE_CHARGE = 0.5;
export const FLARE_BLOOM = 1.0;
export const FLARE_RADIUS = 192;
export const FLAREFISH_LINGER = 2.0;

// Bonus drifter
export const DRIFTER_SPAWN_INTERVAL = 25.0;
export const DRIFTER_MAX = 2;

// Dive countdown
export const COUNTDOWN_TIME = 2.4;
export const CLEARED_TIME = 2.0;

export const DIVE_LABEL = "KINDLE";

// --- Coordinate helpers ---
export const tileCenterX = (c: number) => ORIGIN_X + c * TILE + TILE / 2;
export const tileCenterY = (r: number) => ORIGIN_Y + r * TILE + TILE / 2;
export const colAtX = (x: number) => Math.floor((x - ORIGIN_X) / TILE);
export const rowAtY = (y: number) => Math.floor((y - ORIGIN_Y) / TILE);
