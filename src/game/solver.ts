// Proves a level: every layout of every wave that survives the events and ends with nothing Pending
// (except pods allowed to wait). A valid level has exactly one. Uses the same filters as the game.
import {
  type Cluster, type NodeSpec, type PodSpec, R, daemonPodFor, filterNode, legalNodes, preemptionChoice, untoleratedTaint, nodeMatches, requests, tolerates, used,
} from './model.ts';
import type { GameEvent, PuzzleLevel } from './level.ts';

export interface Step { pods: PodSpec[]; layout: (string | null)[]; key: string }
export interface Solution { steps: Step[]; key: string }

export const kindOf = (p: PodSpec) => p.template ?? p.name;

/** The cluster when the level opens: nodes plus the pods of any DaemonSets already running. */
export function initialCluster(l: PuzzleLevel): Cluster {
  const c: Cluster = { nodes: structuredClone(l.nodes), placed: [...(l.running ?? [])] };
  for (const ds of l.daemonSets ?? []) for (const n of c.nodes) { const p = daemonPodFor(ds, n); if (p) c.placed.push({ pod: p, node: n.name }); }
  return c;
}

/** Order-free checks: everything except topology spread and pod affinity, which depend on the order pods land in. */
function staticOk(pod: PodSpec, node: NodeSpec, c: Cluster): boolean {
  if (node.unschedulable && !tolerates(pod.tolerations, { key: 'node.kubernetes.io/unschedulable', effect: 'NoSchedule' })) return false;
  if (untoleratedTaint(pod, node) || !nodeMatches(pod, node)) return false;
  const u = used(c, node.name), r = requests(pod);
  if (u.cpu + r.cpu > node.allocatable.cpu || u.memory + r.memory > node.allocatable.memory || u.pods + 1 > (node.maxPods ?? 110)) return false;
  const reasons = filterNode({ ...pod, spread: undefined, podAffinity: undefined }, node, c);
  return !reasons.includes(R.anti) && !reasons.includes(R.existingAnti);
}

/** Is there an order in which every pod of this wave passes every filter as it lands? Greedy: place any pod that passes now. */
export function orderable(base: Cluster, pods: PodSpec[], layout: (string | null)[]): boolean {
  const c: Cluster = { nodes: base.nodes, placed: [...base.placed] };
  const left = pods.map((p, i) => ({ p, n: layout[i] })).filter((x) => x.n !== null) as { p: PodSpec; n: string }[];
  while (left.length) {
    const i = left.findIndex((x) => filterNode(x.p, c.nodes.find((n) => n.name === x.n)!, c).length === 0);
    if (i < 0) return false;
    c.placed.push({ pod: left[i].p, node: left[i].n });
    left.splice(i, 1);
  }
  return true;
}

export function layoutKey(c: Cluster, pods: PodSpec[], layout: (string | null)[]): string {
  return c.nodes.map((n) => `${n.name}:${pods.filter((_, i) => layout[i] === n.name).map(kindOf).sort().join('+')}`).join(' ')
    + (layout.includes(null) ? ` pending:${pods.filter((_, i) => layout[i] === null).map(kindOf).sort().join('+')}` : '');
}

export function finalKey(c: Cluster): string {
  return c.nodes.map((n) => `${n.name}:${c.placed.filter((p) => p.node === n.name && !p.pod.daemonSet).map((p) => kindOf(p.pod)).sort().join('+')}`).join(' ');
}

/** Applies an event. Returns the new cluster and pods that go back to the queue, or a failure reason. */
export function applyEvent(c0: Cluster, e: GameEvent | null, l: PuzzleLevel): { c: Cluster; requeue: PodSpec[] } | { fail: string } {
  const c: Cluster = { nodes: structuredClone(c0.nodes), placed: [...c0.placed] };
  if (!e) return { c, requeue: [] };
  if (e.kind === 'drain') {
    const n = c.nodes.find((x) => x.name === e.node)!; n.unschedulable = true;
    const requeue = c.placed.filter((p) => p.node === e.node && !p.pod.daemonSet).map((p) => p.pod);
    c.placed = c.placed.filter((p) => p.node !== e.node || p.pod.daemonSet);
    return { c, requeue };
  }
  if (e.kind === 'zoneDown') {
    const gone = new Set(c.nodes.filter((n) => n.zone === e.zone).map((n) => n.name));
    c.nodes = c.nodes.filter((n) => !gone.has(n.name));
    c.placed = c.placed.filter((p) => !gone.has(p.node));
    for (const k of e.keep) {
      const have = c.placed.filter((p) => p.pod.app === k.app).length;
      if (have < k.min) return { fail: `only ${have} ${k.app} pod(s) left running; needed ${k.min}` };
    }
    return { c, requeue: [] };
  }
  if (e.kind === 'daemonSet' || e.kind === 'nodeJoin') {
    const sets = e.kind === 'daemonSet' ? [e.ds] : (l.daemonSets ?? []).concat(l.events.flatMap((x) => (x && x.kind === 'daemonSet' ? [x.ds] : [])));
    const targets = e.kind === 'daemonSet' ? c.nodes : [e.node];
    if (e.kind === 'nodeJoin') c.nodes.push(structuredClone(e.node));
    for (const ds of sets) for (const n of targets) {
      if (c.placed.some((p) => p.pod.daemonSet === ds.name && p.node === n.name)) continue;
      const pod = daemonPodFor(ds, n); if (!pod) continue;
      if (filterNode(pod, n, c).length) return { fail: `${pod.name} would be Pending on ${n.name}` };
      c.placed.push({ pod, node: n.name });
    }
    return { c, requeue: [] };
  }
  // preempt
  const fitsNow = legalNodes(e.pod, c);
  if (fitsNow.length) return { fail: `${e.pod.name} fits without preempting` };
  if (e.pod.preemptionPolicy === 'Never') return { c, requeue: [e.pod] }; // it waits in the queue instead
  const ch = preemptionChoice(e.pod, c);
  if (ch.length !== 1) return { fail: ch.length ? 'preemption node is a tie' : `${e.pod.name} can't preempt anywhere` };
  const victims = new Set(ch[0].victims.map((v) => v.name));
  c.placed = c.placed.filter((p) => !victims.has(p.pod.name));
  c.placed.push({ pod: e.pod, node: ch[0].node });
  return { c, requeue: ch[0].victims };
}

/** Every solution of the level, stopping after `cap`. */
export function solve(l: PuzzleLevel, cap = 60): Solution[] {
  const out: Solution[] = [];
  const seen = new Set<string>();
  const rec = (c: Cluster, w: number, carried: PodSpec[], steps: Step[]) => {
    if (out.length >= cap) return;
    const pods = [...carried, ...l.waves[w]];
    const last = w === l.waves.length - 1;
    const mayWait = (p: PodSpec) => last && (l.pendingOk ?? []).includes(p.app);
    // Most constrained first; replicas of one kind stay together so they can be placed in node order.
    const cand = pods.map((p) => c.nodes.filter((n) => staticOk(p, n, { nodes: c.nodes, placed: c.placed })).map((n) => n.name));
    const order = pods.map((_, i) => i).sort((a, b) => cand[a].length - cand[b].length || kindOf(pods[a]).localeCompare(kindOf(pods[b])));
    const layout: (string | null)[] = pods.map(() => null);
    const cur: Cluster = { nodes: c.nodes, placed: [...c.placed] };
    const nodeIdx = (n: string | null) => (n === null ? -1 : c.nodes.findIndex((x) => x.name === n));
    const dfs = (k: number) => {
      if (out.length >= cap) return;
      if (k === order.length) {
        if (!orderable(c, pods, layout)) return;
        const after: Cluster = { nodes: c.nodes, placed: [...c.placed, ...pods.flatMap((p, i) => (layout[i] ? [{ pod: p, node: layout[i]! }] : []))] };
        if (pods.some((p, i) => layout[i] === null && legalNodes(p, after).length)) return; // a waiting pod must really have nowhere to go
        const step: Step = { pods, layout: [...layout], key: layoutKey(c, pods, layout) };
        const res = applyEvent(after, l.events[w] ?? null, l);
        if ('fail' in res) return;
        if (last) {
          // Levels with events are judged by where everything ends up: any wave-1 plan that gets there is fine.
          const key = finalKey(res.c) + (l.events[w]?.kind === 'zoneDown' ? ` before-outage ${step.key}` : '') + (step.layout.includes(null) ? ` pending:${pods.filter((_, i) => step.layout[i] === null).map(kindOf).sort().join('+')}` : '');
          if (!seen.has(key)) { seen.add(key); out.push({ steps: [...steps, step], key }); }
        } else rec(res.c, w + 1, res.requeue, [...steps, step]);
        return;
      }
      const i = order[k], p = pods[i];
      // Same kind as the previous pod in order: no lower node than it (removes replica permutations).
      const prev = k > 0 && kindOf(pods[order[k - 1]]) === kindOf(p) ? nodeIdx(layout[order[k - 1]]) : -2;
      for (const n of cand[i]) {
        if (prev !== -2 && nodeIdx(n) < prev) continue;
        const node = c.nodes.find((x) => x.name === n)!;
        if (!staticOk(p, node, cur)) continue;
        layout[i] = n; cur.placed.push({ pod: p, node: n });
        dfs(k + 1);
        cur.placed.pop(); layout[i] = null;
      }
      if (mayWait(p) && (prev === -2 || prev === -1)) { layout[i] = null; dfs(k + 1); }
      else if (mayWait(p)) { /* a waiting replica sorts first, so it can't follow a placed one */ }
    };
    dfs(0);
  };
  rec(initialCluster(l), 0, [], []);
  return out;
}
