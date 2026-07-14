// Loads the provided sprite/tile sheets. Every URL is resolved by Vite's glob
// so it stays page-relative under any base path (specs/assets.md). Each folder
// under assets/ is a set of per-frame PNGs named <index>.png.

type Sheet = HTMLImageElement[];

const modules = import.meta.glob("../assets/**/*.png", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load ${url}`));
    img.src = url;
  });
}

export interface Assets {
  glimmerfin: Sheet;
  lanternjaw: Sheet;
  gloamfin: Sheet;
  flarefish: Sheet;
  drifter: Sheet; // may be its own folder, else the Lanternjaw disguise frames
  flareBloom: Sheet;
  trench: Sheet;
}

export async function loadAssets(): Promise<Assets> {
  const byFolder: Record<string, { i: number; url: string }[]> = {};
  for (const [path, url] of Object.entries(modules)) {
    const m = path.match(/assets\/([^/]+)\/(\d+)\.png$/);
    if (!m) continue;
    const folder = m[1];
    (byFolder[folder] ||= []).push({ i: Number(m[2]), url });
  }

  const loadSheet = async (folder: string): Promise<Sheet> => {
    const entries = (byFolder[folder] || []).sort((a, b) => a.i - b.i);
    const imgs = await Promise.all(entries.map((e) => loadImage(e.url)));
    return imgs;
  };

  const [glimmerfin, lanternjaw, gloamfin, flarefish, flareBloom, trench] = await Promise.all([
    loadSheet("glimmerfin"),
    loadSheet("lanternjaw"),
    loadSheet("gloamfin"),
    loadSheet("flarefish"),
    loadSheet("flare-bloom"),
    loadSheet("trench-walls"),
  ]);

  // The drifter jellyfish is pixel-identical to the Lanternjaw's disguise frames
  // (8..15). Use its own folder if present, else derive it from the Lanternjaw.
  let drifter = await loadSheet("drifter");
  if (drifter.length === 0) drifter = lanternjaw.slice(8, 16);

  return { glimmerfin, lanternjaw, gloamfin, flarefish, drifter, flareBloom, trench };
}

// Facing -> the two-frame chomp/swim pair, for the sprite sheets that pack four
// facings as consecutive pairs (down, up, left, right).
export function facingPair(dir: "up" | "down" | "left" | "right" | "none"): [number, number] {
  switch (dir) {
    case "up":
      return [2, 3];
    case "left":
      return [4, 5];
    case "right":
      return [6, 7];
    default:
      return [0, 1]; // down / stopped
  }
}
