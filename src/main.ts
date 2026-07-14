import { loadAssets } from "./assets";
import { Audio } from "./audio";
import { Input } from "./input";
import { Game } from "./sim/game";
import { Renderer } from "./render/renderer";
import { STAGE_W, STAGE_H, COLORS } from "./config";

async function boot() {
  const canvas = document.getElementById("stage") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;

  const audio = new Audio();
  const input = new Input(window);
  const game = new Game(audio, input);
  // Expose the live game for verification/instrumentation harnesses.
  (window as unknown as { fathom: unknown }).fathom = { game };

  // Unlock audio on the first real interaction (autoplay policy).
  const unlock = () => audio.unlock();
  window.addEventListener("keydown", unlock, { once: false });
  window.addEventListener("pointerdown", unlock, { once: false });

  let cw = 0;
  let ch = 0;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cw = Math.floor(window.innerWidth * dpr);
    ch = Math.floor(window.innerHeight * dpr);
    canvas.width = cw;
    canvas.height = ch;
  }
  window.addEventListener("resize", resize);
  resize();

  const assets = await loadAssets();
  const renderer = new Renderer(ctx, assets);

  let last = performance.now();
  function frame(now: number) {
    const dt = (now - last) / 1000;
    last = now;
    game.advance(dt);

    // Letterbox: fit the 1280x720 stage into the window, centered.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = COLORS.fog;
    ctx.fillRect(0, 0, cw, ch);
    const scale = Math.min(cw / STAGE_W, ch / STAGE_H);
    const ox = (cw - STAGE_W * scale) / 2;
    const oy = (ch - STAGE_H * scale) / 2;
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    ctx.imageSmoothingEnabled = false;
    renderer.render(game);

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error("Fathom failed to start:", err);
  const canvas = document.getElementById("stage") as HTMLCanvasElement | null;
  if (canvas) {
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#e6edf3";
      ctx.font = "20px monospace";
      ctx.fillText("Failed to start — see console.", 20, 40);
    }
  }
});
