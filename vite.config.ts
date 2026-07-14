import { defineConfig } from "vite";

// Relative base is essential: the built site is served from a per-run sub-path,
// so every emitted JS/CSS/asset URL must resolve relative to the page, never the
// origin root. See specs/assets.md.
export default defineConfig({
  base: "./",
  build: {
    outDir: "dist",
    assetsInlineLimit: 0,
    target: "es2020",
  },
});
