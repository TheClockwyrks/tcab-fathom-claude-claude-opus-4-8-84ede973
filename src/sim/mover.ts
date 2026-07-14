import { Maze, Dir, OPPOSITE, WRAP_ROW } from "../maze/maze";
import { ORIGIN_X, ORIGIN_Y, TILE, GRID_COLS, tileCenterX, tileCenterY } from "../config";

const CX0 = ORIGIN_X + TILE / 2;
const CY0 = ORIGIN_Y + TILE / 2;
const SPAN = GRID_COLS * TILE;

// A character that slides along corridor centres, turning only at tile centres,
// with instant reversal and continuous wrap-tunnel travel. Direction decisions
// are delegated to a `decide` callback invoked exactly when a centre is reached
// (or when stopped). See specs/movement.md.
export class Mover {
  x: number;
  y: number;
  dir: Dir = "none";
  speed: number;
  readonly maze: Maze;

  constructor(maze: Maze, c: number, r: number, speed: number) {
    this.maze = maze;
    this.x = tileCenterX(c);
    this.y = tileCenterY(r);
    this.speed = speed;
  }

  /** Tile the sprite centre currently occupies (wrapped). */
  occupantCell(): { c: number; r: number } {
    let c = Math.floor((this.x - ORIGIN_X) / TILE);
    let r = Math.floor((this.y - ORIGIN_Y) / TILE);
    if (c < 0) c += GRID_COLS;
    else if (c >= GRID_COLS) c -= GRID_COLS;
    if (r < 0) r = 0;
    else if (r >= this.maze.rows) r = this.maze.rows - 1;
    return { c, r };
  }

  atCenter(): boolean {
    const dx = Math.abs(this.x - (CX0 + Math.round((this.x - CX0) / TILE) * TILE));
    const dy = Math.abs(this.y - (CY0 + Math.round((this.y - CY0) / TILE) * TILE));
    return dx < 0.01 && dy < 0.01;
  }

  /** Reverse instantly (allowed at any time; the tile behind is always open). */
  reverse() {
    if (this.dir !== "none") this.dir = OPPOSITE[this.dir];
  }

  private distToNextCenter(): number {
    switch (this.dir) {
      case "right": {
        const k = Math.ceil((this.x - CX0) / TILE + 1e-6);
        return CX0 + k * TILE - this.x;
      }
      case "left": {
        const k = Math.floor((this.x - CX0) / TILE - 1e-6);
        return this.x - (CX0 + k * TILE);
      }
      case "down": {
        const k = Math.ceil((this.y - CY0) / TILE + 1e-6);
        return CY0 + k * TILE - this.y;
      }
      case "up": {
        const k = Math.floor((this.y - CY0) / TILE - 1e-6);
        return this.y - (CY0 + k * TILE);
      }
      default:
        return 0;
    }
  }

  private advance(dist: number) {
    switch (this.dir) {
      case "right":
        this.x += dist;
        break;
      case "left":
        this.x -= dist;
        break;
      case "down":
        this.y += dist;
        break;
      case "up":
        this.y -= dist;
        break;
    }
    // Wrap tunnel (only the wrap row has open border edges).
    const r = Math.round((this.y - CY0) / TILE);
    if (r === WRAP_ROW) {
      if (this.x < ORIGIN_X) this.x += SPAN;
      else if (this.x > ORIGIN_X + SPAN) this.x -= SPAN;
    }
  }

  private snapToCenter() {
    let c = Math.round((this.x - CX0) / TILE);
    const r = Math.round((this.y - CY0) / TILE);
    if (c < 0) c += GRID_COLS;
    else if (c >= GRID_COLS) c -= GRID_COLS;
    this.x = CX0 + c * TILE;
    this.y = CY0 + r * TILE;
  }

  step(dt: number, decide: (c: number, r: number, dir: Dir) => Dir) {
    let remaining = this.speed * dt;
    let guard = 0;
    while (remaining > 1e-7 && guard++ < 64) {
      if (this.dir === "none") {
        const cell = this.occupantCell();
        const nd = decide(cell.c, cell.r, "none");
        if (nd === "none") break;
        this.dir = nd;
      }
      const d = this.distToNextCenter();
      if (d <= 1e-7) {
        // Exactly at a centre: decide and continue.
        this.snapToCenter();
        const cell = this.occupantCell();
        const nd = decide(cell.c, cell.r, this.dir);
        this.dir = nd;
        if (nd === "none") break;
        continue;
      }
      const travel = Math.min(remaining, d);
      this.advance(travel);
      remaining -= travel;
      if (travel >= d - 1e-7) {
        this.snapToCenter();
        const cell = this.occupantCell();
        const nd = decide(cell.c, cell.r, this.dir);
        this.dir = nd;
        if (nd === "none") break;
      }
    }
  }
}
