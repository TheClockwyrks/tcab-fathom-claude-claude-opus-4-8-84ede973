import { chromium } from "playwright";
import { startServer } from "./server.mjs";
import { readdir, rename, mkdir } from "fs/promises";

const proofDir = new URL("../proof/", import.meta.url).pathname;
const distDir = new URL("../dist", import.meta.url).pathname;
await mkdir(proofDir, { recursive: true });

const { server, base } = await startServer(distDir);
const browser = await chromium.launch({ args: ["--no-sandbox"] });

const T = (x, y) => ({ c: Math.floor((x - 64) / 32), r: Math.floor((y - 80) / 32) });

const state = (page) =>
  page.evaluate(() => {
    const g = window.fathom.game;
    const cell = g.forager.occupantCell();
    return {
      state: g.state,
      G: g.G,
      score: g.score,
      lives: g.lives,
      fx: g.forager.x,
      fy: g.forager.y,
      fc: cell.c,
      fr: cell.r,
      preds: g.predators.map((p) => {
        const pc = p.mover.occupantCell();
        return {
          k: p.kind,
          s: p.state,
          x: p.x,
          y: p.y,
          alert: p.alertTimer,
          marked: g.isPredatorMarked(p),
          bodyLit: g.litByLight.has(pc.r * g.maze.cols + pc.c),
        };
      }),
    };
  });

// Next arrow key to step toward a target tile, via the game's own pathfinder.
const nextKey = (page, tc, tr) =>
  page.evaluate(
    ([tc, tr]) => {
      const g = window.fathom.game;
      const cell = g.forager.occupantCell();
      const d = g.maze.pathNextDir(cell.c, cell.r, tc, tr, (c, r) => g.maze.foragerPassable(c, r));
      return { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", none: null }[d];
    },
    [tc, tr]
  );

function makeSteer(page) {
  let held = null;
  return {
    async set(dir) {
      if (dir === held) return;
      if (held) await page.keyboard.up(held);
      held = dir;
      if (dir) await page.keyboard.down(dir);
    },
    async release() {
      if (held) await page.keyboard.up(held);
      held = null;
    },
  };
}

const nearestReleased = (s, kinds = null) => {
  const rel = s.preds.filter((p) => p.s !== "den" && (!kinds || kinds.includes(p.k)));
  if (!rel.length) return null;
  return rel.sort((a, b) => Math.hypot(a.x - s.fx, a.y - s.fy) - Math.hypot(b.x - s.fx, b.y - s.fy))[0];
};

async function startPlaying(page) {
  await page.goto(base, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(2600);
}

async function moveVideo(dir, dest) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".webm"));
  if (files.length) await rename(dir + "/" + files[0], dest);
}

// ---------- Screenshots ---------------------------------------------------
async function screenshots() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(base, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: proofDir + "title.png" });

  await page.keyboard.press("Enter");
  await page.waitForTimeout(2600);
  const steer = makeSteer(page);

  // Roam toward the den centre and ping until a predator is clearly visible.
  let shot = false;
  for (let i = 0; i < 120 && !shot; i++) {
    const s = await state(page);
    if (s.state !== "playing") {
      await page.waitForTimeout(200);
      continue;
    }
    const target = nearestReleased(s) || { x: 640, y: 300 };
    const tt = T(target.x, target.y);
    await steer.set(await nextKey(page, tt.c, tt.r));
    if (i % 3 === 0) await page.keyboard.press("Space");
    // A clearly-drawn predator: lit body, sonar mark, or detection alert.
    const vis = s.preds.some((p) => p.s !== "den" && (p.marked || p.alert > 0 || p.bodyLit));
    if (vis && s.G > 0.3 && s.score >= 40) {
      await page.waitForTimeout(80);
      await page.screenshot({ path: proofDir + "gameplay.png" });
      shot = true;
    }
    await page.waitForTimeout(160);
  }
  if (!shot) await page.screenshot({ path: proofDir + "gameplay.png" });

  // Run out of lives -> game over: chase the Gloamfin down, stand still when close.
  for (let i = 0; i < 600; i++) {
    const s = await state(page);
    if (s.state === "gameover") break;
    if (s.state !== "playing") {
      await steer.release();
      await page.waitForTimeout(250);
      continue;
    }
    const target = nearestReleased(s, ["gloamfin"]) || nearestReleased(s);
    if (target) {
      const d = Math.hypot(target.x - s.fx, target.y - s.fy);
      if (d < 200 && i % 2 === 0) await page.keyboard.press("Space");
      if (d < 40) {
        await steer.release();
        await page.waitForTimeout(300);
      } else {
        const tt = T(target.x, target.y);
        await steer.set(await nextKey(page, tt.c, tt.r));
      }
    }
    await page.waitForTimeout(130);
  }
  await steer.release();
  await page.waitForFunction(() => window.fathom.game.state === "gameover", { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.screenshot({ path: proofDir + "game-over.png" });
  await page.close();
}

// ---------- Sonar clip ----------------------------------------------------
async function sonarClip() {
  const dir = proofDir + "_vid_sonar";
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir, size: { width: 1280, height: 720 } },
  });
  const page = await context.newPage();
  await startPlaying(page);
  const steer = makeSteer(page);

  // Keep a safe stand-off from a hunter (a few tiles, around bends) and ping on
  // its cadence so the wavefront floods the corridors and marks the hunter.
  for (let i = 0; i < 90; i++) {
    const s = await state(page);
    if (s.state !== "playing") {
      await page.waitForTimeout(200);
      continue;
    }
    const glo = nearestReleased(s, ["gloamfin", "flarefish"]);
    if (glo) {
      const d = Math.hypot(glo.x - s.fx, glo.y - s.fy);
      let tt;
      if (d < 150) {
        // too close — retreat to keep a few tiles of gap (safe + around a bend)
        tt = T(s.fx + (s.fx - glo.x) * 3, s.fy + (s.fy - glo.y) * 3);
        tt = { c: Math.max(1, Math.min(34, tt.c)), r: Math.max(1, Math.min(16, tt.r)) };
      } else {
        tt = T(glo.x, glo.y);
      }
      await steer.set(await nextKey(page, tt.c, tt.r));
      if (d > 110 && d < 300) await page.keyboard.press("Space"); // fires when off cooldown
    } else {
      const tt = T(640, 300);
      await steer.set(await nextKey(page, tt.c, tt.r));
      if (i % 5 === 0) await page.keyboard.press("Space");
    }
    await page.waitForTimeout(170);
  }
  await steer.release();
  await page.waitForTimeout(700);
  await page.close();
  await context.close();
  await moveVideo(dir, proofDir + "sonar.webm");
}

// ---------- Hunt clip -----------------------------------------------------
async function huntClip() {
  const dir = proofDir + "_vid_hunt";
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir, size: { width: 1280, height: 720 } },
  });
  const page = await context.newPage();
  await startPlaying(page);
  const steer = makeSteer(page);

  let sawChase = false;
  let fleeUntil = 0;
  for (let i = 0; i < 110; i++) {
    const s = await state(page);
    if (s.state !== "playing") break;
    const chasing = s.preds.find((p) => p.s === "chase" || p.alert > 0);
    if (chasing) {
      sawChase = true;
      fleeUntil = i + 22; // flee for a while to show the shake-off
    }
    const near = nearestReleased(s);
    if (i < fleeUntil && near) {
      // Flee: head away from the hunter, and ink to break sight hunters.
      const away = T(s.fx + (s.fx - near.x) * 3, s.fy + (s.fy - near.y) * 3);
      const tc = Math.max(1, Math.min(34, away.c));
      const tr = Math.max(1, Math.min(16, away.r));
      await steer.set(await nextKey(page, tc, tr));
      if (i % 8 === 0) {
        await page.keyboard.down("ShiftLeft");
        await page.keyboard.up("ShiftLeft");
      }
    } else if (near) {
      // Close in while bright to draw a hunter (and ping to fix the Gloamfin).
      const tt = T(near.x, near.y);
      await steer.set(await nextKey(page, tt.c, tt.r));
      const d = Math.hypot(near.x - s.fx, near.y - s.fy);
      if (d < 200 && i % 3 === 0) await page.keyboard.press("Space");
    } else {
      await steer.set(await nextKey(page, 17, 6));
    }
    await page.waitForTimeout(170);
    if (sawChase && i >= fleeUntil) break;
  }
  await steer.release();
  await page.waitForTimeout(600);
  await page.close();
  await context.close();
  await moveVideo(dir, proofDir + "hunt.webm");
}

await screenshots();
await sonarClip();
await huntClip();

await browser.close();
server.close();
console.log("capture complete");
