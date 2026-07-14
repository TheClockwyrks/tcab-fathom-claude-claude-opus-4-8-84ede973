// Maze generator + validator for Fathom.
// Builds a mirror-symmetric, looped, one-tile-wide corridor board on the 36x18
// grid using a randomized symmetric spanning tree + light braid over a node
// lattice spaced 3 apart (so corridor runs read 3-5 tiles long), carves a
// central den with a single gate + exit stem and a horizontal wrap tunnel, then
// validates every constraint from specs/playfield.md and reports the openness /
// corridor-length metrics. Searches seeds for a board in range and prints it.

const W = 36,
  H = 18;
const WALL = 0,
  OPEN = 1,
  DEN = 2,
  GATE = 3;
const WRAP_ROW = 11;

// Lattice: nodes every 3 tiles, symmetric about the 17.5 centerline.
const nodeCols = [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34];
const nodeRows = [1, 4, 7, 10, 13, 16];
const nodeColSet = new Set(nodeCols);
const nodeRowSet = new Set(nodeRows);
const isNode = (r, c) => nodeRowSet.has(r) && nodeColSet.has(c);
// Den box (exempt from strict mirror / no-2x2; the one wide chamber).
const inDenBox = (r, c) => r >= 7 && r <= 10 && c >= 15 && c <= 20;

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const key = (r, c) => r * W + c;
const mirror = (r, c) => [r, W - 1 - c];

// Candidate edges: each node to its right (+3 col) and down (+3 row) neighbour.
function buildEdges() {
  const edges = [];
  for (const r of nodeRows)
    for (const c of nodeCols) {
      if (isNode(r, c + 3)) edges.push({ a: [r, c], b: [r, c + 3], pass: [[r, c + 1], [r, c + 2]] });
      if (isNode(r + 3, c)) edges.push({ a: [r, c], b: [r + 3, c], pass: [[r + 1, c], [r + 2, c]] });
    }
  for (const e of edges) {
    e.ma = mirror(...e.a);
    e.mb = mirror(...e.b);
    e.mpass = e.pass.map((p) => mirror(...p));
    e.selfMirror = key(...e.a) === key(...e.ma) && key(...e.b) === key(...e.mb);
  }
  return edges;
}

function generate(seed, LOOP_P) {
  const rand = mulberry32(seed);
  const g = Array.from({ length: H }, () => new Array(W).fill(WALL));

  const parent = new Map();
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a),
      rb = find(b);
    if (ra === rb) return false;
    parent.set(ra, rb);
    return true;
  };
  // Nodes not inside the den participate in the tree.
  const nodeIn = (r, c) => isNode(r, c) && !inDenBox(r, c);
  for (const r of nodeRows) for (const c of nodeCols) if (nodeIn(r, c)) parent.set(key(r, c), key(r, c));

  let edges = buildEdges().filter((e) => nodeIn(...e.a) && nodeIn(...e.b));

  const chosenSet = new Set();
  const nodeDeg = new Map();
  const bump = (r, c) => nodeDeg.set(key(r, c), (nodeDeg.get(key(r, c)) || 0) + 1);
  const openEdge = (e) => {
    if (chosenSet.has(e)) return;
    chosenSet.add(e);
    for (const [r, c] of [e.a, e.b, ...e.pass]) g[r][c] = OPEN;
    for (const [r, c] of [e.ma, e.mb, ...e.mpass]) g[r][c] = OPEN;
    bump(...e.a);
    bump(...e.b);
    if (!e.selfMirror) {
      bump(...e.ma);
      bump(...e.mb);
    }
  };

  // Force the horizontal centre crossings (self-mirror edges (r,16)-(r,19)) at a
  // few rows so both halves connect through the middle, and force the wrap-row
  // verticals at cols 1 and 34 so the tunnel joins the network.
  const forced = new Set();
  const forceEdge = (ar, ac, br, bc) => {
    const e = edges.find((x) => (x.a[0] === ar && x.a[1] === ac && x.b[0] === br && x.b[1] === bc));
    if (e) {
      union(key(...e.a), key(...e.b));
      if (!e.selfMirror) union(key(...e.ma), key(...e.mb));
      openEdge(e);
      forced.add(e);
    }
  };
  for (const r of [1, 4, 13, 16]) forceEdge(r, 16, r, 19); // centre crossings (avoid den rows 7,10)
  forceEdge(10, 1, 13, 1); // wrap col 1 stem (also mirrors to col 34)
  forceEdge(10, 34, 13, 34);

  // Randomized symmetric spanning tree over remaining edges.
  const rest = edges.filter((e) => !forced.has(e));
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  for (const e of rest) {
    const joins1 = find(key(...e.a)) !== find(key(...e.b));
    const joins2 = find(key(...e.ma)) !== find(key(...e.mb));
    if (joins1 || joins2) {
      union(key(...e.a), key(...e.b));
      union(key(...e.ma), key(...e.mb));
      openEdge(e);
    }
  }
  const remaining = () => edges.filter((e) => !chosenSet.has(e));
  const touches = (e, k) =>
    key(...e.a) === k || key(...e.b) === k || key(...e.ma) === k || key(...e.mb) === k;
  // Braid 1: kill dead-end nodes (deg 1) with one more edge each.
  for (let pass = 0; pass < 6; pass++) {
    const rem = remaining();
    for (const [k, d] of nodeDeg) {
      if (d >= 2) continue;
      const cand = rem.filter((e) => !chosenSet.has(e) && touches(e, k));
      if (cand.length) openEdge(cand[Math.floor(rand() * cand.length)]);
    }
  }
  // Braid 2: a few extra loops for richness.
  for (const e of remaining()) if (rand() < LOOP_P) openEdge(e);

  // --- Den: interior cols 16..19 rows 8..9, enclosed, single gate at col 17,
  // exit stem up col 17 into the row-4 centre corridor.
  for (let r = 7; r <= 10; r++) for (let c = 15; c <= 20; c++) g[r][c] = WALL;
  for (let r = 8; r <= 9; r++) for (let c = 16; c <= 19; c++) g[r][c] = DEN;
  g[7][17] = GATE;
  g[6][17] = OPEN;
  g[5][17] = OPEN; // stem reaches (4,17) which lies on the forced row-4 crossing

  // Wrap tunnel border openings.
  g[WRAP_ROW][0] = OPEN;
  g[WRAP_ROW][W - 1] = OPEN;
  g[WRAP_ROW][1] = OPEN;
  g[WRAP_ROW][W - 2] = OPEN;

  const openNeighbors = (r, c) => {
    const n = [];
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      let nr = r + dr,
        nc = c + dc;
      if (c === 0 && dc === -1 && r === WRAP_ROW) nc = W - 1;
      if (c === W - 1 && dc === 1 && r === WRAP_ROW) nc = 0;
      if (nr < 0 || nr >= H || nc < 0 || nc >= W) continue;
      if (g[nr][nc] !== WALL) n.push([nr, nc]);
    }
    return n;
  };
  // Repair: fill dead-end stubs (open tile with <2 open neighbours).
  let changed = true;
  while (changed) {
    changed = false;
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++)
        if (g[r][c] === OPEN && openNeighbors(r, c).length < 2) {
          g[r][c] = WALL;
          changed = true;
        }
  }
  return { g, openNeighbors };
}

function validate(g, openNeighbors) {
  const errors = [];
  const denExempt = (r, c) =>
    inDenBox(r, c) || inDenBox(r, W - 1 - c) || (r >= 5 && r <= 6 && (c === 17 || c === 18));
  for (let c = 0; c < W; c++) {
    if (g[0][c] !== WALL) errors.push(`top border c=${c}`);
    if (g[H - 1][c] !== WALL) errors.push(`bottom border c=${c}`);
  }
  for (let r = 0; r < H; r++) {
    if (r === WRAP_ROW) continue;
    if (g[r][0] !== WALL) errors.push(`left border r=${r}`);
    if (g[r][W - 1] !== WALL) errors.push(`right border r=${r}`);
  }
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      if (denExempt(r, c)) continue;
      if ((g[r][c] === WALL ? 0 : 1) !== (g[r][W - 1 - c] === WALL ? 0 : 1))
        errors.push(`asymmetry r=${r} c=${c}`);
    }
  for (let r = 0; r < H - 1; r++)
    for (let c = 0; c < W - 1; c++) {
      const cells = [[r, c], [r, c + 1], [r + 1, c], [r + 1, c + 1]];
      if (cells.every(([rr, cc]) => g[rr][cc] !== WALL) && !cells.some(([rr, cc]) => denExempt(rr, cc)))
        errors.push(`2x2 r=${r} c=${c}`);
    }
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++)
      if (g[r][c] === OPEN && openNeighbors(r, c).length < 2) errors.push(`dead end r=${r} c=${c}`);

  let start = null;
  for (let r = H - 2; r >= 9; r--)
    if (g[r][17] === OPEN && g[r][18] === OPEN) {
      start = [r, 17];
      break;
    }
  if (!start) errors.push("no centerline start");
  if (start) {
    const seen = new Set();
    const stack = [start];
    while (stack.length) {
      const [r, c] = stack.pop();
      if (seen.has(key(r, c))) continue;
      seen.add(key(r, c));
      for (const [nr, nc] of openNeighbors(r, c)) stack.push([nr, nc]);
    }
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++)
        if (g[r][c] === OPEN && !seen.has(key(r, c))) errors.push(`unreachable r=${r} c=${c}`);
    if (!openNeighbors(7, 17).some(([nr, nc]) => seen.has(key(nr, nc)))) errors.push("gate unreachable");
  }
  return { errors, start };
}

function metrics(g, openNeighbors) {
  const corridor = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (g[r][c] === OPEN) corridor.push([r, c]);
  let sumDeg = 0;
  const deg = new Map();
  for (const [r, c] of corridor) {
    const d = openNeighbors(r, c).length;
    deg.set(key(r, c), d);
    sumDeg += d;
  }
  const openness = sumDeg / corridor.length;
  const seenRun = new Set();
  const runs = [];
  for (const [r, c] of corridor) {
    if (deg.get(key(r, c)) !== 2 || seenRun.has(key(r, c))) continue;
    let len = 0;
    const st = [[r, c]];
    while (st.length) {
      const [rr, cc] = st.pop();
      if (seenRun.has(key(rr, cc)) || deg.get(key(rr, cc)) !== 2) continue;
      seenRun.add(key(rr, cc));
      len++;
      for (const [nr, nc] of openNeighbors(rr, cc)) st.push([nr, nc]);
    }
    runs.push(len);
  }
  const meanRun = runs.length ? runs.reduce((a, b) => a + b, 0) / runs.length : 0;
  return { openness, meanRun, count: corridor.length };
}

const target = process.argv[2] ? Number(process.argv[2]) : null;
if (target !== null && process.argv[3] === "export") {
  const LP = Number(process.argv[4]);
  const { g, openNeighbors } = generate(target, LP);
  const { errors, start } = validate(g, openNeighbors);
  const m = metrics(g, openNeighbors);
  if (errors.length) {
    console.error("refusing to export invalid board:", errors.slice(0, 8));
    process.exit(1);
  }
  const glyph = { [WALL]: "#", [OPEN]: ".", [DEN]: "o", [GATE]: "=" };
  const rows = g.map((row) => row.map((v) => glyph[v]).join(""));
  const out = `// AUTO-GENERATED by scripts/gen-maze.mjs (seed=${target}, LOOP_P=${LP}).
// Do not edit by hand; re-run: node scripts/gen-maze.mjs ${target} export ${LP}
// Legend: '#'=wall  '.'=open corridor  'o'=den interior  '='=den gate.
// Metrics: openness=${m.openness.toFixed(3)} meanRun=${m.meanRun.toFixed(3)} corridorTiles=${m.count}.
export const WRAP_ROW = ${WRAP_ROW};
export const START_TILE = { c: 17, r: ${start[0]} }; // forager start, centerline lower half
export const GATE_TILE = { c: 17, r: 7 };
export const BOARD: string[] = [
${rows.map((r) => "  " + JSON.stringify(r) + ",").join("\n")}
];
`;
  const { writeFileSync, mkdirSync } = await import("fs");
  mkdirSync("src/maze", { recursive: true });
  writeFileSync("src/maze/board.ts", out);
  console.log("wrote src/maze/board.ts");
  process.exit(0);
}
if (target !== null && process.argv[3] === "debug") {
  const LP = process.argv[4] ? Number(process.argv[4]) : 0.12;
  const { g, openNeighbors } = generate(target, LP);
  const { errors } = validate(g, openNeighbors);
  console.log("seed", target, "LOOP_P", LP, "errors", errors.length, errors.slice(0, 12));
  console.log(metrics(g, openNeighbors));
  const glyph = { [WALL]: "#", [OPEN]: ".", [DEN]: "o", [GATE]: "=" };
  console.log("\n" + g.map((row) => row.map((v) => glyph[v]).join("")).join("\n"));
  process.exit(0);
}

let best = null;
for (const LP of [0.06, 0.1, 0.14, 0.18]) {
  for (let seed = 1; seed <= 3000; seed++) {
    const { g, openNeighbors } = generate(seed, LP);
    const { errors, start } = validate(g, openNeighbors);
    if (errors.length) continue;
    const m = metrics(g, openNeighbors);
    if (m.openness < 2.12 || m.openness > 2.5) continue;
    if (m.meanRun < 2.9 || m.meanRun > 5) continue;
    if (m.count < 240) continue;
    const score = Math.abs(m.openness - 2.32) + Math.abs(m.meanRun - 3.4) * 0.2 - m.count * 0.004;
    if (!best || score < best.score) best = { seed, LP, g, m, start, score };
  }
}
if (!best) {
  console.log("No seed found.");
  process.exit(1);
}
console.log(`seed=${best.seed} LOOP_P=${best.LP}`);
console.log(`corridor tiles: ${best.m.count}`);
console.log(`openness: ${best.m.openness.toFixed(3)}  [2.1-2.5]`);
console.log(`mean run: ${best.m.meanRun.toFixed(3)}  [3-5]`);
console.log(`start: r=${best.start[0]} c=17/18`);
const glyph = { [WALL]: "#", [OPEN]: ".", [DEN]: "o", [GATE]: "=" };
console.log("\n" + best.g.map((row) => row.map((v) => glyph[v]).join("")).join("\n"));
