// Players used by the tests. The answer bot follows the solver's answer; the others stand for
// players who don't read the YAML: they must lose (learning standard item 6).
import { Play, type Difficulty } from '../src/game/play.ts';
import { kindOf } from '../src/game/solver.ts';
import { filterNode, requests, used } from '../src/game/model.ts';
import type { PuzzleLevel } from '../src/game/level.ts';

export type Strategy = (p: Play) => { pod: string; node: string } | null;

/** Plays a level to the end with a placement strategy. Preemption steps use the given chooser or the answer. */
export function playWith(level: PuzzleLevel, pick: Strategy, diff: Difficulty = 'normal', cheatPreempt = false): Play {
  const p = new Play(level, diff);
  for (let guard = 0; guard < 400; guard++) {
    if (p.phase === 'won' || p.phase === 'rolledBack') break;
    if (p.phase === 'preemptNode' || p.phase === 'preemptVictims') {
      const pp = p.pendingPreempt!;
      if (cheatPreempt) {
        if (p.phase === 'preemptNode') p.choosePreemptNode(pp.node);
        if (p.phase === 'preemptVictims') p.chooseVictims(pp.victims.map((v) => v.name));
      } else {
        // A player who doesn't read priorities: the first node, its first pod.
        const n = p.cluster.nodes[0].name;
        if (p.phase === 'preemptNode') { p.choosePreemptNode(n); continue; }
        p.chooseVictims([p.podsOn(pp.node)[0].name]);
      }
      continue;
    }
    if (p.canSchedule()) {
      const r = p.schedule();
      if (!r.ok) { p.retryWave(); if (p.phase === 'placing') { /* a strategy that keeps failing ends here */ p.phase = 'rolledBack'; } }
      continue;
    }
    const m = pick(p);
    if (!m) { // nothing it wants to do: it gives up on the wave
      p.phase = 'rolledBack'; break;
    }
    p.tryPlace(m.pod, m.node);
  }
  return p;
}

/** Follows the solver's answer. */
export const answerBot: Strategy = (p) => {
  const h = p.hint();
  if (!h) return null;
  if (h.undo) { p.undoMove(); return answerBot(p); }
  return h;
};

/** Tries every node in order for the first pod in the queue, learning only from refusals. */
export function trialBot(): Strategy {
  const tried = new Map<string, number>();
  return (p) => {
    const pod = p.queue.find((q) => !p.mayWait(q));
    if (!pod) return null;
    const i = tried.get(pod.name) ?? 0;
    if (i >= p.cluster.nodes.length) return null;
    tried.set(pod.name, i + 1);
    return { pod: pod.name, node: p.cluster.nodes[i].name };
  };
}

/** Ignores every rule except size, and takes a pod's size as the biggest CPU number in its YAML
 * (limits included): biggest pod onto the node with the most free CPU. */
const looksBig = (q: Play['queue'][number]) => Math.max(requests(q).cpu, q.resources.limits?.cpu ?? 0);
export const sizeBot: Strategy = (p) => {
  const pod = [...p.queue].filter((q) => !p.mayWait(q)).sort((a, b) => looksBig(b) - looksBig(a))[0];
  if (!pod) return null;
  const free = (n: string) => p.node(n).allocatable.cpu - used(p.cluster, n).cpu;
  const node = [...p.cluster.nodes].sort((a, b) => free(b.name) - free(a.name))[0];
  return { pod: pod.name, node: node.name };
};

/** Matches colours: keeps pods of the same app apart, otherwise first node with CPU room. */
export const colourBot: Strategy = (p) => {
  const pod = p.queue.find((q) => !p.mayWait(q));
  if (!pod) return null;
  const free = (n: string) => p.node(n).allocatable.cpu - used(p.cluster, n).cpu;
  const ok = p.cluster.nodes.filter((n) => free(n.name) >= requests(pod).cpu && !p.podsOn(n.name).some((x) => kindOf(x) === kindOf(pod)));
  return { pod: pod.name, node: (ok[0] ?? p.cluster.nodes[0]).name };
};

/** Knows every filter (never refused) but places greedily without planning: legal is not enough. */
export const greedyLegalBot: Strategy = (p) => {
  const pod = p.queue.find((q) => p.cluster.nodes.some((n) => filterNode(q, n, p.cluster).length === 0));
  if (!pod) return null;
  const n = p.cluster.nodes.find((x) => filterNode(pod, x, p.cluster).length === 0)!;
  return { pod: pod.name, node: n.name };
};
