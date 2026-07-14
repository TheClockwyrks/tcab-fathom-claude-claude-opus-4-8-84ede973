import { Maze, Dir, OPPOSITE } from "../maze/maze";
import { Mover } from "./mover";
import { Rng } from "../rng";
import { DRIFTER_SPEED } from "../config";

// A harmless bonus drifter: drifts the corridors at 64 px/s, choosing a random
// open direction at each junction (identical routing to a wandering Lanternjaw).
export class Drifter {
  readonly mover: Mover;
  animTime = 0;
  constructor(maze: Maze, c: number, r: number) {
    this.mover = new Mover(maze, c, r, DRIFTER_SPEED);
  }
  get x() {
    return this.mover.x;
  }
  get y() {
    return this.mover.y;
  }
  update(maze: Maze, rng: Rng, dt: number) {
    this.animTime += dt;
    this.mover.step(dt, (c, r, dir) => {
      const opts = maze.openNeighbors(c, r, (cc, rr) => maze.foragerPassable(cc, rr));
      const nonRev = opts.filter((d) => d !== OPPOSITE[dir]);
      const pool = nonRev.length ? nonRev : opts;
      if (pool.length === 0) return OPPOSITE[dir] as Dir;
      if (dir !== "none" && pool.length === 1) return pool[0];
      return rng.pick(pool);
    });
  }
}
