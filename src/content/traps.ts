// Common misreadings, as level transforms. tools/validate.ts checks each level's trap changes its answer.
import type { NodeSpec, PodSpec } from '../game/model.ts';
import { cloneLevel as clone, type PuzzleLevel, type Trap } from '../game/level.ts';

export function mapPods(l: PuzzleLevel, f: (p: PodSpec) => PodSpec): PuzzleLevel {
  const c = clone(l);
  c.waves = c.waves.map((w) => w.map(f));
  c.events = c.events.map((e) => (e && e.kind === 'preempt' ? { ...e, pod: f(e.pod) } : e));
  return c;
}
export function mapNodes(l: PuzzleLevel, f: (n: NodeSpec) => NodeSpec): PuzzleLevel {
  const c = clone(l);
  c.nodes = c.nodes.map(f);
  c.events = c.events.map((e) => (e && e.kind === 'nodeJoin' ? { ...e, node: f(e.node) } : e));
  return c;
}
const t = (label: string, mutate: (l: PuzzleLevel) => PuzzleLevel): Trap => ({ label, mutate });

export const T = {
  limitsAsRequests: t('reads limits as requests', (l) => mapPods(l, (p) => ({ ...p, resources: { requests: { ...p.resources.requests, ...p.resources.limits }, limits: p.resources.limits } }))),
  capacityAsAllocatable: t('reads capacity instead of allocatable', (l) => mapNodes(l, (n) => ({ ...n, allocatable: { ...n.capacity } }))),
  ignoreMemory: t('looks at CPU only', (l) => mapPods(l, (p) => ({ ...p, resources: { requests: { ...p.resources.requests, memory: 0 }, limits: p.resources.limits && { ...p.resources.limits, memory: 0 } } }))),
  limitOnlyIsZero: t('thinks a pod with only limits requests nothing', (l) => mapPods(l, (p) => (p.resources.requests ? p : { ...p, resources: { requests: { cpu: 0, memory: 0 }, limits: p.resources.limits } }))),
  ignoreSelector: t('ignores nodeSelector', (l) => mapPods(l, (p) => ({ ...p, nodeSelector: undefined }))),
  labelLooksSame: (node: string, key: string, value: string) => t(`treats ${node}'s look-alike label as ${key}=${value}`, (l) => mapNodes(l, (n) => (n.name === node ? { ...n, labels: { ...n.labels, [key]: value } } : n))),
  termsAnded: t('reads nodeSelectorTerms as AND', (l) => mapPods(l, (p) => (p.nodeAffinity && p.nodeAffinity.length > 1 ? { ...p, nodeAffinity: [p.nodeAffinity.flat()] } : p))),
  notInMeansIn: t('reads NotIn as In', (l) => mapPods(l, (p) => (p.nodeAffinity ? { ...p, nodeAffinity: p.nodeAffinity.map((term) => term.map((e) => (e.operator === 'NotIn' ? { ...e, operator: 'In' as const } : e))) } : p))),
  preferredIsRequired: t('treats preferred affinity as required', (l) => mapPods(l, (p) => (p.preferred ? { ...p, nodeAffinity: [p.preferred.flatMap((x) => x.expr)] } : p))),
  ignoreTaints: t('ignores taints', (l) => mapNodes(l, (n) => ({ ...n, taints: undefined }))),
  ignoreEffect: t('matches tolerations by key and value only, ignoring the effect', (l) => mapPods(l, (p) => (p.tolerations ? { ...p, tolerations: p.tolerations.map((x) => ({ ...x, effect: undefined })) } : p))),
  ignoreValue: t('thinks Equal ignores the value', (l) => mapPods(l, (p) => (p.tolerations ? { ...p, tolerations: p.tolerations.map((x) => ({ ...x, operator: 'Exists' as const, value: undefined })) } : p))),
  tolerationAttracts: t('thinks a toleration pulls a pod onto the tainted node', (l) => {
    const tainted = l.nodes.filter((n) => n.taints?.length);
    return mapPods(l, (p) => {
      const pulled = tainted.filter((n) => n.taints!.some((tt) => p.tolerations?.some((x) => x.key === tt.key)));
      return pulled.length ? { ...p, nodeAffinity: [[{ key: 'kubernetes.io/hostname', operator: 'In', values: pulled.map((n) => n.name) }]] } : p;
    });
  }),
  preferNoScheduleBlocks: t('thinks PreferNoSchedule blocks pods', (l) => mapNodes(l, (n) => ({ ...n, taints: n.taints?.map((x) => (x.effect === 'PreferNoSchedule' ? { ...x, effect: 'NoSchedule' as const } : x)) }))),
  cordonIgnored: t('forgets the cordoned node takes no new pods', (l) => mapNodes(l, (n) => ({ ...n, unschedulable: undefined }))),
  forgetDrain: t('plans as if the drain never comes', (l) => { const c = clone(l); c.events = c.events.map((e) => (e && e.kind === 'drain' ? null : e)); return c; }),
  ignoreAnti: t('ignores anti-affinity', (l) => mapPods(l, (p) => ({ ...p, podAntiAffinity: undefined }))),
  zoneAsHost: t('reads topologyKey zone as hostname', (l) => mapPods(l, (p) => ({
    ...p,
    podAntiAffinity: p.podAntiAffinity?.map((x) => ({ ...x, topologyKey: 'kubernetes.io/hostname' as const })),
    podAffinity: p.podAffinity?.map((x) => ({ ...x, topologyKey: 'kubernetes.io/hostname' as const })),
  }))),
  ignoreSpread: t('ignores the topology spread constraint', (l) => mapPods(l, (p) => ({ ...p, spread: undefined }))),
  ignoreAffinity: t('ignores pod affinity', (l) => mapPods(l, (p) => ({ ...p, podAffinity: undefined }))),
  forgetDaemonSet: t('forgets the DaemonSet needs room on every node', (l) => {
    const c = clone(l); c.daemonSets = undefined; c.events = c.events.map((e) => (e && e.kind === 'daemonSet' ? null : e)); return c;
  }),
  daemonSkipsTaints: t("thinks the DaemonSet skips the tainted node", (l) => {
    const c = clone(l);
    c.daemonSets = c.daemonSets?.map((d) => ({ ...d, tolerations: undefined }));
    c.events = c.events.map((e) => (e && e.kind === 'daemonSet' ? { ...e, ds: { ...e.ds, tolerations: undefined } } : e));
    return c;
  }),
  daemonEverywhere: t('thinks a DaemonSet always runs on every node', (l) => {
    const c = clone(l);
    c.daemonSets = c.daemonSets?.map((d) => ({ ...d, nodeSelector: undefined }));
    c.events = c.events.map((e) => (e && e.kind === 'daemonSet' ? { ...e, ds: { ...e.ds, nodeSelector: undefined } } : e));
    return c;
  }),
  drainTakesDaemons: t('thinks drain also removes DaemonSet pods', (l) => {
    const c = clone(l);
    // Model the belief: the drained node's DaemonSet pods leave too, freeing their room for wave 2.
    c.daemonSets = c.daemonSets?.map((d) => ({ ...d, nodeSelector: { ...d.nodeSelector, 'not-drained': 'yes' } }));
    const drained = c.events.find((e) => e && e.kind === 'drain') as { node: string } | undefined;
    c.nodes = c.nodes.map((n) => (n.name === drained?.node ? n : { ...n, labels: { ...n.labels, 'not-drained': 'yes' } }));
    return c;
  }),
  priorityIgnored: t('thinks every pod is equal', (l) => mapPods(l, (p) => ({ ...p, priority: 0, priorityClassName: undefined }))),
  neverPreempts: t('thinks preemptionPolicy: Never still preempts', (l) => mapPods(l, (p) => ({ ...p, preemptionPolicy: undefined }))),
};
