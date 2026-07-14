import { Maze, Dir, DIRS } from "../maze/maze";
import { SONAR_STEP_TIME, SONAR_MARK_TIME, SONAR_TRAIL } from "../config";

export interface SonarTile {
  c: number;
  r: number;
  dist: number; // corridor steps from origin
  from: Dir; // travel direction into this tile (for the bulging crest)
}

// A traveling sonar wavefront that floods outward through corridors. Used for
// the forager's ping (reveals + finds predators) and the Gloamfin's ping
// (warning only, reveals nothing). specs/sensing.md.
export class SonarPulse {
  readonly tiles: SonarTile[] = [];
  readonly byDist: Map<number, SonarTile[]> = new Map();
  readonly distMap: Map<number, number> = new Map(); // tileKey -> dist
  readonly wallTiles: { c: number; r: number; dist: number }[] = [];
  age = 0;
  gloHeard = false; // forager pulse: has it already handed the Gloamfin a fix
  caughtForager = false; // gloamfin pulse: has its front already caught the forager
  readonly lostYou: boolean = false;
  readonly maxStep: number;
  readonly color: string;
  readonly source: "forager" | "gloamfin";
  readonly reveals: boolean;
  readonly originC: number;
  readonly originR: number;
  readonly cols: number;
  private frontFired = -1;

  constructor(
    maze: Maze,
    oc: number,
    or: number,
    rangeTiles: number,
    color: string,
    source: "forager" | "gloamfin",
    reveals: boolean,
    lostYou = false
  ) {
    this.maxStep = rangeTiles;
    this.color = color;
    this.source = source;
    this.reveals = reveals;
    this.lostYou = lostYou;
    this.originC = oc;
    this.originR = or;
    this.cols = maze.cols;

    // BFS through open corridor tiles, recording step distance and entry dir.
    const cols = maze.cols;
    const seen = new Set<number>();
    const start: SonarTile = { c: oc, r: or, dist: 0, from: "none" };
    seen.add(or * cols + oc);
    let frontier: SonarTile[] = [start];
    this.push(start);
    const wallSeen = new Set<number>();
    const addWalls = (c: number, r: number, dist: number) => {
      for (const d of ["up", "down", "left", "right"] as const) {
        const nc = c + DIRS[d].x;
        const nr = r + DIRS[d].y;
        if (maze.inBounds(nc, nr) && maze.isWall(nc, nr)) {
          const k = nr * cols + nc;
          if (!wallSeen.has(k)) {
            wallSeen.add(k);
            this.wallTiles.push({ c: nc, r: nr, dist });
          }
        }
      }
    };
    addWalls(oc, or, 0);
    for (let dist = 1; dist <= rangeTiles; dist++) {
      const next: SonarTile[] = [];
      for (const t of frontier) {
        for (const d of ["up", "down", "left", "right"] as const) {
          const n = maze.neighbor(t.c, t.r, d);
          if (!maze.foragerPassable(n.c, n.r)) continue;
          const k = n.r * cols + n.c;
          if (seen.has(k)) continue;
          seen.add(k);
          const st: SonarTile = { c: n.c, r: n.r, dist, from: d };
          next.push(st);
          this.push(st);
          addWalls(n.c, n.r, dist);
        }
      }
      frontier = next;
      if (next.length === 0) break;
    }
  }

  private push(t: SonarTile) {
    this.tiles.push(t);
    this.distMap.set(t.r * this.cols + t.c, t.dist);
    let bucket = this.byDist.get(t.dist);
    if (!bucket) {
      bucket = [];
      this.byDist.set(t.dist, bucket);
    }
    bucket.push(t);
  }

  /** Continuous front distance (in corridor steps) at the current age. */
  frontDist(): number {
    return this.age / SONAR_STEP_TIME;
  }

  update(dt: number) {
    this.age += dt;
  }

  /** Integer step the front has just reached, for firing reveal/mark events. */
  newlyReached(): number[] {
    const front = Math.floor(this.frontDist());
    const out: number[] = [];
    for (let s = this.frontFired + 1; s <= front && s <= this.maxStep; s++) out.push(s);
    this.frontFired = Math.max(this.frontFired, Math.min(front, this.maxStep));
    return out;
  }

  /** True once the front has passed a given tile distance. */
  hasReached(dist: number): boolean {
    return this.frontDist() >= dist;
  }

  done(): boolean {
    // Alive until the crest has traveled its full range plus the mark lifetime.
    return this.age > (this.maxStep + SONAR_TRAIL) * SONAR_STEP_TIME + SONAR_MARK_TIME;
  }
}
