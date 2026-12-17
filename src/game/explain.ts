// Turns a refused drop into words: what the scheduler saw on this node, and why that refuses the pod.
import {
  type Cluster, type NodeSpec, type PodSpec, R, type Reason, domainOf, nodeLabels, requests, tolerates, used,
} from './model.ts';
import { CLI } from '../brand.ts';

export const cpu = (m: number) => (m % 1000 === 0 ? `${m / 1000}` : `${m}m`);
export const mem = (mi: number) => (mi >= 1024 && mi % 1024 === 0 ? `${mi / 1024}Gi` : `${mi}Mi`);
const taintStr = (t: { key: string; value?: string; effect: string }) => `${t.key}${t.value !== undefined ? `=${t.value}` : ''}:${t.effect}`;
const tolStr = (t: { key?: string; operator?: string; value?: string; effect?: string }) =>
  `key: ${t.key ?? '(any)'}, operator: ${t.operator ?? 'Equal'}${t.value !== undefined ? `, value: "${t.value}"` : ''}${t.effect ? `, effect: ${t.effect}` : ''}`;

export interface Why { saw: string; why: string; topic: string; field: string }

export function explain(pod: PodSpec, node: NodeSpec, reasons: Reason[], c: Cluster): Why {
  const r = reasons[0];
  if (r === R.unschedulable) {
    return { topic: 'cordon', field: 'Unschedulable', saw: `${node.name} is cordoned (Unschedulable: true).`, why: `A cordoned node takes no new pods. Running pods stay until they are drained; ${CLI === 'oc' ? 'oc adm uncordon' : 'kubectl uncordon'} brings the node back.` };
  }
  if (r === R.taint) {
    const t = (node.taints ?? []).find((x) => x.effect !== 'PreferNoSchedule' && !tolerates(pod.tolerations, x))!;
    const sameKey = (pod.tolerations ?? []).filter((x) => x.key === t.key);
    const saw = `${node.name} has the taint ${taintStr(t)}. ${pod.name} tolerates ${pod.tolerations?.length ? pod.tolerations.filter((x) => !x.key?.startsWith('node.kubernetes.io/')).map(tolStr).join('; ') || 'only node-condition taints' : 'nothing'}.`;
    let why = `A ${t.effect} taint keeps out every pod without a matching toleration.`;
    let topic = 'taints';
    if (sameKey.some((x) => x.effect && x.effect !== t.effect)) { why = `The toleration's effect is ${sameKey.find((x) => x.effect)!.effect}, the taint's is ${t.effect}. Key, value and effect must all match (a toleration with no effect matches every effect).`; topic = 'effects'; }
    else if (sameKey.some((x) => (x.operator ?? 'Equal') === 'Equal' && x.value !== t.value)) { why = `operator: Equal needs the same value ("${t.value}"). operator: Exists would match any value of ${t.key}.`; topic = 'exists'; }
    else if (pod.daemonSet) { why = 'A DaemonSet only tolerates node-condition taints by itself. Your own taints need tolerations in its pod template.'; topic = 'dsTaints'; }
    return { topic, field: 'tolerations', saw, why: `${why} The real event doesn't name the taint: ${CLI} describe node ${node.name} shows it.` };
  }
  if (r === R.affinity) {
    const L = nodeLabels(node);
    const own = Object.entries(node.labels ?? {}).map(([k, v]) => `${k}=${v}`).join(', ') || 'no labels of its own';
    if (pod.daemonSet) return { topic: 'daemonSet', field: 'nodeAffinity', saw: `${pod.name} is pinned to one node by its DaemonSet.`, why: 'The DaemonSet controller gives each of its pods node affinity to a single node. It can run nowhere else.' };
    const sel = Object.entries(pod.nodeSelector ?? {});
    const miss = sel.find(([k, v]) => L[k] !== v);
    if (miss) {
      const near = Object.keys(L).find((k) => k !== miss[0] && k.replace(/[-_.]/g, '').toLowerCase() === miss[0].replace(/[-_.]/g, '').toLowerCase());
      const nearV = L[miss[0]] !== undefined && L[miss[0]].toLowerCase() === miss[1].toLowerCase();
      return {
        topic: near || nearV ? 'labels' : 'nodeSelector', field: 'nodeSelector',
        saw: `${pod.name} selects ${miss[0]}=${miss[1]}. ${node.name} has ${own}.`,
        why: near ? `${near} is not ${miss[0]}: a selector matches the exact key.` : nearV ? `${L[miss[0]]} is not ${miss[1]}: values are case-sensitive.` : 'Every label in nodeSelector must be on the node with exactly that value.',
      };
    }
    return { topic: 'nodeAffinity', field: 'nodeAffinity', saw: `${node.name} has ${own}, zone ${node.zone}.`, why: 'None of the pod\'s nodeSelectorTerms match this node. Terms are ORed; the expressions inside one term are ANDed.' };
  }
  if (r === R.cpu || r === R.memory || r === R.pods) {
    const u = used(c, node.name), q = requests(pod);
    const parts: string[] = [];
    if (reasons.includes(R.cpu)) parts.push(`${pod.name} requests cpu ${cpu(q.cpu)}; ${node.name} has ${cpu(node.allocatable.cpu - u.cpu)} left (allocatable ${cpu(node.allocatable.cpu)}, ${cpu(u.cpu)} already requested).`);
    if (reasons.includes(R.memory)) parts.push(`${pod.name} requests memory ${mem(q.memory)}; ${node.name} has ${mem(node.allocatable.memory - u.memory)} left (allocatable ${mem(node.allocatable.memory)}).`);
    let why = 'The scheduler adds up requests on the node and compares them with Allocatable.';
    let topic = reasons.includes(R.cpu) ? 'requests' : 'memory';
    if (!pod.resources.requests && pod.resources.limits) { why = 'This pod sets only limits, so Kubernetes copied them into its requests. That is what counts.'; topic = 'limitsOnly'; }
    else if (reasons.includes(R.cpu) && u.cpu + q.cpu <= node.capacity.cpu) { why += ` Capacity (${cpu(node.capacity.cpu)}) would fit it, but only Allocatable is room for pods.`; topic = 'allocatable'; }
    else if (reasons.includes(R.memory) && u.memory + q.memory <= node.capacity.memory) { why += ` Capacity (${mem(node.capacity.memory)}) would fit it, but only Allocatable is room for pods.`; topic = 'allocatable'; }
    if (reasons.includes(R.pods)) parts.push(`${node.name} already runs its maximum number of pods.`);
    return { topic, field: 'resources', saw: parts.join(' '), why };
  }
  if (r === R.spread) {
    const s = pod.spread!;
    const counts = new Map<string, number>();
    for (const n of c.nodes) counts.set(domainOf(n, s.topologyKey), 0);
    for (const p of c.placed) if (p.pod.app === pod.app) { const n = c.nodes.find((x) => x.name === p.node); if (n) counts.set(domainOf(n, s.topologyKey), (counts.get(domainOf(n, s.topologyKey)) ?? 0) + 1); }
    const d = domainOf(node, s.topologyKey);
    const list = [...counts.entries()].map(([k, v]) => `${k} ${v}`).join(', ');
    return { topic: 'spread', field: 'topologySpreadConstraints', saw: `${pod.app} pods now: ${list}. Here would make ${d} ${(counts.get(d) ?? 0) + 1}, while the fewest is ${Math.min(...counts.values())}.`, why: `maxSkew ${s.maxSkew}: no ${s.topologyKey === 'kubernetes.io/hostname' ? 'node' : 'zone'} may have more than ${s.maxSkew} above the one with the fewest. Fill the emptiest first.` };
  }
  if (r === R.existingAnti || r === R.anti) {
    const t = (r === R.anti ? pod.podAntiAffinity : c.placed.find((p) => p.pod.podAntiAffinity?.some((x) => x.app === pod.app))?.pod.podAntiAffinity)?.[0];
    const key = t?.topologyKey ?? 'kubernetes.io/hostname';
    const other = c.placed.find((p) => p.pod.app === (r === R.anti ? t?.app : p.pod.app) && domainOf(c.nodes.find((n) => n.name === p.node)!, key) === domainOf(node, key) && (r === R.anti || p.pod.podAntiAffinity?.some((x) => x.app === pod.app)));
    const scope = key === 'kubernetes.io/hostname' ? `on ${node.name}` : `in ${node.zone}`;
    return { topic: key === 'kubernetes.io/hostname' ? 'antiAffinity' : 'topologyKey', field: 'podAntiAffinity', saw: `${other?.pod.name ?? 'A matching pod'} already runs ${scope}.`, why: `Required anti-affinity with topologyKey ${key}: no two matching pods may share ${key === 'kubernetes.io/hostname' ? 'a node' : 'a zone'}.` };
  }
  const t = pod.podAffinity![0];
  return { topic: 'podAffinity', field: 'podAffinity', saw: `No ${t.app} pod runs ${t.topologyKey === 'kubernetes.io/hostname' ? `on ${node.name}` : `in ${node.zone}`} yet.`, why: `Pod affinity: ${pod.name} may only land where a ${t.app} pod already runs (${t.topologyKey}). Place ${t.app} first.` };
}
