import { Maze, Tile, Dir, OPPOSITE, WRAP_ROW, START_TILE } from "../maze/maze";
import { Mover } from "./mover";
import { Rng } from "../rng";
import { Audio } from "../audio";
import { Input } from "../input";
import { Predator, Lanternjaw, Gloamfin, Flarefish, PredCtx } from "./predators";
import { Drifter } from "./drifter";
import { SonarPulse } from "./sonar";
import { computeLight } from "./visibility";
import {
  SIM_DT,
  TILE,
  GRID_COLS,
  tileCenterX,
  tileCenterY,
  FORAGER_SPEED,
  BRIGHT_PER_PLANKTON,
  BRIGHT_HOLD,
  BRIGHT_HALFLIFE,
  lightRadius,
  SONAR_COOLDOWN,
  sonarRange,
  SONAR_MARK_TIME,
  INK_COOLDOWN,
  INK_RADIUS,
  INK_LINGER,
  SCORE_PLANKTON,
  SCORE_DRIFTER,
  SCORE_CLEAR,
  START_LIVES,
  depthSpeedMult,
  COLORS,
  RELEASE_LANTERNJAW,
  RELEASE_GLOAMFIN,
  RELEASE_FLAREFISH,
  DRIFTER_SPAWN_INTERVAL,
  DRIFTER_MAX,
  FLARE_RADIUS,
  COUNTDOWN_TIME,
  CLEARED_TIME,
} from "../config";

export type GameState =
  | "title"
  | "howto"
  | "countdown"
  | "playing"
  | "paused"
  | "cleared"
  | "gameover";

export interface InkCloud {
  x: number;
  y: number;
  r: number;
  born: number;
  life: number;
}

const key = (c: number, r: number) => r * GRID_COLS + c;

export class Game {
  maze = new Maze();
  rng = new Rng(0xf00d);
  audio: Audio;
  input: Input;

  state: GameState = "title";
  menuIndex = 0;

  // Forager
  forager: Mover;
  facing: Dir = "up";
  G = 0; // brightness
  private holdTimer = 0;

  // Trench state
  depth = 1;
  score = 0;
  lives = START_LIVES;
  plankton = new Set<number>();
  revealed = new Uint8Array(GRID_COLS * this.maze.rows);
  litByLight = new Set<number>();

  // Actors
  predators: Predator[] = [];
  gloamfin!: Gloamfin;
  flarefish!: Flarefish;
  lanternjaw!: Lanternjaw;
  drifters: Drifter[] = [];
  pulses: SonarPulse[] = [];
  ink: InkCloud[] = [];
  predatorMark = new Map<Predator, number>(); // predator -> markedUntil (releaseClock)

  // Clocks / cooldowns
  releaseClock = 0; // resets each (re)start of play — drives release schedule
  private sonarReadyAt = 0;
  private inkReadyAt = 0;
  private driftSpawnAt = DRIFTER_SPAWN_INTERVAL;
  private countdownT = 0;
  private clearedT = 0;
  private accum = 0;

  constructor(audio: Audio, input: Input) {
    this.audio = audio;
    this.input = input;
    this.forager = new Mover(this.maze, START_TILE.c, START_TILE.r, FORAGER_SPEED);
  }

  // --- Setup helpers -------------------------------------------------------
  private buildTrench(fullReset: boolean) {
    if (fullReset) {
      this.revealed.fill(0);
      this.plankton.clear();
      for (let r = 0; r < this.maze.rows; r++) {
        for (let c = 0; c < GRID_COLS; c++) {
          if (this.maze.tile(c, r) !== Tile.Open) continue;
          if (r === WRAP_ROW && (c === 0 || c === GRID_COLS - 1)) continue; // wrap edges
          if (c === START_TILE.c && r === START_TILE.r) continue; // no instant glow
          this.plankton.add(key(c, r));
        }
      }
      this.drifters = [];
      this.driftSpawnAt = DRIFTER_SPAWN_INTERVAL;
    }
    this.resetActors();
  }

  private resetActors() {
    this.forager.x = tileCenterX(START_TILE.c);
    this.forager.y = tileCenterY(START_TILE.r);
    this.forager.dir = "none";
    this.facing = "up";
    this.G = 0;
    this.holdTimer = 0;
    this.pulses = [];
    this.ink = [];
    this.predatorMark.clear();
    this.releaseClock = 0;
    this.sonarReadyAt = 0;
    this.inkReadyAt = 0;

    this.lanternjaw = new Lanternjaw(this.maze, 17, 8);
    this.gloamfin = new Gloamfin(this.maze, 18, 8);
    this.flarefish = new Flarefish(this.maze, 17, 9);
    this.lanternjaw.releaseTime = RELEASE_LANTERNJAW;
    this.gloamfin.releaseTime = RELEASE_GLOAMFIN;
    this.flarefish.releaseTime = RELEASE_FLAREFISH;
    this.predators = [this.lanternjaw, this.gloamfin, this.flarefish];
  }

  private startNewGame() {
    this.depth = 1;
    this.score = 0;
    this.lives = START_LIVES;
    this.buildTrench(true);
    this.beginCountdown();
  }

  private beginCountdown() {
    this.state = "countdown";
    this.countdownT = 0;
  }

  // --- Public control (menus, from main loop) ------------------------------
  handleActions() {
    const actions = this.input.drain();
    for (const a of actions) {
      if (a === "mute") this.audio.toggleMute();
      switch (this.state) {
        case "title":
          if (a === "up" || a === "down") {
            this.menuIndex = (this.menuIndex + 1) % 2;
            this.audio.menuMove();
          } else if (a === "confirm") {
            this.audio.menuConfirm();
            if (this.menuIndex === 0) this.startNewGame();
            else this.state = "howto";
          }
          break;
        case "howto":
          if (a === "back" || a === "confirm") {
            this.state = "title";
            this.audio.menuMove();
          }
          break;
        case "playing":
          if (a === "pause") {
            this.state = "paused";
            this.menuIndex = 0;
            this.audio.menuMove();
          } else if (a === "sonar") {
            this.emitSonar();
          } else if (a === "ink") {
            this.dropInk();
          }
          break;
        case "paused":
          if (a === "up") {
            this.menuIndex = (this.menuIndex + 2) % 3;
            this.audio.menuMove();
          } else if (a === "down") {
            this.menuIndex = (this.menuIndex + 1) % 3;
            this.audio.menuMove();
          } else if (a === "pause" || a === "back") {
            this.state = "playing";
          } else if (a === "confirm") {
            this.audio.menuConfirm();
            if (this.menuIndex === 0) this.state = "playing";
            else if (this.menuIndex === 1) this.startNewGame();
            else this.state = "title";
          }
          break;
        case "gameover":
          if (a === "up" || a === "down") {
            this.menuIndex = (this.menuIndex + 1) % 2;
            this.audio.menuMove();
          } else if (a === "confirm") {
            this.audio.menuConfirm();
            if (this.menuIndex === 0) this.startNewGame();
            else this.state = "title";
          }
          break;
        default:
          break;
      }
    }
  }

  // --- Fixed-step advance --------------------------------------------------
  advance(dtReal: number) {
    this.handleActions();
    this.accum += Math.min(dtReal, 0.25);
    while (this.accum >= SIM_DT) {
      this.tick(SIM_DT);
      this.accum -= SIM_DT;
    }
  }

  private tick(dt: number) {
    switch (this.state) {
      case "countdown":
        this.countdownT += dt;
        if (this.countdownT >= COUNTDOWN_TIME) this.state = "playing";
        // keep predators frozen in den during countdown
        break;
      case "playing":
        this.tickPlaying(dt);
        break;
      case "cleared":
        this.clearedT += dt;
        if (this.clearedT >= CLEARED_TIME) this.nextDepth();
        break;
      default:
        break;
    }
  }

  private nextDepth() {
    this.depth++;
    this.buildTrench(true);
    this.beginCountdown();
    this.audio.descend();
  }

  private tickPlaying(dt: number) {
    this.releaseClock += dt;

    // 1) Forager movement (buffered turn + instant reversal).
    const want = this.input.desiredDir();
    if (want !== "none" && this.forager.dir !== "none" && want === OPPOSITE[this.forager.dir]) {
      this.forager.reverse();
    }
    this.forager.step(dt, (c, r, dir) => {
      const w = this.input.desiredDir();
      if (w !== "none") {
        const n = this.maze.neighbor(c, r, w as Exclude<Dir, "none">);
        if (this.maze.foragerPassable(n.c, n.r)) return w;
      }
      if (dir !== "none") {
        const n = this.maze.neighbor(c, r, dir as Exclude<Dir, "none">);
        if (this.maze.foragerPassable(n.c, n.r)) return dir;
      }
      return "none";
    });
    if (this.forager.dir !== "none") this.facing = this.forager.dir;

    // 2) Eat plankton on the tile the centre now occupies.
    const cell = this.forager.occupantCell();
    const k = key(cell.c, cell.r);
    let ate = false;
    if (this.plankton.has(k)) {
      this.plankton.delete(k);
      this.score += SCORE_PLANKTON;
      ate = true;
      this.audio.eat();
    }

    // 3) Brightness hold/decay.
    if (ate) {
      this.G = Math.min(1, this.G + BRIGHT_PER_PLANKTON);
      this.holdTimer = BRIGHT_HOLD;
    } else if (this.holdTimer > 0) {
      this.holdTimer -= dt;
    } else {
      this.G *= Math.pow(0.5, dt / BRIGHT_HALFLIFE);
      if (this.G < 0.001) this.G = 0;
    }

    // 4) Passive light reveals + records the lit set.
    const V = lightRadius(this.G);
    this.litByLight = computeLight(this.maze, this.forager.x, this.forager.y, V);
    for (const tk of this.litByLight) this.revealed[tk] = 1;

    // 5) Ink lifetime.
    this.ink = this.ink.filter((c2) => this.releaseClock - c2.born < c2.life);
    const inkClouds = this.ink.map((c2) => ({ x: c2.x, y: c2.y, r: c2.r }));

    // 6) Sonar pulses: age, reveal, mark/catch.
    this.updatePulses(dt, cell);

    // 7) Predators.
    const ctx: PredCtx = {
      maze: this.maze,
      rng: this.rng,
      now: this.releaseClock,
      dt,
      forager: { c: cell.c, r: cell.r, x: this.forager.x, y: this.forager.y },
      G: this.G,
      depthMult: depthSpeedMult(this.depth),
      inkClouds,
      spawnPulse: (oc, or, color, source, reveals, lostYou) => {
        this.pulses.push(new SonarPulse(this.maze, oc, or, sonarRange(this.depth), color, source, reveals, lostYou));
      },
      audio: this.audio,
    };
    for (const p of this.predators) p.update(ctx);

    // 8) Flare reveals a disc through walls while blooming.
    if (this.flarefish.isBlooming()) {
      this.revealFlareDisc(this.flarefish.x, this.flarefish.y);
    }

    // 9) Drifters.
    this.updateDrifters(dt);

    // 10) Contact -> lose a life.
    for (const p of this.predators) {
      if (p.state === "den") continue;
      const dx = p.x - this.forager.x;
      const dy = p.y - this.forager.y;
      if (dx * dx + dy * dy < 20 * 20) {
        this.loseLife();
        return;
      }
    }

    // 11) Trench cleared?
    if (this.plankton.size === 0) {
      this.state = "cleared";
      this.clearedT = 0;
      this.score += SCORE_CLEAR;
      this.audio.descend();
    }
  }

  private updatePulses(dt: number, foragerCell: { c: number; r: number }) {
    for (const pulse of this.pulses) {
      pulse.update(dt);
      const steps = pulse.newlyReached();
      if (pulse.source === "forager" && pulse.reveals) {
        for (const s of steps) {
          for (const t of pulse.byDist.get(s) ?? []) this.revealed[key(t.c, t.r)] = 1;
          for (const w of pulse.wallTiles) if (w.dist === s) this.revealed[key(w.c, w.r)] = 1;
        }
        // Mark Gloamfin / Flarefish caught by the front (never the amber Lanternjaw).
        for (const p of [this.gloamfin, this.flarefish]) {
          if (p.state === "den") continue;
          const pc = p.mover.occupantCell();
          const d = pulse.distMap.get(key(pc.c, pc.r));
          if (d !== undefined && pulse.hasReached(d)) {
            this.predatorMark.set(p, this.releaseClock + SONAR_MARK_TIME);
          }
        }
        // Your sonar reaching the Gloamfin hands it a fix on you.
        if (!pulse.gloHeard && this.gloamfin.state !== "den") {
          const gc = this.gloamfin.mover.occupantCell();
          const d = pulse.distMap.get(key(gc.c, gc.r));
          if (d !== undefined && pulse.hasReached(d)) {
            pulse.gloHeard = true;
            this.gloamfin.acquire(this.makeCtx(dt), { c: foragerCell.c, r: foragerCell.r });
          }
        }
      }
      if (pulse.source === "gloamfin" && !pulse.caughtForager) {
        const d = pulse.distMap.get(key(foragerCell.c, foragerCell.r));
        if (d !== undefined && pulse.hasReached(d)) {
          pulse.caughtForager = true;
          if (this.gloamfin.state !== "den")
            this.gloamfin.acquire(this.makeCtx(dt), { c: foragerCell.c, r: foragerCell.r });
        }
      }
    }
    this.pulses = this.pulses.filter((p) => !p.done());
  }

  private makeCtx(dt: number): PredCtx {
    const cell = this.forager.occupantCell();
    return {
      maze: this.maze,
      rng: this.rng,
      now: this.releaseClock,
      dt,
      forager: { c: cell.c, r: cell.r, x: this.forager.x, y: this.forager.y },
      G: this.G,
      depthMult: depthSpeedMult(this.depth),
      inkClouds: this.ink.map((c2) => ({ x: c2.x, y: c2.y, r: c2.r })),
      spawnPulse: () => {},
      audio: this.audio,
    };
  }

  private revealFlareDisc(cx: number, cy: number) {
    const R = FLARE_RADIUS;
    const range = Math.ceil(R / TILE) + 1;
    const c0 = Math.floor((cx - 64) / TILE);
    const r0 = Math.floor((cy - 80) / TILE);
    for (let r = r0 - range; r <= r0 + range; r++)
      for (let c = c0 - range; c <= c0 + range; c++) {
        if (!this.maze.inBounds(c, r)) continue;
        const dx = tileCenterX(c) - cx;
        const dy = tileCenterY(r) - cy;
        if (dx * dx + dy * dy <= R * R) this.revealed[key(c, r)] = 1;
      }
  }

  private updateDrifters(dt: number) {
    // Spawn cadence tops up to DRIFTER_MAX while plankton remain.
    if (this.plankton.size > 0 && this.releaseClock >= this.driftSpawnAt) {
      this.driftSpawnAt = this.releaseClock + DRIFTER_SPAWN_INTERVAL;
      if (this.drifters.length < DRIFTER_MAX) {
        this.drifters.push(new Drifter(this.maze, 17, 6)); // enter at the gate mouth
      }
    }
    for (const d of this.drifters) d.update(this.maze, this.rng, dt);
    // Eat drifter on contact.
    for (let i = this.drifters.length - 1; i >= 0; i--) {
      const d = this.drifters[i];
      const dx = d.x - this.forager.x;
      const dy = d.y - this.forager.y;
      if (dx * dx + dy * dy < 16 * 16) {
        this.drifters.splice(i, 1);
        this.score += SCORE_DRIFTER;
        this.audio.bonus();
      }
    }
  }

  private emitSonar() {
    if (this.sonarCooldownFrac() < 1) return;
    const cell = this.forager.occupantCell();
    this.pulses.push(
      new SonarPulse(this.maze, cell.c, cell.r, sonarRange(this.depth), COLORS.sonar, "forager", true, false)
    );
    this.sonarReadyAt = this.releaseClock + SONAR_COOLDOWN;
    this.audio.sonar();
  }

  private dropInk() {
    if (this.inkCooldownFrac() < 1) return;
    this.ink.push({
      x: this.forager.x,
      y: this.forager.y,
      r: INK_RADIUS,
      born: this.releaseClock,
      life: INK_LINGER,
    });
    this.inkReadyAt = this.releaseClock + INK_COOLDOWN;
    this.audio.ink();
  }

  private loseLife() {
    this.audio.caught();
    this.lives -= 1;
    if (this.lives < 0) {
      this.state = "gameover";
      this.menuIndex = 0;
      return;
    }
    // Reset the attempt: forager to start, predators to den, drifters cleared.
    this.forager.x = tileCenterX(START_TILE.c);
    this.forager.y = tileCenterY(START_TILE.r);
    this.forager.dir = "none";
    this.facing = "up";
    this.G = 0;
    this.holdTimer = 0;
    this.pulses = [];
    this.ink = [];
    this.drifters = [];
    this.predatorMark.clear();
    for (const p of this.predators) p.resetToDen();
    this.releaseClock = 0;
    this.sonarReadyAt = 0;
    this.inkReadyAt = 0;
    this.driftSpawnAt = DRIFTER_SPAWN_INTERVAL;
    this.beginCountdown();
  }

  // --- Readouts for HUD / render ------------------------------------------
  sonarCooldownFrac(): number {
    if (this.sonarReadyAt === 0) return 1;
    const left = this.sonarReadyAt - this.releaseClock;
    return left <= 0 ? 1 : Math.max(0, 1 - left / SONAR_COOLDOWN);
  }
  inkCooldownFrac(): number {
    if (this.inkReadyAt === 0) return 1;
    const left = this.inkReadyAt - this.releaseClock;
    return left <= 0 ? 1 : Math.max(0, 1 - left / INK_COOLDOWN);
  }
  countdownNumber(): number {
    return Math.max(1, Math.ceil(COUNTDOWN_TIME - this.countdownT));
  }
  isPredatorMarked(p: Predator): boolean {
    const until = this.predatorMark.get(p);
    return until !== undefined && this.releaseClock < until;
  }
}
