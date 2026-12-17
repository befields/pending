// Small builders that keep the level files readable. Units: cpu in millicores, memory in Mi.
import type { DaemonSetSpec, MatchExpr, NodeSpec, PodSpec, Taint, Toleration, TopologyKey } from '../game/model.ts';

export interface NodeOpts { cap?: [number, number]; labels?: Record<string, string>; taints?: Taint[]; unschedulable?: boolean }

/** A node by its allocatable CPU and memory. Capacity defaults to 500m CPU and 1Gi more (the system reserve). */
export function N(name: string, zone: string, cpu: number, mem: number, o: NodeOpts = {}): NodeSpec {
  return {
    name, zone,
    capacity: { cpu: o.cap?.[0] ?? cpu + 500, memory: o.cap?.[1] ?? mem + 1024 },
    allocatable: { cpu, memory: mem },
    labels: o.labels, taints: o.taints, unschedulable: o.unschedulable,
  };
}

export interface PodOpts {
  lim?: [number?, number?];
  /** Only limits, no requests. */
  limitsOnly?: boolean;
  sel?: Record<string, string>;
  aff?: MatchExpr[][];
  pref?: { weight: number; expr: MatchExpr[] }[];
  tol?: Toleration[];
  podAff?: [string, TopologyKey][];
  anti?: [string, TopologyKey][];
  spread?: [number, TopologyKey, ('DoNotSchedule' | 'ScheduleAnyway')?];
  prio?: [string, number];
  never?: boolean;
  template?: string;
}

export function P(name: string, app: string, cpu: number, mem: number, o: PodOpts = {}): PodSpec {
  const lim = o.lim ? { ...(o.lim[0] !== undefined ? { cpu: o.lim[0] } : {}), ...(o.lim[1] !== undefined ? { memory: o.lim[1] } : {}) } : undefined;
  return {
    name, app, template: o.template,
    resources: o.limitsOnly ? { limits: { cpu, memory: mem } } : { requests: { cpu, memory: mem }, ...(lim ? { limits: lim } : {}) },
    nodeSelector: o.sel, nodeAffinity: o.aff, preferred: o.pref, tolerations: o.tol,
    podAffinity: o.podAff?.map(([app, topologyKey]) => ({ app, topologyKey })),
    podAntiAffinity: o.anti?.map(([app, topologyKey]) => ({ app, topologyKey })),
    spread: o.spread ? { maxSkew: o.spread[0], topologyKey: o.spread[1], whenUnsatisfiable: o.spread[2] ?? 'DoNotSchedule' } : undefined,
    priorityClassName: o.prio?.[0], priority: o.prio?.[1], preemptionPolicy: o.never ? 'Never' : undefined,
  };
}

/** n replicas of one Deployment: name-1, name-2, … */
export function reps(n: number, name: string, app: string, cpu: number, mem: number, o: PodOpts = {}): PodSpec[] {
  return Array.from({ length: n }, (_, i) => P(`${name}-${i + 1}`, app, cpu, mem, { ...o, template: name }));
}

export function DS(name: string, app: string, cpu: number, mem: number, o: { sel?: Record<string, string>; tol?: Toleration[] } = {}): DaemonSetSpec {
  return { name, app, resources: { requests: { cpu, memory: mem } }, nodeSelector: o.sel, tolerations: o.tol };
}

export const HOST: TopologyKey = 'kubernetes.io/hostname';
export const ZONE: TopologyKey = 'topology.kubernetes.io/zone';
export const taint = (key: string, value: string | undefined, effect: Taint['effect']): Taint => ({ key, value, effect });
export const tol = (key: string, value: string | undefined, effect?: Taint['effect'], operator: 'Equal' | 'Exists' = value === undefined ? 'Exists' : 'Equal'): Toleration =>
  ({ key, operator, ...(value !== undefined ? { value } : {}), ...(effect ? { effect } : {}) });
export const BIG = 65536;
