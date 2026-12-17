// Authoring helper: searches nearby node sizes until a puzzle has exactly one answer and its trap
// changes the answer. Prints the smallest changes found. Usage: node tools/tune.ts <level-id> [tries]
import { LEVELS } from '../src/content/levels.ts';
import { solve } from '../src/game/solver.ts';
import type { PuzzleLevel } from '../src/game/level.ts';

const id = process.argv[2], tries = +(process.argv[3] ?? 3000);
const l0 = LEVELS.find((l) => l.id === id) as PuzzleLevel;
if (!l0 || l0.kind !== 'puzzle') throw new Error('puzzle level id needed');
const rnd = (a: number[]) => a[Math.floor(Math.random() * a.length)];
const hits: { cost: number; desc: string }[] = [];
const seen = new Set<string>();
for (let t = 0; t < tries && hits.length < 6; t++) {
  const l: PuzzleLevel = { ...structuredClone({ ...l0, trap: undefined }), trap: l0.trap };
  let cost = 0;
  for (const n of l.nodes) {
    if (Math.random() < 0.5) continue;
    const dc = rnd([-1000, -500, 0, 0, 500, 1000]);
    const big = n.allocatable.memory >= 65536;
    const dm = big ? 0 : rnd([-2048, -1024, -512, 0, 0, 512, 1024, 2048]);
    const c = n.allocatable.cpu + dc, m = n.allocatable.memory + dm;
    if (c < 500 || m < 512) continue;
    n.capacity = { cpu: n.capacity.cpu + dc, memory: n.capacity.memory + dm };
    n.allocatable = { cpu: c, memory: m };
    cost += Math.abs(dc) / 500 + Math.abs(dm) / 512;
  }
  const key = l.nodes.map((n) => `${n.name}=${n.allocatable.cpu}/${n.allocatable.memory}`).join(' ');
  if (seen.has(key)) continue; seen.add(key);
  const s = solve(l, 2);
  if (s.length !== 1) continue;
  if (l.trap) { const ts = solve(l.trap.mutate(l), 2); if (ts.length === 1 && ts[0].key === s[0].key) continue; }
  hits.push({ cost, desc: `${key}\n   ${s[0].key}` });
}
hits.sort((a, b) => a.cost - b.cost);
console.log(hits.length ? hits.map((h) => `cost ${h.cost}: ${h.desc}`).join('\n') : 'no hit');
