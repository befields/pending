import type { DaemonSetSpec, NodeSpec, PodSpec } from './model.ts';

export type GameEvent =
  | { kind: 'drain'; node: string }
  | { kind: 'zoneDown'; zone: string; keep: { app: string; min: number }[] }
  | { kind: 'daemonSet'; ds: DaemonSetSpec }
  | { kind: 'nodeJoin'; node: NodeSpec }
  | { kind: 'preempt'; pod: PodSpec };

/** A misreading the level is built around. The solver checks it changes the answer. */
export interface Trap {
  label: string;
  mutate: (l: PuzzleLevel) => PuzzleLevel;
}

export interface PuzzleLevel {
  kind: 'puzzle';
  id: string;
  world: number;
  title: string;
  /** One line shown on the level card. */
  goal: string;
  /** The level's one idea, shown when it's solved. */
  aha: string;
  nodes: NodeSpec[];
  daemonSets?: DaemonSetSpec[];
  /** Pods already running when the level opens. */
  running?: { pod: PodSpec; node: string }[];
  waves: PodSpec[][];
  /** events[i] happens after waves[i] is scheduled. */
  events: (GameEvent | null)[];
  /** Apps that may end Pending (low-priority work that waits). */
  pendingOk?: string[];
  trap?: Trap;
  /** Field-guide topics this level introduces. */
  teaches?: string[];
  guided?: boolean;
}

export interface CaseFix {
  label: string;
  /** The change, as a short diff shown to the player. */
  diff: string;
  /** Applies the change to a copy of the case. */
  apply: (nodes: NodeSpec[], pod: PodSpec) => { nodes: NodeSpec[]; pod: PodSpec };
  /** Why this fix works or doesn't. */
  why: string;
}

/** "Why Pending?": a running cluster, one Pending pod, pick the one fix. */
export interface CaseLevel {
  kind: 'case';
  id: string;
  world: number;
  title: string;
  goal: string;
  aha: string;
  nodes: NodeSpec[];
  running: { pod: PodSpec; node: string }[];
  pending: PodSpec;
  fixes: CaseFix[];
  right: number;
  teaches?: string[];
}

export type Level = PuzzleLevel | CaseLevel;

export const clone = <T>(x: T): T => structuredClone(x);
/** A copy of a puzzle without its trap (functions cannot be cloned). */
export const cloneLevel = (l: PuzzleLevel): PuzzleLevel => structuredClone({ ...l, trap: undefined });
