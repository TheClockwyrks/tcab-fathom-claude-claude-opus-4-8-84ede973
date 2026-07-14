import { Game } from "../sim/game";
import { Assets, facingPair } from "../assets";
import { Tile, Dir } from "../maze/maze";
import { SonarPulse } from "../sim/sonar";
import { Predator } from "../sim/predators";
import {
  STAGE_W,
  STAGE_H,
  TILE,
  GRID_COLS,
  ORIGIN_X,
  ORIGIN_Y,
  tileCenterX,
  tileCenterY,
  COLORS,
  FONT,
  lightRadius,
  visionRadius,
  FLARE_RADIUS,
  ALERT_TIME,
  DIVE_LABEL,
  SONAR_TRAIL,
} from "../config";

const key = (c: number, r: number) => r * GRID_COLS + c;
const DIR_ANGLE: Record<string, number> = { right: 0, down: 90, left: 180, up: 270, none: 0 };

export class Renderer {
  ctx: CanvasRenderingContext2D;
  assets: Assets;

  constructor(ctx: CanvasRenderingContext2D, assets: Assets) {
    this.ctx = ctx;
    this.assets = assets;
    ctx.imageSmoothingEnabled = false;
  }

  render(game: Game) {
    const ctx = this.ctx;
    ctx.fillStyle = COLORS.fog;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    switch (game.state) {
      case "title":
        this.drawTitle(game);
        break;
      case "howto":
        this.drawHowTo();
        break;
      case "playing":
      case "countdown":
      case "paused":
      case "cleared":
        this.drawTrench(game);
        this.drawHud(game);
        if (game.state === "countdown") this.drawCountdown(game);
        if (game.state === "paused") this.drawPause(game);
        if (game.state === "cleared") this.drawCleared(game);
        break;
      case "gameover":
        this.drawTrench(game, true);
        this.drawGameOver(game);
        break;
    }
  }

  // ---- Trench ------------------------------------------------------------
  private drawTrench(game: Game, dim = false) {
    const ctx = this.ctx;
    const fx = game.forager.x;
    const fy = game.forager.y;
    const R = visionRadius(game.G);
    const V = lightRadius(game.G);

    // Vision-circle mask: terrain, plankton, amber lights, and bodies are drawn
    // only inside the circle; everything beyond is left as flat fog.
    ctx.save();
    ctx.beginPath();
    ctx.arc(fx, fy, R, 0, Math.PI * 2);
    ctx.clip();

    this.drawTerrain(game, false);
    this.drawPlankton(game);
    this.drawForagerGlow(fx, fy, V, R);
    this.drawAmberLights(game);
    this.drawBodies(game, false);

    ctx.restore();

    // Flare — a second, full-vision circle drawn on top of the blackout.
    const ff = game.flarefish;
    if (ff && ff.flareState !== "idle") this.drawFlare(game);

    // Enemy effects on top of the mask (visible beyond the vision circle).
    for (const p of game.pulses) this.drawSonarPulse(p);
    this.drawInk(game);
    this.drawAlerts(game);

    // The forager is always visible at the centre.
    this.drawForager(game);

    if (dim) {
      ctx.fillStyle = "rgba(3,6,12,0.55)";
      ctx.fillRect(0, ORIGIN_Y - 80, STAGE_W, STAGE_H);
    }
  }

  private tileBrightness(game: Game, c: number, r: number, fullLight: boolean): number {
    if (!game.maze.inBounds(c, r)) return 0;
    if (!game.revealed[key(c, r)]) return 0;
    if (fullLight) return 1;
    return game.litByLight.has(key(c, r)) ? 1 : 0.42;
  }

  private drawTerrain(game: Game, fullLight: boolean) {
    const ctx = this.ctx;
    const t = this.assets.trench;
    for (let r = 0; r < game.maze.rows; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const b = this.tileBrightness(game, c, r, fullLight);
        if (b <= 0) continue;
        const tile = game.maze.tile(c, r);
        let frame: number;
        if (tile === Tile.Wall) frame = game.maze.wallBitmask(c, r);
        else if (tile === Tile.Gate) frame = 18;
        else frame = 16;
        const img = t[frame];
        const px = ORIGIN_X + c * TILE;
        const py = ORIGIN_Y + r * TILE;
        if (img) ctx.drawImage(img, px, py, TILE, TILE);
        if (b < 1) {
          ctx.fillStyle = `rgba(3,6,12,${1 - b})`;
          ctx.fillRect(px, py, TILE, TILE);
        }
      }
    }
  }

  private drawPlankton(game: Game, fullLight = false) {
    const ctx = this.ctx;
    ctx.save();
    for (const k of game.plankton) {
      const c = k % GRID_COLS;
      const r = (k - c) / GRID_COLS;
      const b = this.tileBrightness(game, c, r, fullLight);
      if (b <= 0) continue;
      const x = tileCenterX(c);
      const y = tileCenterY(r);
      ctx.globalAlpha = b;
      ctx.fillStyle = COLORS.plankton;
      ctx.shadowColor = COLORS.plankton;
      ctx.shadowBlur = b >= 1 ? 8 : 3;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawForagerGlow(fx: number, fy: number, V: number, R: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const g1 = ctx.createRadialGradient(fx, fy, 0, fx, fy, R);
    g1.addColorStop(0, "rgba(70,240,224,0.16)");
    g1.addColorStop(0.5, "rgba(70,240,224,0.05)");
    g1.addColorStop(1, "rgba(70,240,224,0)");
    ctx.fillStyle = g1;
    ctx.beginPath();
    ctx.arc(fx, fy, R, 0, Math.PI * 2);
    ctx.fill();
    const g2 = ctx.createRadialGradient(fx, fy, 0, fx, fy, V);
    g2.addColorStop(0, "rgba(70,240,224,0.28)");
    g2.addColorStop(1, "rgba(70,240,224,0)");
    ctx.fillStyle = g2;
    ctx.beginPath();
    ctx.arc(fx, fy, V, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private amberMote(x: number, y: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const g = ctx.createRadialGradient(x, y, 0, x, y, 22);
    g.addColorStop(0, "rgba(255,209,102,0.95)");
    g.addColorStop(0.35, "rgba(255,180,80,0.5)");
    g.addColorStop(1, "rgba(255,160,60,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,240,200,0.95)";
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // The always-visible amber lights (drifters + Lanternjaw bulb). In Kindle they
  // are clipped to the vision circle (drawn within the mask by the caller).
  private drawAmberLights(game: Game) {
    for (const d of game.drifters) this.amberMote(d.x, d.y);
    if (game.lanternjaw && game.lanternjaw.state !== "den") this.amberMote(game.lanternjaw.x, game.lanternjaw.y);
  }

  private spriteFrameFor(dir: Dir, animTime: number, fps: number): number {
    const [a, b] = facingPair(dir);
    return Math.floor(animTime * fps) % 2 === 0 ? a : b;
  }

  private drawSprite(img: HTMLImageElement | undefined, x: number, y: number) {
    if (!img) return;
    this.ctx.drawImage(img, Math.round(x - 16), Math.round(y - 16), TILE, TILE);
  }

  private predatorVisible(game: Game, p: Predator): boolean {
    if (p.state === "den") return false;
    const cell = p.mover.occupantCell();
    if (game.litByLight.has(key(cell.c, cell.r))) return true;
    if (game.isPredatorMarked(p)) return true;
    if (p.alertTimer > 0) return true;
    return this.inFlare(game, p.x, p.y);
  }

  private inFlare(game: Game, x: number, y: number): boolean {
    const ff = game.flarefish;
    if (!ff || ff.flareState !== "bloom") return false;
    const dx = x - ff.x;
    const dy = y - ff.y;
    return dx * dx + dy * dy <= FLARE_RADIUS * FLARE_RADIUS;
  }

  private drawBodies(game: Game, fullLight: boolean) {
    // Drifter jellyfish bodies (up close, in light or flare).
    for (const d of game.drifters) {
      const cell = d.mover.occupantCell();
      if (fullLight || game.litByLight.has(key(cell.c, cell.r)) || this.inFlare(game, d.x, d.y)) {
        const frame = Math.floor(d.animTime * 8) % 8;
        this.drawSprite(this.assets.drifter[frame], d.x, d.y);
      }
    }
    // Predator bodies.
    for (const p of game.predators) {
      const vis = fullLight || this.predatorVisible(game, p);
      if (!vis) continue;
      this.drawPredatorBody(p);
    }
  }

  private drawPredatorBody(p: Predator) {
    if (p.kind === "lanternjaw") {
      if (p.state === "wander" || p.state === "leaving") {
        const frame = 8 + (Math.floor(p.animTime * 8) % 8);
        this.drawSprite(this.assets.lanternjaw[frame], p.x, p.y);
      } else {
        this.drawSprite(this.assets.lanternjaw[this.spriteFrameFor(p.dir, p.animTime, 7)], p.x, p.y);
      }
    } else if (p.kind === "gloamfin") {
      this.drawSprite(this.assets.gloamfin[this.spriteFrameFor(p.dir, p.animTime, 7)], p.x, p.y);
    } else {
      this.drawSprite(this.assets.flarefish[this.spriteFrameFor(p.dir, p.animTime, 7)], p.x, p.y);
    }
  }

  private drawForager(game: Game) {
    const moving = game.forager.dir !== "none" && game.state === "playing";
    const frame = moving ? this.spriteFrameFor(game.facing, performanceNow() / 1000, 9) : facingPair(game.facing)[0];
    // small glow behind the sprite
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const g = ctx.createRadialGradient(game.forager.x, game.forager.y, 0, game.forager.x, game.forager.y, 20);
    g.addColorStop(0, "rgba(70,240,224,0.5)");
    g.addColorStop(1, "rgba(70,240,224,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(game.forager.x, game.forager.y, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    this.drawSprite(this.assets.glimmerfin[frame], game.forager.x, game.forager.y);
  }

  // ---- Flare -------------------------------------------------------------
  private drawFlare(game: Game) {
    const ff = game.flarefish;
    const ctx = this.ctx;
    // Charge telegraph glow.
    if (ff.flareState === "charge") {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const prog = ff.flareT / 0.5;
      const rad = 20 + 30 * prog;
      const g = ctx.createRadialGradient(ff.x, ff.y, 0, ff.x, ff.y, rad);
      g.addColorStop(0, `rgba(255,180,120,${0.5 * prog})`);
      g.addColorStop(1, "rgba(255,140,80,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ff.x, ff.y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // Bloom / fade reveal a full-light disc through walls (a second vision circle).
    let scale = 1;
    let frame = 5;
    if (ff.flareState === "bloom") {
      const p = ff.flareT / 1.0;
      frame = p < 0.4 ? 3 : p < 0.8 ? 4 : 5;
      scale = 0.7 + 0.3 * Math.min(1, p * 2);
    } else {
      const p = ff.flareT / 0.4;
      frame = p < 0.5 ? 6 : 7;
      scale = 1 - 0.4 * p;
    }
    const R = FLARE_RADIUS * scale;

    ctx.save();
    ctx.beginPath();
    ctx.arc(ff.x, ff.y, R, 0, Math.PI * 2);
    ctx.clip();
    this.drawTerrain(game, true);
    this.drawPlankton(game, true);
    this.drawBodies(game, true);
    for (const d of game.drifters) this.amberMote(d.x, d.y);
    if (game.lanternjaw.state !== "den") this.amberMote(game.lanternjaw.x, game.lanternjaw.y);
    ctx.restore();

    // Bloom sprite, composited additively over the disc.
    const img = this.assets.flareBloom[frame];
    if (img) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const size = R * 2.2;
      ctx.drawImage(img, ff.x - size / 2, ff.y - size / 2, size, size);
      ctx.restore();
    }
  }

  // ---- Sonar wavefront ---------------------------------------------------
  private drawSonarPulse(p: SonarPulse) {
    const ctx = this.ctx;
    const front = p.frontDist();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    ctx.shadowColor = p.color;
    for (const t of p.tiles) {
      const behind = front - t.dist;
      if (behind < 0 || behind > SONAR_TRAIL) continue;
      // Brightest right at the leading edge, fading behind it.
      const edge = 1 - behind / SONAR_TRAIL;
      const alpha = Math.max(0, edge) * (0.55 + 0.45 * edge);
      const x = tileCenterX(t.c);
      const y = tileCenterY(t.r);
      ctx.strokeStyle = withAlpha(p.color, alpha);
      ctx.lineWidth = 2.5 + 2.5 * edge;
      ctx.shadowBlur = 6 * edge;
      ctx.beginPath();
      if (t.dist === 0) {
        ctx.arc(x, y, 12, 0, Math.PI * 2);
      } else {
        const ca = (DIR_ANGLE[t.from] * Math.PI) / 180;
        ctx.arc(x, y, 13, ca - Math.PI / 2.6, ca + Math.PI / 2.6);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- Ink ---------------------------------------------------------------
  private drawInk(game: Game) {
    const ctx = this.ctx;
    for (const c of game.ink) {
      const age = game.releaseClock - c.born;
      const fade = 1 - Math.max(0, (age - c.life + 0.6) / 0.6);
      const a = 0.9 * Math.max(0, Math.min(1, fade));
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
      g.addColorStop(0, `rgba(11,10,31,${a})`);
      g.addColorStop(0.7, `rgba(11,10,31,${a * 0.8})`);
      g.addColorStop(1, "rgba(11,10,31,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---- Detection alerts --------------------------------------------------
  private drawAlerts(game: Game) {
    const ctx = this.ctx;
    for (const p of game.predators) {
      if (p.alertTimer <= 0) continue;
      const prog = 1 - p.alertTimer / ALERT_TIME;
      const color = p.kind === "gloamfin" ? COLORS.gloamfin : p.kind === "flarefish" ? COLORS.flarefish : COLORS.lanternjaw;
      // draw the predator body lit even outside the light
      this.drawPredatorBody(p);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const rad = 14 + 70 * prog;
      ctx.strokeStyle = withAlpha(color, (1 - prog) * 0.9);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 26);
      g.addColorStop(0, withAlpha(color, (1 - prog) * 0.7));
      g.addColorStop(1, withAlpha(color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // ---- HUD ---------------------------------------------------------------
  private drawHud(game: Game) {
    const ctx = this.ctx;
    // Top strip
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.text;
    ctx.font = `bold 44px ${FONT}`;
    ctx.fillText(pad(game.score, 5), 40, 42);

    ctx.textAlign = "right";
    ctx.font = `20px ${FONT}`;
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText(spaced(DIVE_LABEL), STAGE_W - 40, 42);

    // Bottom strip
    // Lives as forager icons
    for (let i = 0; i < game.lives; i++) {
      const img = this.assets.glimmerfin[0];
      if (img) ctx.drawImage(img, 40 + i * 30, STAGE_H - 42, 22, 22);
    }
    // Depth
    ctx.textAlign = "right";
    ctx.font = `22px ${FONT}`;
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText(spaced(`DEPTH ${game.depth}`), STAGE_W - 40, STAGE_H - 32);

    // Gauges
    this.drawGauge("SONAR", 490, STAGE_H - 38, game.sonarCooldownFrac(), COLORS.sonar);
    this.drawGauge("INK", 660, STAGE_H - 38, game.inkCooldownFrac(), COLORS.gloamfin);
  }

  private drawGauge(label: string, x: number, y: number, frac: number, color: string) {
    const ctx = this.ctx;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `16px ${FONT}`;
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText(label, x, y);
    const bx = x + label.length * 11 + 12;
    const bw = 90;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(bx, y - 5, bw, 10);
    ctx.fillStyle = frac >= 1 ? color : withAlpha(color, 0.6);
    ctx.fillRect(bx, y - 5, bw * frac, 10);
    if (frac >= 1) {
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 8;
      ctx.fillRect(bx, y - 5, bw, 10);
      ctx.restore();
    }
  }

  // ---- Menus / overlays --------------------------------------------------
  private drawTitleBg(game: Game) {
    // A faint dark slice of trench behind the menu (walls only, very dim).
    const ctx = this.ctx;
    const t = this.assets.trench;
    ctx.save();
    ctx.globalAlpha = 0.08;
    for (let r = 0; r < game.maze.rows; r++)
      for (let c = 0; c < GRID_COLS; c++) {
        if (game.maze.tile(c, r) !== Tile.Wall) continue;
        const img = t[game.maze.wallBitmask(c, r)];
        if (img) ctx.drawImage(img, ORIGIN_X + c * TILE, ORIGIN_Y + r * TILE, TILE, TILE);
      }
    ctx.restore();
  }

  private drawTitle(game: Game) {
    const ctx = this.ctx;
    this.drawTitleBg(game);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ctx.save();
    ctx.shadowColor = COLORS.forager;
    ctx.shadowBlur = 30;
    ctx.fillStyle = COLORS.forager;
    ctx.font = `bold 120px ${FONT}`;
    ctx.fillText("FATHOM", STAGE_W / 2, 210);
    ctx.restore();

    ctx.fillStyle = COLORS.textDim;
    ctx.font = `28px ${FONT}`;
    ctx.fillText(spaced("HUNT IN THE DARK"), STAGE_W / 2, 300);

    const items = ["DIVE", "HOW TO PLAY"];
    this.drawMenu(items, game.menuIndex, 410, 60);

    ctx.fillStyle = COLORS.textDim;
    ctx.font = `18px ${FONT}`;
    ctx.fillText(spaced("UP / DOWN  MOVE      ENTER  SELECT      M  MUTE"), STAGE_W / 2, 670);
  }

  private drawMenu(items: string[], index: number, y0: number, gap: number) {
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    items.forEach((it, i) => {
      const y = y0 + i * gap;
      const sel = i === index;
      ctx.font = `${sel ? "bold 40px" : "34px"} ${FONT}`;
      ctx.fillStyle = sel ? COLORS.text : COLORS.textDim;
      ctx.fillText(spaced(it), STAGE_W / 2, y);
      if (sel) {
        ctx.fillStyle = COLORS.forager;
        ctx.fillText("▸", STAGE_W / 2 - measure(ctx, spaced(it)) / 2 - 34, y);
        ctx.fillText("◂", STAGE_W / 2 + measure(ctx, spaced(it)) / 2 + 34, y);
      }
    });
  }

  private drawHowTo() {
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = COLORS.forager;
    ctx.font = `bold 52px ${FONT}`;
    ctx.fillText(spaced("HOW TO PLAY"), STAGE_W / 2, 90);

    const lines: [string, string][] = [
      ["MOVE", "Arrow keys / WASD — slide along the corridors"],
      ["SONAR  (Space)", "Ping through corridors to reveal + find hunters — but you are HEARD"],
      ["INK  (Shift)", "A cloud that blinds the two hunters that see"],
      ["LIGHT vs SONAR", "Your glow lights a straight pocket; sonar bends around corners"],
      ["EAT", "Plankton brighten you: wider view, but the Lanternjaw finds you farther"],
      ["", ""],
      ["LANTERNJAW  (amber)", "Hunts your LIGHT. Its amber bulb always shows — go dim or ink it"],
      ["GLOAMFIN  (violet)", "Hunts your SOUND. Cut corners to shake it; ink is useless"],
      ["FLAREFISH  (orange)", "Hunts in its FLARE. Don't stand in the bloom — ink breaks it"],
      ["AMBER GLIMMERS", "A drifter is 200 pts — but may be the Lanternjaw's bulb. Gamble."],
    ];
    ctx.textAlign = "left";
    let y = 170;
    for (const [k, v] of lines) {
      if (k) {
        ctx.font = `bold 22px ${FONT}`;
        ctx.fillStyle = colorForKey(k);
        ctx.fillText(k, 150, y);
        ctx.font = `19px ${FONT}`;
        ctx.fillStyle = COLORS.textDim;
        ctx.fillText(v, 460, y);
      }
      y += 44;
    }
    ctx.textAlign = "center";
    ctx.fillStyle = COLORS.text;
    ctx.font = `22px ${FONT}`;
    ctx.fillText(spaced("ESC / ENTER  —  BACK"), STAGE_W / 2, 675);
  }

  private overlayPanel(w: number, h: number) {
    const ctx = this.ctx;
    const x = (STAGE_W - w) / 2;
    const y = (STAGE_H - h) / 2;
    ctx.fillStyle = "rgba(6,12,20,0.92)";
    roundRect(ctx, x, y, w, h, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(70,240,224,0.25)";
    ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, w, h, 16);
    ctx.stroke();
    return { x, y };
  }

  private drawCountdown(game: Game) {
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(3,6,12,0.4)";
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.fillStyle = COLORS.textDim;
    ctx.font = `26px ${FONT}`;
    ctx.fillText(spaced("DIVE"), STAGE_W / 2, STAGE_H / 2 - 70);
    ctx.save();
    ctx.shadowColor = COLORS.forager;
    ctx.shadowBlur = 24;
    ctx.fillStyle = COLORS.forager;
    ctx.font = `bold 120px ${FONT}`;
    ctx.fillText(String(game.countdownNumber()), STAGE_W / 2, STAGE_H / 2 + 10);
    ctx.restore();
  }

  private drawPause(game: Game) {
    this.overlayPanel(460, 340);
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = COLORS.forager;
    ctx.font = `bold 48px ${FONT}`;
    ctx.fillText(spaced("PAUSED"), STAGE_W / 2, STAGE_H / 2 - 90);
    this.drawMenu(["RESUME", "RESTART", "QUIT TO MENU"], game.menuIndex, STAGE_H / 2 - 10, 56);
  }

  private drawCleared(game: Game) {
    const ctx = this.ctx;
    ctx.fillStyle = "rgba(3,6,12,0.55)";
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.save();
    ctx.shadowColor = COLORS.forager;
    ctx.shadowBlur = 24;
    ctx.fillStyle = COLORS.forager;
    ctx.font = `bold 64px ${FONT}`;
    ctx.fillText(spaced(`DEPTH ${game.depth} CLEARED`), STAGE_W / 2, STAGE_H / 2 - 20);
    ctx.restore();
    ctx.fillStyle = COLORS.textDim;
    ctx.font = `24px ${FONT}`;
    ctx.fillText(spaced("DESCENDING…"), STAGE_W / 2, STAGE_H / 2 + 50);
  }

  private drawGameOver(game: Game) {
    const { y } = this.overlayPanel(560, 400);
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cx = STAGE_W / 2;
    ctx.fillStyle = COLORS.textDim;
    ctx.font = `22px ${FONT}`;
    ctx.fillText(spaced("LOST IN THE DARK"), cx, y + 60);
    ctx.save();
    ctx.shadowColor = COLORS.forager;
    ctx.shadowBlur = 22;
    ctx.fillStyle = COLORS.forager;
    ctx.font = `bold 68px ${FONT}`;
    ctx.fillText(spaced("GAME OVER"), cx, y + 120);
    ctx.restore();
    ctx.fillStyle = COLORS.text;
    ctx.font = `40px ${FONT}`;
    ctx.fillText(spaced(`SCORE ${pad(game.score, 5)}`), cx, y + 185);
    ctx.fillStyle = COLORS.textDim;
    ctx.font = `24px ${FONT}`;
    ctx.fillText(spaced(`REACHED DEPTH ${game.depth}`), cx, y + 230);
    this.drawMenu(["PLAY AGAIN", "MENU"], game.menuIndex, y + 300, 52);
  }
}

// ---- small helpers -------------------------------------------------------
function performanceNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function pad(n: number, len: number): string {
  const s = Math.max(0, Math.floor(n)).toString();
  return s.length >= len ? s : "0".repeat(len - s.length) + s;
}
function spaced(s: string): string {
  return s.split("").join(" ");
}
function measure(ctx: CanvasRenderingContext2D, s: string): number {
  return ctx.measureText(s).width;
}
function withAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${a})`;
}
function colorForKey(k: string): string {
  if (k.startsWith("LANTERNJAW")) return COLORS.lanternjaw;
  if (k.startsWith("GLOAMFIN")) return COLORS.gloamfin;
  if (k.startsWith("FLAREFISH")) return COLORS.flarefish;
  if (k.startsWith("AMBER")) return COLORS.amber;
  return COLORS.forager;
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
