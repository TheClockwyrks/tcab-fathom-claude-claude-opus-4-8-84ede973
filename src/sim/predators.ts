import { Maze, Dir, OPPOSITE } from "../maze/maze";
import { Mover } from "./mover";
import { Rng } from "../rng";
import { Audio } from "../audio";
import { segmentClear } from "./visibility";
import {
  COLORS,
  TILE,
  tileCenterX,
  tileCenterY,
  lightSenseRange,
  LANTERNJAW_HUNT,
  LANTERNJAW_WANDER,
  LANTERNJAW_LINGER,
  GLOAMFIN_WANDER,
  GLOAMFIN_CHASE_CAP,
  GLOAMFIN_CORNER_SPEED,
  GLOAMFIN_RAMP_TIME,
  GLOAMFIN_HEAR_TILES,
  GLOAMFIN_PING_INTERVAL,
  GLOAMFIN_LOSTYOU_DELAY,
  GLOAMFIN_PING_FLOOR,
  GLOAMFIN_GIVEUP,
  FLAREFISH_SPEED,
  FLAREFISH_LINGER,
  FLARE_INTERVAL,
  FLARE_CHARGE,
  FLARE_BLOOM,
  FLARE_RADIUS,
  ALERT_TIME,
} from "../config";

export type PredKind = "lanternjaw" | "gloamfin" | "flarefish";
export type PredState = "den" | "leaving" | "wander" | "chase" | "search";

export interface PredCtx {
  maze: Maze;
  rng: Rng;
  now: number;
  dt: number;
  forager: { c: number; r: number; x: number; y: number };
  G: number;
  depthMult: number;
  inkClouds: { x: number; y: number; r: number }[];
  spawnPulse: (
    oc: number,
    or: number,
    color: string,
    source: "gloamfin",
    reveals: boolean,
    lostYou: boolean
  ) => void;
  audio: Audio;
}

const EXIT_TILE = { c: 17, r: 6 }; // corridor tile just above the den gate

export abstract class Predator {
  readonly kind: PredKind;
  readonly mover: Mover;
  state: PredState = "den";
  fix: { c: number; r: number } | null = null;
  releaseTime: number;
  alertTimer = 0; // >0: recently acquired -> drawn lit + flash
  animTime = 0;
  protected spawnC: number;
  protected spawnR: number;
  protected linger = 0;
  private prevDir: Dir = "none";

  constructor(maze: Maze, kind: PredKind, c: number, r: number, releaseTime: number) {
    this.kind = kind;
    this.mover = new Mover(maze, c, r, 60);
    this.spawnC = c;
    this.spawnR = r;
    this.releaseTime = releaseTime;
  }

  resetToDen() {
    this.mover.x = tileCenterX(this.spawnC);
    this.mover.y = tileCenterY(this.spawnR);
    this.mover.dir = "none";
    this.state = "den";
    this.fix = null;
    this.alertTimer = 0;
    this.linger = 0;
    this.prevDir = "none";
  }

  get x() {
    return this.mover.x;
  }
  get y() {
    return this.mover.y;
  }
  get dir() {
    return this.mover.dir;
  }

  protected blinded(ctx: PredCtx): boolean {
    // Inside a cloud, or the line to the forager crosses one.
    for (const cloud of ctx.inkClouds) {
      const dx = this.x - cloud.x;
      const dy = this.y - cloud.y;
      if (dx * dx + dy * dy <= cloud.r * cloud.r) return true;
      if (lineHitsCircle(this.x, this.y, ctx.forager.x, ctx.forager.y, cloud.x, cloud.y, cloud.r))
        return true;
    }
    return false;
  }

  protected wanderDecide(ctx: PredCtx, c: number, r: number, dir: Dir): Dir {
    const opts = ctx.maze.openNeighbors(c, r, (cc, rr) => ctx.maze.foragerPassable(cc, rr));
    const nonRev = opts.filter((d) => d !== OPPOSITE[dir]);
    const pool = nonRev.length ? nonRev : opts;
    if (pool.length === 0) return OPPOSITE[dir];
    if (dir !== "none" && pool.length === 1) return pool[0];
    return ctx.rng.pick(pool);
  }

  protected pursueDecide(ctx: PredCtx, c: number, r: number, tc: number, tr: number, dir: Dir): Dir {
    const nd = ctx.maze.pathNextDir(c, r, tc, tr, (cc, rr) => ctx.maze.predatorPassable(cc, rr));
    if (nd !== "none") return nd;
    if (dir !== "none") {
      const n = ctx.maze.neighbor(c, r, dir as Exclude<Dir, "none">);
      if (ctx.maze.predatorPassable(n.c, n.r)) return dir;
    }
    return this.wanderDecide(ctx, c, r, dir);
  }

  // Turn around mid-corridor to keep pursuing a target behind us.
  protected maybeReverseToward(ctx: PredCtx, tc: number, tr: number) {
    if (this.mover.dir === "none" || this.mover.atCenter()) return;
    const cell = this.mover.occupantCell();
    const nd = ctx.maze.pathNextDir(cell.c, cell.r, tc, tr, (cc, rr) =>
      ctx.maze.predatorPassable(cc, rr)
    );
    if (nd !== "none" && nd === OPPOSITE[this.mover.dir]) this.mover.reverse();
  }

  protected atFixTile(): boolean {
    if (!this.fix) return false;
    const cell = this.mover.occupantCell();
    return cell.c === this.fix.c && cell.r === this.fix.r;
  }

  protected baseUpdate(ctx: PredCtx, decide: (c: number, r: number, dir: Dir) => Dir) {
    this.animTime += ctx.dt;
    if (this.alertTimer > 0) this.alertTimer -= ctx.dt;
    this.prevDir = this.mover.dir;
    this.mover.step(ctx.dt, decide);
    // Corner detection (perpendicular turn, not a free reversal).
    const nd = this.mover.dir;
    if (this.prevDir !== "none" && nd !== "none" && nd !== this.prevDir && nd !== OPPOSITE[this.prevDir]) {
      this.onCorner(ctx);
    }
  }

  protected onCorner(_ctx: PredCtx) {}

  abstract update(ctx: PredCtx): void;
}

function lineHitsCircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  rad: number
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((cx - ax) * dx + (cy - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = ax + dx * t;
  const py = ay + dy * t;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey <= rad * rad;
}

// --- The Lanternjaw: hunts your light. Wanders as a drifter look-alike. -------
export class Lanternjaw extends Predator {
  constructor(maze: Maze, c: number, r: number) {
    super(maze, "lanternjaw", c, r, 0);
  }

  update(ctx: PredCtx) {
    // Release from den
    if (this.state === "den") {
      if (ctx.now >= this.releaseTime) this.state = "leaving";
    }
    if (this.state !== "den") this.sense(ctx);

    // Speed by state (wander disguise speed ignores depth; chase scales).
    if (this.state === "chase") this.mover.speed = LANTERNJAW_HUNT * ctx.depthMult;
    else if (this.state === "leaving") this.mover.speed = LANTERNJAW_WANDER;
    else this.mover.speed = LANTERNJAW_WANDER;

    if (this.state === "chase" && this.fix) this.maybeReverseToward(ctx, this.fix.c, this.fix.r);

    this.baseUpdate(ctx, (c, r, dir) => {
      if (this.state === "den") return "none";
      if (this.state === "leaving") {
        if (r < 7) {
          this.state = "wander";
          return this.wanderDecide(ctx, c, r, dir);
        }
        return this.pursueDecide(ctx, c, r, EXIT_TILE.c, EXIT_TILE.r, dir);
      }
      if (this.state === "chase" && this.fix) return this.pursueDecide(ctx, c, r, this.fix.c, this.fix.r, dir);
      return this.wanderDecide(ctx, c, r, dir);
    });
  }

  private sense(ctx: PredCtx) {
    if (this.state === "leaving" || this.state === "den") return;
    const R = lightSenseRange(ctx.G);
    const dx = ctx.forager.x - this.x;
    const dy = ctx.forager.y - this.y;
    const inRange = dx * dx + dy * dy <= R * R;
    const clear = inRange && !this.blinded(ctx) && segmentClear(ctx.maze, this.x, this.y, ctx.forager.x, ctx.forager.y);
    if (clear) {
      const reverse = this.state !== "chase";
      this.fix = { c: ctx.forager.c, r: ctx.forager.r };
      this.state = "chase";
      this.linger = LANTERNJAW_LINGER;
      if (reverse && this.fix) this.maybeReverseToward(ctx, this.fix.c, this.fix.r);
    } else if (this.state === "chase") {
      this.linger -= ctx.dt;
      if (this.linger <= 0) this.state = "wander";
      // else keep pathing to last-known fix
    }
  }
}

// --- The Flarefish: silent, hunts your light + its flare. --------------------
export class Flarefish extends Predator {
  flareState: "idle" | "charge" | "bloom" | "fade" = "idle";
  flareT = 0;
  private flareTimer = 0;

  constructor(maze: Maze, c: number, r: number) {
    super(maze, "flarefish", c, r, 0); // releaseTime set by game
  }

  resetToDen() {
    super.resetToDen();
    this.flareState = "idle";
    this.flareT = 0;
    this.flareTimer = 0;
  }

  isBlooming(): boolean {
    return this.flareState === "bloom";
  }

  update(ctx: PredCtx) {
    if (this.state === "den") {
      if (ctx.now >= this.releaseTime) this.state = "leaving";
    }
    this.mover.speed = FLAREFISH_SPEED * ctx.depthMult;
    if (this.state === "leaving") this.mover.speed = FLAREFISH_SPEED * ctx.depthMult;

    if (this.state !== "den" && this.state !== "leaving") {
      this.senseLight(ctx);
      this.updateFlare(ctx);
    }

    if (this.state === "chase" && this.fix) this.maybeReverseToward(ctx, this.fix.c, this.fix.r);

    this.baseUpdate(ctx, (c, r, dir) => {
      if (this.state === "den") return "none";
      if (this.state === "leaving") {
        if (r < 7) {
          this.state = "wander";
          this.flareTimer = 0;
          return this.wanderDecide(ctx, c, r, dir);
        }
        return this.pursueDecide(ctx, c, r, EXIT_TILE.c, EXIT_TILE.r, dir);
      }
      if (this.state === "chase" && this.fix) return this.pursueDecide(ctx, c, r, this.fix.c, this.fix.r, dir);
      return this.wanderDecide(ctx, c, r, dir);
    });
  }

  private acquire(ctx: PredCtx) {
    const was = this.state;
    this.fix = { c: ctx.forager.c, r: ctx.forager.r };
    this.state = "chase";
    this.linger = FLAREFISH_LINGER;
    this.flareState = "idle";
    this.flareT = 0;
    if (was !== "chase") {
      this.alertTimer = ALERT_TIME;
      ctx.audio.alert();
      if (this.fix) this.maybeReverseToward(ctx, this.fix.c, this.fix.r);
    }
  }

  private senseLight(ctx: PredCtx) {
    const R = lightSenseRange(ctx.G);
    const dx = ctx.forager.x - this.x;
    const dy = ctx.forager.y - this.y;
    const clear =
      dx * dx + dy * dy <= R * R &&
      !this.blinded(ctx) &&
      segmentClear(ctx.maze, this.x, this.y, ctx.forager.x, ctx.forager.y);
    if (clear) this.acquire(ctx);
    else if (this.state === "chase") {
      if (this.blinded(ctx)) {
        this.state = "wander";
        this.flareTimer = 0;
        return;
      }
      this.linger -= ctx.dt;
      if (this.linger <= 0) {
        this.state = "wander";
        this.flareTimer = 0; // re-arm flare on a full timer
      }
    }
  }

  private updateFlare(ctx: PredCtx) {
    if (this.state === "chase") {
      this.flareState = "idle";
      return;
    }
    switch (this.flareState) {
      case "idle":
        this.flareTimer += ctx.dt;
        if (this.flareTimer >= FLARE_INTERVAL) {
          this.flareState = "charge";
          this.flareT = 0;
        }
        break;
      case "charge":
        this.flareT += ctx.dt;
        if (this.flareT >= FLARE_CHARGE) {
          this.flareState = "bloom";
          this.flareT = 0;
          ctx.audio.flare();
        }
        break;
      case "bloom": {
        this.flareT += ctx.dt;
        // Flare lock: caught anywhere inside the moving disc at any moment.
        const dx = ctx.forager.x - this.x;
        const dy = ctx.forager.y - this.y;
        if (dx * dx + dy * dy <= FLARE_RADIUS * FLARE_RADIUS && !this.blinded(ctx)) {
          this.acquire(ctx);
          return;
        }
        if (this.flareT >= FLARE_BLOOM) {
          this.flareState = "fade";
          this.flareT = 0;
        }
        break;
      }
      case "fade":
        this.flareT += ctx.dt;
        if (this.flareT >= 0.4) {
          this.flareState = "idle";
          this.flareTimer = 0;
        }
        break;
    }
  }
}

// --- The Gloamfin: eyeless, hunts your sound. --------------------------------
export class Gloamfin extends Predator {
  private chaseSpeed = GLOAMFIN_CHASE_CAP;
  private nextPingAt = GLOAMFIN_PING_INTERVAL;
  private lastPingAt = -100;
  private searchTimer = 0;
  private lostYouFired = false;
  private hearingLocked = false;

  constructor(maze: Maze, c: number, r: number) {
    super(maze, "gloamfin", c, r, 0); // releaseTime set by game
  }

  resetToDen() {
    super.resetToDen();
    this.chaseSpeed = GLOAMFIN_CHASE_CAP;
    this.nextPingAt = GLOAMFIN_PING_INTERVAL;
    this.lastPingAt = -100;
    this.searchTimer = 0;
    this.lostYouFired = false;
    this.hearingLocked = false;
  }

  // Called by the game when a ping's front reaches the forager (its own ping) or
  // when the forager's sonar front reaches the Gloamfin — every path fires alert.
  acquire(ctx: PredCtx, tile: { c: number; r: number }) {
    const was = this.state;
    this.fix = { c: tile.c, r: tile.r };
    this.state = "chase";
    if (was !== "chase") {
      this.alertTimer = ALERT_TIME;
      ctx.audio.alert();
      this.maybeReverseToward(ctx, tile.c, tile.r);
    }
  }

  protected onCorner(_ctx: PredCtx) {
    if (this.state === "chase") this.chaseSpeed = GLOAMFIN_CORNER_SPEED;
  }

  update(ctx: PredCtx) {
    if (this.state === "den") {
      if (ctx.now >= this.releaseTime) this.state = "leaving";
    }

    if (this.state !== "den" && this.state !== "leaving") {
      this.sense(ctx);
      this.emitPings(ctx);
    }

    // Speed: chase ramps back to cap after each corner; wander/search flat.
    if (this.state === "chase") {
      this.chaseSpeed = Math.min(
        GLOAMFIN_CHASE_CAP,
        this.chaseSpeed + ((GLOAMFIN_CHASE_CAP - GLOAMFIN_CORNER_SPEED) / GLOAMFIN_RAMP_TIME) * ctx.dt
      );
      this.mover.speed = this.chaseSpeed * ctx.depthMult;
    } else {
      this.mover.speed = GLOAMFIN_WANDER * ctx.depthMult;
    }

    if (this.state === "chase" && this.fix) this.maybeReverseToward(ctx, this.fix.c, this.fix.r);

    this.baseUpdate(ctx, (c, r, dir) => {
      if (this.state === "den") return "none";
      if (this.state === "leaving") {
        if (r < 7) {
          this.state = "wander";
          return this.wanderDecide(ctx, c, r, dir);
        }
        return this.pursueDecide(ctx, c, r, EXIT_TILE.c, EXIT_TILE.r, dir);
      }
      if (this.state === "chase" && this.fix) return this.pursueDecide(ctx, c, r, this.fix.c, this.fix.r, dir);
      return this.wanderDecide(ctx, c, r, dir); // wander & search both cast about
    });
  }

  private sense(ctx: PredCtx) {
    const dx = ctx.forager.x - this.x;
    const dy = ctx.forager.y - this.y;
    const hearR = GLOAMFIN_HEAR_TILES * TILE;
    this.hearingLocked = dx * dx + dy * dy <= hearR * hearR;
    if (this.hearingLocked) {
      const was = this.state;
      this.fix = { c: ctx.forager.c, r: ctx.forager.r };
      this.state = "chase";
      this.searchTimer = 0;
      this.lostYouFired = false;
      if (was !== "chase") {
        this.alertTimer = ALERT_TIME;
        ctx.audio.alert();
        this.maybeReverseToward(ctx, this.fix.c, this.fix.r);
      }
      return;
    }
    if (this.state === "chase" && this.atFixTile()) {
      // Reached where the ping heard you and you are gone -> search.
      this.state = "search";
      this.searchTimer = 0;
      this.lostYouFired = false;
    }
    if (this.state === "search") {
      this.searchTimer += ctx.dt;
      if (this.searchTimer >= GLOAMFIN_GIVEUP) {
        this.state = "wander";
        this.fix = null;
      }
    }
  }

  private emitPings(ctx: PredCtx) {
    if (this.hearingLocked) return; // silent while it already has you
    const sinceLast = ctx.now - this.lastPingAt;
    const cell = this.mover.occupantCell();
    // Guaranteed "lost you" ping after the search delay (respecting the floor).
    if (this.state === "search" && !this.lostYouFired && this.searchTimer >= GLOAMFIN_LOSTYOU_DELAY) {
      if (sinceLast >= GLOAMFIN_PING_FLOOR) {
        ctx.spawnPulse(cell.c, cell.r, COLORS.lostYou, "gloamfin", false, true);
        ctx.audio.lostYouPing();
        this.lastPingAt = ctx.now;
        this.nextPingAt = ctx.now + GLOAMFIN_PING_INTERVAL;
        this.lostYouFired = true;
        return;
      }
    }
    // Ordinary periodic violet ping.
    if (ctx.now >= this.nextPingAt && sinceLast >= GLOAMFIN_PING_FLOOR) {
      ctx.spawnPulse(cell.c, cell.r, COLORS.gloamfin, "gloamfin", false, false);
      ctx.audio.predatorPing();
      this.lastPingAt = ctx.now;
      this.nextPingAt = ctx.now + GLOAMFIN_PING_INTERVAL;
    }
  }
}
