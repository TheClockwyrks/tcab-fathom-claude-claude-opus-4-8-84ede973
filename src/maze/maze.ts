import { BOARD, WRAP_ROW, START_TILE, GATE_TILE } from "./board";
import { GRID_COLS, GRID_ROWS } from "../config";

export const enum Tile {
  Wall = 0,
  Open = 1,
  Den = 2,
  Gate = 3,
}

export type Dir = "up" | "down" | "left" | "right" | "none";
export const DIRS: Record<Exclude<Dir, "none">, { x: number; y: number }> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
export const OPPOSITE: Record<Dir, Dir> = {
  up: "down",
  down: "up",
  left: "right",
  right: "left",
  none: "none",
};

const GLYPH: Record<string, Tile> = { "#": Tile.Wall, ".": Tile.Open, o: Tile.Den, "=": Tile.Gate };

export { WRAP_ROW, START_TILE, GATE_TILE };

export class Maze {
  readonly cols = GRID_COLS;
  readonly rows = GRID_ROWS;
  readonly grid: Tile[][]; // grid[r][c]

  constructor() {
    this.grid = BOARD.map((row) => Array.from(row, (ch) => GLYPH[ch] ?? Tile.Wall));
  }

  inBounds(c: number, r: number): boolean {
    return c >= 0 && c < this.cols && r >= 0 && r < this.rows;
  }

  tile(c: number, r: number): Tile {
    if (!this.inBounds(c, r)) return Tile.Wall;
    return this.grid[r][c];
  }

  isWall(c: number, r: number): boolean {
    return this.tile(c, r) === Tile.Wall;
  }

  // Forager may enter only open corridor tiles.
  foragerPassable(c: number, r: number): boolean {
    return this.tile(c, r) === Tile.Open;
  }

  // Predators may also cross the gate and den.
  predatorPassable(c: number, r: number): boolean {
    const t = this.tile(c, r);
    return t === Tile.Open || t === Tile.Den || t === Tile.Gate;
  }

  // Neighbour cell in a direction, honouring the horizontal wrap tunnel.
  neighbor(c: number, r: number, dir: Exclude<Dir, "none">): { c: number; r: number } {
    let nc = c + DIRS[dir].x;
    const nr = r + DIRS[dir].y;
    if (r === WRAP_ROW) {
      if (nc < 0) nc = this.cols - 1;
      else if (nc >= this.cols) nc = 0;
    }
    return { c: nc, r: nr };
  }

  // Autotile bitmask N=1,E=2,S=4,W=8 (bit set where the neighbour is also wall).
  // Out-of-grid counts as wall so the border merges seamlessly.
  wallBitmask(c: number, r: number): number {
    const isW = (cc: number, rr: number) => !this.inBounds(cc, rr) || this.grid[rr][cc] === Tile.Wall;
    let m = 0;
    if (isW(c, r - 1)) m |= 1;
    if (isW(c + 1, r)) m |= 2;
    if (isW(c, r + 1)) m |= 4;
    if (isW(c - 1, r)) m |= 8;
    return m;
  }

  openNeighbors(c: number, r: number, passable: (c: number, r: number) => boolean): Dir[] {
    const out: Dir[] = [];
    (["up", "down", "left", "right"] as const).forEach((d) => {
      const n = this.neighbor(c, r, d);
      if (passable(n.c, n.r)) out.push(d);
    });
    return out;
  }

  // BFS shortest-path first step from (sc,sr) toward (tc,tr). Returns the
  // direction to step, or "none" if unreachable / already there.
  pathNextDir(
    sc: number,
    sr: number,
    tc: number,
    tr: number,
    passable: (c: number, r: number) => boolean
  ): Dir {
    if (sc === tc && sr === tr) return "none";
    const W = this.cols;
    const seen = new Uint8Array(W * this.rows);
    // BFS from target; record for each cell the direction that leads a step
    // *closer* to target (we then read it at the source).
    const dist = new Int16Array(W * this.rows).fill(-1);
    const q: number[] = [tr * W + tc];
    dist[tr * W + tc] = 0;
    seen[tr * W + tc] = 1;
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      const cc = cur % W;
      const cr = (cur - cc) / W;
      for (const d of ["up", "down", "left", "right"] as const) {
        const n = this.neighbor(cc, cr, d);
        if (!this.inBounds(n.c, n.r)) continue;
        if (!passable(n.c, n.r)) continue;
        const nk = n.r * W + n.c;
        if (seen[nk]) continue;
        seen[nk] = 1;
        dist[nk] = dist[cur] + 1;
        q.push(nk);
      }
    }
    // From source, step to the neighbour with the smallest distance.
    let bestDir: Dir = "none";
    let bestDist = Infinity;
    for (const d of ["up", "down", "left", "right"] as const) {
      const n = this.neighbor(sc, sr, d);
      if (!this.inBounds(n.c, n.r)) continue;
      if (!passable(n.c, n.r)) continue;
      const nd = dist[n.r * W + n.c];
      if (nd >= 0 && nd < bestDist) {
        bestDist = nd;
        bestDir = d;
      }
    }
    return bestDir;
  }
}
