// Learning standard item 6, as a test: you can only win by understanding.
import { LEVELS, BOOTH } from '../src/content/levels.ts';
import type { PuzzleLevel } from '../src/game/level.ts';
import { answerBot, colourBot, greedyLegalBot, playWith, sizeBot, trialBot } from './bots.ts';
import { check, done } from './check.ts';

const puzzles = LEVELS.filter((l): l is PuzzleLevel => l.kind === 'puzzle');
const placing = puzzles.filter((l) => l.waves.some((w) => w.length));

for (const l of puzzles) {
  const p = playWith(l, answerBot, 'normal', true);
  check(p.phase === 'won' && p.stars() === 3, `${l.id}: following the answer wins with 3 stars (${p.phase}, ${p.stars()}★)`);
}

const rate = (name: string, strat: () => Parameters<typeof playWith>[1], diff: 'normal' | 'easy') => {
  const won = placing.filter((l) => playWith(l, strat(), diff).phase === 'won').map((l) => l.id);
  console.log(`     ${name} (${diff}) wins: ${won.join(' ') || 'none'}`);
  return won;
};
for (const diff of ['normal', 'easy'] as const) {
  const t = rate('trial-and-error bot', () => trialBot(), diff);
  const s = rate('size-only bot', () => sizeBot, diff);
  const c = rate('colour bot', () => colourBot, diff);
  const g = rate('greedy legal bot', () => greedyLegalBot, diff);
  const max = Math.floor(placing.length * 0.25);
  check(t.length <= max, `trial and error wins at most a quarter of the levels on ${diff} (${t.length}/${placing.length})`);
  check(s.length <= max, `size only wins at most a quarter on ${diff} (${s.length})`);
  check(c.length <= max, `matching colours wins at most a quarter on ${diff} (${c.length})`);
  check(g.length <= Math.floor(placing.length * 0.5), `knowing the filters but not planning wins at most half on ${diff} (${g.length})`);
  for (const id of BOOTH.filter((b) => puzzles.some((x) => x.id === b))) {
    check(!t.includes(id) && !s.includes(id) && !c.includes(id), `booth level ${id}: no blind bot wins it on ${diff}`);
  }
}

// Priority levels: a player who doesn't read priorities loses.
for (const l of puzzles.filter((x) => x.events.some((e) => e?.kind === 'preempt' && e.pod.preemptionPolicy !== 'Never'))) {
  const p = playWith(l, answerBot, 'expert', false);
  check(p.phase !== 'won', `${l.id}: guessing the preemption node and victims loses on expert`);
}
done();
