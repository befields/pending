// One level being played. No DOM here: the UI, the tests and the bots all drive this class.
import {
  type Cluster, type NodeSpec, type PodSpec, type Reason, daemonPodFor, failedScheduling, filterNode, fitMessage, legalNodes, preemptionChoice,
} from './model.ts';
import { applyEvent, initialCluster, kindOf, solve, type Solution } from './solver.ts';
import type { GameEvent, PuzzleLevel } from './level.ts';
import { explain, type Why } from './explain.ts';

export type Difficulty = 'easy' | 'normal' | 'expert';
export const REFUSALS: Record<Difficulty, number> = { easy: 5, normal: 3, expert: 1 };

export interface Miss {
  level: string; pod: string; node: string; message: string; saw: string; why: string; topic: string; kind: 'refused' | 'preempt' | 'event';
}

export type Phase = 'placing' | 'preemptNode' | 'preemptVictims' | 'won' | 'rolledBack';

export interface Refusal { ok: false; message: string; why: Why; reasons: Reason[] }
export type PlaceResult = { ok: true } | Refusal;

export type ScheduleResult =
  | { ok: true; event: GameEvent | null; text: string; requeued: PodSpec[]; next: Phase }
  | { ok: false; reason: 'stuck'; pod: PodSpec; message: string }
  | { ok: false; reason: 'event'; event: GameEvent; message: string; detail: string };

interface Snapshot { cluster: Cluster; queue: PodSpec[] }

export class Play {
  readonly level: PuzzleLevel;
  readonly difficulty: Difficulty;
  wave = 0;
  cluster: Cluster;
  queue: PodSpec[];
  phase: Phase = 'placing';
  refusalsLeft: number;
  refusalsUsed = 0;
  hintsUsed = 0;
  misses: Miss[] = [];
  /** Pods allowed to wait, and waiting at the end. */
  waiting: PodSpec[] = [];
  private undo: Snapshot[] = [];
  private waveStart: Snapshot;
  private solution: Solution | null = null;
  pendingPreempt: { pod: PodSpec; node: string; victims: PodSpec[] } | null = null;

  constructor(level: PuzzleLevel, difficulty: Difficulty = 'normal', solution?: Solution) {
    this.level = level; this.difficulty = difficulty;
    this.refusalsLeft = REFUSALS[difficulty];
    this.cluster = initialCluster(level);
    this.queue = [...level.waves[0]];
    this.waveStart = this.snap();
    this.solution = solution ?? null;
  }

  private snap(): Snapshot { return { cluster: { nodes: structuredClone(this.cluster.nodes), placed: [...this.cluster.placed] }, queue: [...this.queue] }; }
  private restore(s: Snapshot) { this.cluster = { nodes: structuredClone(s.cluster.nodes), placed: [...s.cluster.placed] }; this.queue = [...s.queue]; }

  get lastWave() { return this.wave === this.level.waves.length - 1; }
  get nextEvent(): GameEvent | null { return this.level.events[this.wave] ?? null; }
  node(name: string): NodeSpec { return this.cluster.nodes.find((n) => n.name === name)!; }
  pod(name: string): PodSpec | undefined { return this.queue.find((p) => p.name === name); }
  podsOn(node: string) { return this.cluster.placed.filter((p) => p.node === node).map((p) => p.pod); }
  canUndo() { return this.undo.length > 0 && this.phase === 'placing'; }

  /** Pods in the queue that no node will take now. */
  stuck(): PodSpec[] { return this.queue.filter((p) => legalNodes(p, this.cluster).length === 0); }
  mayWait(p: PodSpec) { return this.lastWave && (this.level.pendingOk ?? []).includes(p.app); }

  tryPlace(podName: string, nodeName: string): PlaceResult {
    const pod = this.pod(podName), node = this.node(nodeName);
    if (!pod || !node || this.phase !== 'placing') throw new Error(`can't place ${podName} on ${nodeName} now`);
    const reasons = filterNode(pod, node, this.cluster);
    if (reasons.length) {
      const why = explain(pod, node, reasons, this.cluster);
      const message = fitMessage(1, [reasons]);
      this.refuse({ level: this.level.id, pod: pod.name, node: node.name, message, saw: why.saw, why: why.why, topic: why.topic, kind: 'refused' });
      return { ok: false, message, why, reasons };
    }
    this.undo.push(this.snap());
    this.cluster.placed.push({ pod, node: node.name });
    this.queue = this.queue.filter((p) => p !== pod);
    return { ok: true };
  }

  private refuse(m: Miss) {
    this.misses.push(m);
    this.refusalsUsed++;
    this.refusalsLeft--;
    if (this.refusalsLeft < 0) this.phase = 'rolledBack';
  }

  /** Pods the player placed in this wave (they may take them back). */
  placedThisWave(): Set<string> {
    const before = new Set(this.waveStart.cluster.placed.map((x) => x.pod.name));
    return new Set(this.cluster.placed.filter((x) => !before.has(x.pod.name)).map((x) => x.pod.name));
  }

  /**
   * Takes a pod placed this wave back to the queue. Refused if another pod placed this wave only
   * fits because of it (pod affinity or spread): move that one first.
   */
  unplace(podName: string): { ok: true } | { ok: false; blocker: string } {
    if (this.phase !== 'placing' || !this.placedThisWave().has(podName)) return { ok: false, blocker: '' };
    const x = this.cluster.placed.find((p) => p.pod.name === podName)!;
    const rest: Cluster = { nodes: this.cluster.nodes, placed: this.cluster.placed.filter((p) => p !== x) };
    for (const o of rest.placed) {
      if (!this.placedThisWave().has(o.pod.name)) continue;
      const others: Cluster = { nodes: rest.nodes, placed: rest.placed.filter((p) => p !== o) };
      if (filterNode(o.pod, this.node(o.node), others).length) return { ok: false, blocker: o.pod.name };
    }
    this.undo.push(this.snap());
    this.cluster = rest;
    this.queue = [x.pod, ...this.queue];
    return { ok: true };
  }

  undoMove() { const s = this.undo.pop(); if (s) this.restore(s); }
  retryWave() { this.restore(this.waveStart); this.undo = []; if (this.phase !== 'rolledBack') this.phase = 'placing'; }

  /** Ready to schedule: nothing left that could still be placed. */
  canSchedule(): boolean {
    if (this.phase !== 'placing') return false;
    return this.queue.every((p) => this.mayWait(p) && legalNodes(p, this.cluster).length === 0);
  }

  /** The full FailedScheduling message for a pod no node will take. */
  pendingMessage(p: PodSpec): string { return failedScheduling(p, this.cluster); }

  /** Commits the wave: runs the event that follows it. */
  schedule(): ScheduleResult {
    const stuck = this.queue.find((p) => !this.mayWait(p));
    if (stuck) return { ok: false, reason: 'stuck', pod: stuck, message: this.pendingMessage(stuck) };
    const e = this.nextEvent;
    if (e?.kind === 'preempt' && e.pod.preemptionPolicy !== 'Never' && legalNodes(e.pod, this.cluster).length === 0) {
      const ch = preemptionChoice(e.pod, this.cluster);
      if (ch.length === 1) { this.pendingPreempt = { pod: e.pod, node: ch[0].node, victims: ch[0].victims }; this.phase = 'preemptNode'; return { ok: true, event: e, text: '', requeued: [], next: 'preemptNode' }; }
    }
    const res = applyEvent(this.cluster, e, this.level);
    if ('fail' in res) {
      const detail = this.eventFailDetail(e!);
      this.misses.push({ level: this.level.id, pod: '', node: '', message: detail, saw: res.fail, why: this.eventWhy(e!), topic: this.eventTopic(e!), kind: 'event' });
      return { ok: false, reason: 'event', event: e!, message: res.fail, detail };
    }
    return this.advance(res.c, res.requeue, e);
  }

  private advance(c: Cluster, requeue: PodSpec[], e: GameEvent | null): ScheduleResult {
    this.cluster = c;
    this.waiting = this.queue.filter((p) => this.mayWait(p));
    if (this.lastWave) {
      this.waiting = [...this.waiting, ...requeue.filter((p) => (this.level.pendingOk ?? []).includes(p.app))];
      this.queue = [];
      this.phase = 'won';
      return { ok: true, event: e, text: '', requeued: requeue, next: 'won' };
    }
    this.wave++;
    this.queue = [...requeue, ...this.level.waves[this.wave]];
    this.undo = [];
    this.waveStart = this.snap();
    this.phase = 'placing';
    return { ok: true, event: e, text: '', requeued: requeue, next: 'placing' };
  }

  /** Preemption, step 1: the player names the node. */
  choosePreemptNode(node: string): { ok: true } | { ok: false; saw: string; why: string } {
    const pp = this.pendingPreempt!;
    if (node === pp.node) { this.phase = 'preemptVictims'; return { ok: true }; }
    const n = this.node(node);
    const reasons = filterNode(pp.pod, n, this.cluster);
    const lowest = Math.max(...pp.victims.map((v) => v.priority ?? 0));
    const theirs = this.podsOn(node).filter((p) => (p.priority ?? 0) < (pp.pod.priority ?? 0));
    const saw = reasons.some((r) => r === 'node(s) had untolerated taint(s)' || r === "node(s) didn't match Pod's node affinity/selector")
      ? `${pp.pod.name} can't use ${node} at all (${reasons[0]}), so evicting there would not help.`
      : theirs.length === 0 ? `Nothing on ${node} has lower priority than ${pp.pod.name}.`
      : `On ${node}, the pods it would have to evict include priority ${Math.max(...theirs.map((p) => p.priority ?? 0))}. On ${pp.node}, the highest victim priority is ${lowest}.`;
    const m: Miss = { level: this.level.id, pod: pp.pod.name, node, message: 'preemption', saw, why: 'The scheduler picks the node whose victims have the lowest priority (with no PodDisruptionBudgets in play).', topic: 'preemption', kind: 'preempt' };
    this.refuse(m);
    return { ok: false, saw, why: m.why };
  }

  /** Preemption, step 2: the player names the victims. */
  chooseVictims(names: string[]): { ok: true; result: ScheduleResult } | { ok: false; saw: string; why: string } {
    const pp = this.pendingPreempt!;
    const want = new Set(pp.victims.map((v) => v.name));
    const got = new Set(names);
    const same = want.size === got.size && [...want].every((x) => got.has(x));
    if (!same) {
      const higher = names.map((n) => this.podsOn(pp.node).find((p) => p.name === n)!).filter((p) => p && (p.priority ?? 0) >= (pp.pod.priority ?? 0));
      const saw = higher.length ? `${higher[0].name} has priority ${higher[0].priority ?? 0}, not lower than ${pp.pod.name}'s ${pp.pod.priority}.`
        : got.size > want.size ? `Evicting ${[...got].filter((x) => !want.has(x)).join(', ')} isn't needed: ${pp.pod.name} fits without it.`
        : `${pp.pod.name} still doesn't fit on ${pp.node} after evicting only ${names.join(', ') || 'nothing'}.`;
      const m: Miss = { level: this.level.id, pod: pp.pod.name, node: pp.node, message: 'preemption victims', saw, why: 'Only lower-priority pods can be victims, and the scheduler evicts as few as it needs, keeping the higher-priority ones first.', topic: 'preemption', kind: 'preempt' };
      this.refuse(m);
      return { ok: false, saw, why: m.why };
    }
    const c: Cluster = { nodes: this.cluster.nodes, placed: this.cluster.placed.filter((p) => !want.has(p.pod.name)) };
    c.placed.push({ pod: pp.pod, node: pp.node });
    const victims = pp.victims;
    this.pendingPreempt = null;
    this.phase = 'placing';
    return { ok: true, result: this.advance(c, victims, this.nextEvent) };
  }

  /** For a DaemonSet that can't fit: the real event of its first Pending pod. */
  private eventFailDetail(e: GameEvent): string {
    if (e.kind !== 'daemonSet') return '';
    for (const n of this.cluster.nodes) {
      const pod = daemonPodFor(e.ds, n);
      if (pod && filterNode(pod, n, this.cluster).length) return `${pod.name}: ${failedScheduling(pod, this.cluster)}`;
    }
    return '';
  }
  private eventWhy(e: GameEvent): string {
    if (e.kind === 'zoneDown') return 'Pods in a failed zone stop. Spread replicas over zones so the rest keep the app up.';
    if (e.kind === 'daemonSet' || e.kind === 'nodeJoin') return 'A DaemonSet pod can only run on its own node. Leave room on every node it covers.';
    if (e.kind === 'drain') return 'Drained pods must fit on the nodes that are left.';
    return 'The scheduler could not place the pod.';
  }
  private eventTopic(e: GameEvent): string { return e.kind === 'zoneDown' ? 'outage' : e.kind === 'drain' ? 'drain' : e.kind === 'preempt' ? 'preemption' : 'daemonSet'; }

  /** The solution, computed on first use. */
  answer(): Solution | null {
    if (!this.solution) this.solution = solve(this.level, 2)[0] ?? null;
    return this.solution;
  }

  /**
   * A hint for the current wave: a pod and the node it belongs on. If something placed this wave
   * doesn't match the answer, the hint says to undo it instead. Events levels judge the final layout,
   * so for them the hint uses any layout of this wave that still leads to the answer.
   */
  hint(): { pod: string; node: string; undo?: boolean } | null {
    const sol = this.answer();
    if (!sol || this.phase !== 'placing') return null;
    const step = sol.steps[this.wave];
    if (!step) return null;
    // Counts per node of each kind in the answer for this wave.
    const want = new Map<string, number>();
    step.pods.forEach((p, i) => { if (step.layout[i]) want.set(`${kindOf(p)}@${step.layout[i]}`, (want.get(`${kindOf(p)}@${step.layout[i]}`) ?? 0) + 1); });
    const placedNow = this.cluster.placed.filter((x) => !this.waveStart.cluster.placed.includes(x));
    for (const x of placedNow) {
      const k = `${kindOf(x.pod)}@${x.node}`;
      if (!want.get(k)) return { pod: x.pod.name, node: x.node, undo: true };
      want.set(k, want.get(k)! - 1);
    }
    for (const p of this.queue) {
      for (const [k, v] of want) {
        if (v > 0 && k.startsWith(`${kindOf(p)}@`)) {
          const node = k.slice(kindOf(p).length + 1);
          if (filterNode(p, this.node(node), this.cluster).length === 0) return { pod: p.name, node };
        }
      }
    }
    return null;
  }

  stars(): number {
    if (this.phase !== 'won') return 0;
    if (this.refusalsUsed === 0 && this.hintsUsed === 0) return 3;
    if (this.refusalsUsed <= 1 && this.hintsUsed === 0) return 2;
    return 1;
  }
}
