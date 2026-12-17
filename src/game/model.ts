// The scheduling model: the default scheduler's filters, simplified to what the game teaches.
// The game, the solver (tools/validate.ts) and the tests all use these functions, so a rule the
// player meets is the rule the solver proved. Sources for every rule: docs/facts.md.

export type Effect = 'NoSchedule' | 'PreferNoSchedule' | 'NoExecute';
export interface Taint { key: string; value?: string; effect: Effect }
export interface Toleration { key?: string; operator?: 'Equal' | 'Exists'; value?: string; effect?: Effect }
export interface MatchExpr { key: string; operator: 'In' | 'NotIn' | 'Exists' | 'DoesNotExist'; values?: string[] }
export type TopologyKey = 'kubernetes.io/hostname' | 'topology.kubernetes.io/zone';
export interface PodTerm { app: string; topologyKey: TopologyKey }
export interface Quantity { cpu?: number; memory?: number } // cpu in millicores, memory in Mi

export interface NodeSpec {
  name: string;
  zone: string;
  capacity: { cpu: number; memory: number };
  allocatable: { cpu: number; memory: number };
  labels?: Record<string, string>;
  taints?: Taint[];
  unschedulable?: boolean;
  maxPods?: number;
}

export interface PodSpec {
  name: string;
  app: string;
  /** Pods made from one template (replicas) share a template name; the solver treats them as one kind. */
  template?: string;
  resources: { requests?: Quantity; limits?: Quantity };
  nodeSelector?: Record<string, string>;
  /** requiredDuringSchedulingIgnoredDuringExecution: terms are ORed, expressions in a term ANDed. */
  nodeAffinity?: MatchExpr[][];
  /** preferredDuringSchedulingIgnoredDuringExecution: shown, never filtered on. */
  preferred?: { weight: number; expr: MatchExpr[] }[];
  tolerations?: Toleration[];
  podAffinity?: PodTerm[];
  podAntiAffinity?: PodTerm[];
  spread?: { maxSkew: number; topologyKey: TopologyKey; whenUnsatisfiable?: 'DoNotSchedule' | 'ScheduleAnyway' };
  priorityClassName?: string;
  priority?: number;
  preemptionPolicy?: 'Never';
  /** Set on pods a DaemonSet made. */
  daemonSet?: string;
}

export interface DaemonSetSpec {
  name: string;
  app: string;
  resources: { requests?: Quantity; limits?: Quantity };
  nodeSelector?: Record<string, string>;
  tolerations?: Toleration[];
}

/** The scheduler's reason strings (kubernetes/kubernetes pkg/scheduler, see docs/facts.md). */
export const R = {
  unschedulable: 'node(s) were unschedulable',
  taint: 'node(s) had untolerated taint(s)',
  affinity: "node(s) didn't match Pod's node affinity/selector",
  cpu: 'Insufficient cpu',
  memory: 'Insufficient memory',
  pods: 'Too many pods',
  spread: "node(s) didn't match pod topology spread constraints",
  existingAnti: "node(s) didn't satisfy existing pods anti-affinity rules",
  anti: "node(s) didn't match pod anti-affinity rules",
  podAffinity: "node(s) didn't match pod affinity rules",
} as const;
export type Reason = (typeof R)[keyof typeof R];
export const NOT_HELPFUL = 'Preemption is not helpful for scheduling';
export const NO_VICTIMS = 'No preemption victims found for incoming pod';

/** A request the container doesn't set is copied from its limit. */
export function requests(p: { resources: PodSpec['resources'] }): { cpu: number; memory: number } {
  const r = p.resources.requests ?? {}, l = p.resources.limits ?? {};
  return { cpu: r.cpu ?? l.cpu ?? 0, memory: r.memory ?? l.memory ?? 0 };
}

export function tolerates(tols: Toleration[] | undefined, t: Taint): boolean {
  return (tols ?? []).some((tl) => {
    if (tl.effect && tl.effect !== t.effect) return false;
    if ((tl.operator ?? 'Equal') === 'Exists') return !tl.key || tl.key === t.key;
    return tl.key === t.key && (tl.value ?? '') === (t.value ?? '');
  });
}

/** The first taint that blocks scheduling (NoSchedule or NoExecute) and isn't tolerated. */
export function untoleratedTaint(pod: PodSpec, node: NodeSpec): Taint | undefined {
  return (node.taints ?? []).find((t) => t.effect !== 'PreferNoSchedule' && !tolerates(pod.tolerations, t));
}

export function matchExpr(labels: Record<string, string>, e: MatchExpr): boolean {
  const v = labels[e.key];
  switch (e.operator) {
    case 'In': return v !== undefined && (e.values ?? []).includes(v);
    case 'NotIn': return v === undefined || !(e.values ?? []).includes(v);
    case 'Exists': return v !== undefined;
    case 'DoesNotExist': return v === undefined;
  }
}

/** nodeSelector and required node affinity (both must hold). */
export function nodeMatches(pod: Pick<PodSpec, 'nodeSelector' | 'nodeAffinity'>, node: NodeSpec): boolean {
  const L = nodeLabels(node);
  for (const [k, v] of Object.entries(pod.nodeSelector ?? {})) if (L[k] !== v) return false;
  if (pod.nodeAffinity && pod.nodeAffinity.length) return pod.nodeAffinity.some((term) => term.every((e) => matchExpr(L, e)));
  return true;
}

/** Well-known labels every node carries, plus its own. */
export function nodeLabels(node: NodeSpec): Record<string, string> {
  return { 'kubernetes.io/hostname': node.name, 'topology.kubernetes.io/zone': node.zone, ...(node.labels ?? {}) };
}

export function domainOf(node: NodeSpec, key: TopologyKey): string {
  return key === 'kubernetes.io/hostname' ? node.name : node.zone;
}

/** A cluster at one moment: nodes and where each placed pod runs. */
export interface Cluster {
  nodes: NodeSpec[];
  placed: { pod: PodSpec; node: string }[];
}

export function used(c: Cluster, node: string) {
  let cpu = 0, memory = 0, pods = 0;
  for (const p of c.placed) if (p.node === node) { const r = requests(p.pod); cpu += r.cpu; memory += r.memory; pods++; }
  return { cpu, memory, pods };
}

function nodeByName(c: Cluster, name: string) { return c.nodes.find((n) => n.name === name)!; }

/**
 * Runs the filters in the default scheduler's order and returns the reasons this node fails for this
 * pod, or [] if it passes. As in the scheduler, a node stops at its first failing filter; the resource
 * filter reports every resource that's short.
 */
export function filterNode(pod: PodSpec, node: NodeSpec, c: Cluster): Reason[] {
  if (node.unschedulable && !tolerates(pod.tolerations, { key: 'node.kubernetes.io/unschedulable', effect: 'NoSchedule' })) return [R.unschedulable];
  if (untoleratedTaint(pod, node)) return [R.taint];
  if (!nodeMatches(pod, node)) return [R.affinity];
  const u = used(c, node.name), r = requests(pod), short: Reason[] = [];
  if (u.cpu + r.cpu > node.allocatable.cpu) short.push(R.cpu);
  if (u.memory + r.memory > node.allocatable.memory) short.push(R.memory);
  if (u.pods + 1 > (node.maxPods ?? 110)) short.push(R.pods);
  if (short.length) return short;
  if (!spreadOk(pod, node, c)) return [R.spread];
  const inter = interPod(pod, node, c);
  return inter ? [inter] : [];
}

/** PodTopologySpread with the defaults: domains come from nodes that match the pod's node affinity; taints are ignored. */
export function spreadOk(pod: PodSpec, node: NodeSpec, c: Cluster): boolean {
  const s = pod.spread;
  if (!s || s.whenUnsatisfiable === 'ScheduleAnyway') return true;
  const domains = new Map<string, number>();
  for (const n of c.nodes) if (nodeMatches(pod, n)) domains.set(domainOf(n, s.topologyKey), 0);
  for (const p of c.placed) {
    if (p.pod.app !== pod.app) continue;
    const n = nodeByName(c, p.node); const d = n && domainOf(n, s.topologyKey);
    if (d !== undefined && domains.has(d)) domains.set(d, domains.get(d)! + 1);
  }
  const target = domainOf(node, s.topologyKey);
  if (!domains.has(target)) return false;
  const min = Math.min(...domains.values());
  return domains.get(target)! + 1 - min <= s.maxSkew;
}

/** InterPodAffinity, checked in the plugin's order: existing pods' anti-affinity, then the pod's own anti-affinity, then its affinity. */
export function interPod(pod: PodSpec, node: NodeSpec, c: Cluster): Reason | null {
  for (const p of c.placed) {
    for (const t of p.pod.podAntiAffinity ?? []) {
      if (t.app === pod.app && domainOf(nodeByName(c, p.node), t.topologyKey) === domainOf(node, t.topologyKey)) return R.existingAnti;
    }
  }
  for (const t of pod.podAntiAffinity ?? []) {
    if (c.placed.some((p) => p.pod.app === t.app && domainOf(nodeByName(c, p.node), t.topologyKey) === domainOf(node, t.topologyKey))) return R.anti;
  }
  for (const t of pod.podAffinity ?? []) {
    if (!c.placed.some((p) => p.pod.app === t.app && domainOf(nodeByName(c, p.node), t.topologyKey) === domainOf(node, t.topologyKey))) return R.podAffinity;
  }
  return null;
}

/** Reasons that preemption can't fix (the scheduler marks them UnschedulableAndUnresolvable). */
export function unresolvable(r: Reason): boolean {
  return r === R.unschedulable || r === R.taint || r === R.affinity || r === R.podAffinity;
}

/** "0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 Insufficient cpu." Reasons counted, sorted as text. */
export function fitMessage(total: number, reasonsPerNode: Reason[][]): string {
  return `0/${total} nodes are available: ${countJoin(reasonsPerNode.flat())}.`;
}

function countJoin(reasons: string[]): string {
  const m = new Map<string, number>();
  for (const r of reasons) m.set(r, (m.get(r) ?? 0) + 1);
  return [...m.entries()].map(([r, n]) => `${n} ${r}`).sort().join(', ');
}

/** The full FailedScheduling message for a pod no node will take, with the preemption part. */
export function failedScheduling(pod: PodSpec, c: Cluster): string {
  const per = c.nodes.map((n) => filterNode(pod, n, c));
  let msg = fitMessage(c.nodes.length, per);
  if (pod.preemptionPolicy === 'Never') return msg;
  const post = c.nodes.map((n, i) => (per[i].some(unresolvable) ? NOT_HELPFUL : preemptionVictims(pod, n, c) ? null : NO_VICTIMS));
  if (post.every((x) => x !== null)) msg += ` preemption: 0/${c.nodes.length} nodes are available: ${countJoin(post as string[])}.`;
  return msg;
}

export function legalNodes(pod: PodSpec, c: Cluster): NodeSpec[] {
  return c.nodes.filter((n) => filterNode(pod, n, c).length === 0);
}

/**
 * Default preemption for one node: remove every lower-priority pod; if the pod then fits, add the
 * removed pods back, highest priority first, keeping each one that still lets the pod fit. The ones
 * left out are the victims. Returns null if the node can't be made to fit.
 */
export function preemptionVictims(pod: PodSpec, node: NodeSpec, c: Cluster): PodSpec[] | null {
  const prio = pod.priority ?? 0;
  const others = c.placed.filter((p) => p.node !== node.name);
  const here = c.placed.filter((p) => p.node === node.name);
  const lower = here.filter((p) => (p.pod.priority ?? 0) < prio);
  const keep = here.filter((p) => (p.pod.priority ?? 0) >= prio);
  const fits = (onNode: typeof here) => filterNode(pod, node, { nodes: c.nodes, placed: [...others, ...onNode] }).length === 0;
  if (!lower.length || !fits(keep)) return null;
  const sorted = [...lower].sort((a, b) => (b.pod.priority ?? 0) - (a.pod.priority ?? 0));
  const kept = [...keep], victims: PodSpec[] = [];
  for (const p of sorted) { if (fits([...kept, p])) kept.push(p); else victims.push(p.pod); }
  return victims;
}

/**
 * Which node the scheduler preempts on. The game's levels are built so that the docs' rule decides it:
 * no PodDisruptionBudgets here, so the node whose victims have the lowest highest priority wins.
 * Returns every node that ties on that rule (a valid level has exactly one).
 */
export function preemptionChoice(pod: PodSpec, c: Cluster): { node: string; victims: PodSpec[] }[] {
  if (pod.preemptionPolicy === 'Never') return [];
  const cands = c.nodes
    .map((n) => ({ node: n.name, victims: filterNode(pod, n, c).some(unresolvable) ? null : preemptionVictims(pod, n, c) }))
    .filter((x): x is { node: string; victims: PodSpec[] } => !!x.victims);
  if (!cands.length) return [];
  const top = (v: PodSpec[]) => Math.max(...v.map((p) => p.priority ?? 0));
  const best = Math.min(...cands.map((x) => top(x.victims)));
  return cands.filter((x) => top(x.victims) === best);
}

/** The DaemonSet's pod for one node, if the node is eligible (selector and taints; unschedulable is tolerated automatically). */
export function daemonPodFor(ds: DaemonSetSpec, node: NodeSpec): PodSpec | null {
  const auto: Toleration[] = [
    { key: 'node.kubernetes.io/not-ready', operator: 'Exists', effect: 'NoExecute' },
    { key: 'node.kubernetes.io/unreachable', operator: 'Exists', effect: 'NoExecute' },
    { key: 'node.kubernetes.io/disk-pressure', operator: 'Exists', effect: 'NoSchedule' },
    { key: 'node.kubernetes.io/memory-pressure', operator: 'Exists', effect: 'NoSchedule' },
    { key: 'node.kubernetes.io/pid-pressure', operator: 'Exists', effect: 'NoSchedule' },
    { key: 'node.kubernetes.io/unschedulable', operator: 'Exists', effect: 'NoSchedule' },
  ];
  // The DaemonSet controller pins each pod to its node with node affinity on the node's name.
  const pod: PodSpec = {
    name: `${ds.name}-${node.name}`, app: ds.app, template: ds.name, resources: ds.resources,
    nodeSelector: ds.nodeSelector, tolerations: [...(ds.tolerations ?? []), ...auto], daemonSet: ds.name,
    nodeAffinity: [[{ key: 'kubernetes.io/hostname', operator: 'In', values: [node.name] }]],
  };
  if (!nodeMatches(pod, node) || untoleratedTaint(pod, node)) return null;
  return pod;
}
