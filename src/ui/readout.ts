// Plain-English readouts for the side panel: what a node's details or a pod's spec say, for
// someone who has never seen `describe node` or a pod's YAML. The raw text sits underneath.
import type { NodeSpec, PodSpec } from '../game/model.ts';
import { h } from './dom.ts';

const BIG = 65536;
/** 3500 -> "3.5 CPU" */
export const cpuW = (m: number) => `${+(m / 1000).toFixed(3)} CPU`;
/** 6144 -> "6Gi", 1536 -> "1536Mi" (same units the labels in the hall use) */
export const memW = (mi: number) => (mi >= 1024 && mi % 1024 === 0 ? `${mi / 1024}Gi` : `${mi}Mi`);

type Row = [term: string, value: string, meaning: string];

function table(rows: Row[]) {
  return h('dl', { class: 'readout' }, ...rows.flatMap(([t, v, m]) => [
    h('dt', {}, t),
    h('dd', {}, h('b', {}, v), m ? h('span', { class: 'mean' }, m) : null),
  ]));
}

/** What a node offers, in plain words. `usedCpu`/`usedMem` are the requests of pods already on it. */
export function readNode(n: NodeSpec, usedCpu: number, usedMem: number, pods: string[], topics: Set<string>): HTMLElement {
  const bigMem = n.allocatable.memory >= BIG;
  const rows: Row[] = [];
  rows.push(['Room for pods', `${cpuW(n.allocatable.cpu)}${bigMem ? '' : ` · ${memW(n.allocatable.memory)}`}`,
    'Called Allocatable. The scheduler never fills a node past this.']);
  if (n.capacity.cpu !== n.allocatable.cpu || (!bigMem && n.capacity.memory !== n.allocatable.memory)) {
    rows.push(['Whole machine', `${cpuW(n.capacity.cpu)}${bigMem ? '' : ` · ${memW(n.capacity.memory)}`}`,
      `Called Capacity. The difference (${cpuW(n.capacity.cpu - n.allocatable.cpu)}${bigMem ? '' : `, ${memW(n.capacity.memory - n.allocatable.memory)}`}) is kept for the system, not for pods: the dark slots on the rack.`]);
  }
  rows.push(['Taken by pods', `${cpuW(usedCpu)}${bigMem ? '' : ` · ${memW(usedMem)}`}`, pods.length ? `The requests of ${pods.join(', ')}.` : 'Nothing is running here yet.']);
  rows.push(['Left for new pods', `${cpuW(n.allocatable.cpu - usedCpu)}${bigMem ? '' : ` · ${memW(n.allocatable.memory - usedMem)}`}`,
    'A pod fits only if what it requests is no more than this, for CPU and memory both.']);
  const labels = Object.entries(n.labels ?? {});
  if (labels.length || topics.has('labels') || topics.has('nodeSelector')) {
    rows.push(['Labels', labels.length ? labels.map(([k, v]) => `${k}=${v}`).join(', ') : 'only its name and zone',
      'Name tags on the node. A pod can ask for nodes with a certain tag; the match must be exact.']);
  }
  if (n.taints?.length) {
    rows.push(['Taints', n.taints.map((t) => `${t.key}${t.value !== undefined ? '=' + t.value : ''}:${t.effect}`).join(', '),
      n.taints.some((t) => t.effect !== 'PreferNoSchedule')
        ? 'Keep-out signs (the amber gate). Only pods with a matching toleration may come in.'
        : 'A soft keep-out sign: the scheduler avoids this node if it can, but may still use it.']);
  } else if (topics.has('taints')) rows.push(['Taints', 'none', 'No keep-out signs: any pod that fits may come in.']);
  if (n.unschedulable) rows.push(['Cordoned', 'yes', 'Closed to new pods (the red tape). Pods already here keep running.']);
  rows.push(['Zone', n.zone, 'Which part of the data center it sits in. Spreading pods over zones keeps an app up when one zone fails.']);
  return table(rows);
}

/** What a pod asks for, in plain words. */
export function readPod(p: PodSpec): HTMLElement {
  const req = p.resources.requests, lim = p.resources.limits;
  const rows: Row[] = [];
  if (!req && lim) {
    rows.push(['Needs free', `${cpuW(lim.cpu ?? 0)}${lim.memory ? ` · ${memW(lim.memory)}` : ''}`,
      'It sets limits but no requests, so Kubernetes copies the limits into its requests. That is what the scheduler counts.']);
  } else {
    rows.push(['Needs free', `${cpuW(req?.cpu ?? 0)}${req?.memory ? ` · ${memW(req.memory)}` : ''}`,
      'Its requests: what it reserves. A node must have at least this much left, for CPU and memory both.']);
    if (lim) rows.push(['Limit', `${lim.cpu !== undefined ? cpuW(lim.cpu) : ''}${lim.cpu !== undefined && lim.memory !== undefined ? ' · ' : ''}${lim.memory !== undefined ? memW(lim.memory) : ''}`,
      'The most it may use once running. The scheduler ignores limits when it picks a node.']);
  }
  if (p.nodeSelector) rows.push(['Only on nodes labelled', Object.entries(p.nodeSelector).map(([k, v]) => `${k}=${v}`).join(' and '), 'Its nodeSelector. Every label must be on the node, spelled exactly.']);
  if (p.nodeAffinity) rows.push(['Only on nodes where', p.nodeAffinity.map((term) => term.map((e) => `${e.key} ${e.operator}${e.values ? ' ' + e.values.join('/') : ''}`).join(' and ')).join('  OR  '), 'Its required node affinity. Any one line joined by OR is enough; every part joined by and must hold.']);
  if (p.preferred) rows.push(['Would like', p.preferred.map((x) => x.expr.map((e) => `${e.key} ${e.operator}${e.values ? ' ' + e.values.join('/') : ''}`).join(' and ')).join(', '), 'Preferred only: a bonus, never a rule. It can still run anywhere it fits.']);
  if (p.tolerations?.length) rows.push(['Tolerates', p.tolerations.map((t) => `${t.key ?? 'every taint'}${t.value !== undefined ? '=' + t.value : ''}${t.effect ? ':' + t.effect : ''}`).join(', '), 'It may go past keep-out signs that match (key, value and effect). It is not pulled toward them.']);
  if (p.podAntiAffinity) rows.push(['Keeps apart from', p.podAntiAffinity.map((t) => `other ${t.app} pods`).join(', '), `Never in the same ${p.podAntiAffinity[0].topologyKey === 'kubernetes.io/hostname' ? 'node' : 'zone'} as one of them, so one failure can't take them all.`]);
  if (p.podAffinity) rows.push(['Wants to be near', p.podAffinity.map((t) => `a ${t.app} pod`).join(', '), `Only in a ${p.podAffinity[0].topologyKey === 'kubernetes.io/hostname' ? 'node' : 'zone'} where one already runs.`]);
  if (p.spread) rows.push(['Spread', `at most ${p.spread.maxSkew} more per ${p.spread.topologyKey === 'kubernetes.io/hostname' ? 'node' : 'zone'}`, 'Its copies are counted per zone; no zone may get ahead of the emptiest by more than this.']);
  if (p.priority !== undefined) rows.push(['Priority', `${p.priority}${p.priorityClassName ? ` (${p.priorityClassName})` : ''}`, p.preemptionPolicy === 'Never' ? 'More important pods go first, but this one never evicts anyone to get a place.' : 'A higher number is more important. If there is no room, it may evict less important pods.']);
  if (p.daemonSet) rows.push(['Made by', `DaemonSet ${p.daemonSet}`, 'One copy runs on every node it is allowed on.']);
  return table(rows);
}

/** Short rule tags for a pod's label in the hall, so a level's rules are visible without the YAML. */
export function ruleTags(p: PodSpec): { text: string; decoy?: boolean; title: string }[] {
  const t: { text: string; decoy?: boolean; title: string }[] = [];
  const lim = p.resources.limits;
  if (lim && p.resources.requests) {
    const parts = [lim.cpu !== undefined ? cpuW(lim.cpu) : '', lim.memory !== undefined ? memW(lim.memory) : ''].filter(Boolean).join(' · ');
    if (parts) t.push({ text: `limit ${parts}`, decoy: true, title: 'Its limit: the most it may use once running. The scheduler ignores it.' });
  }
  if (lim && !p.resources.requests) t.push({ text: 'only a limit', title: 'No requests, so it requests its limits (that is the number shown).' });
  if (p.nodeSelector) t.push({ text: `needs ${Object.entries(p.nodeSelector).map(([k, v]) => `${k}=${v}`).join(', ')}`, title: 'nodeSelector: only nodes with these exact labels.' });
  if (p.nodeAffinity) t.push({ text: 'node rule', title: 'Required node affinity: open Spec to read which nodes pass.' });
  if (p.preferred) t.push({ text: 'would like …', decoy: true, title: 'Preferred node affinity: a wish, never a rule.' });
  if (p.tolerations?.length) t.push({ text: `tolerates ${p.tolerations.map((x) => x.key ?? 'every taint').join(', ')}`, title: 'May pass matching keep-out signs (key, value and effect). Not pulled toward them.' });
  if (p.podAntiAffinity) t.push({ text: `1 ${p.podAntiAffinity[0].app} per ${p.podAntiAffinity[0].topologyKey === 'kubernetes.io/hostname' ? 'node' : 'zone'}`, title: 'Pod anti-affinity: never together with another pod of that app.' });
  if (p.podAffinity) t.push({ text: `near ${p.podAffinity[0].app}`, title: `Pod affinity: only in a ${p.podAffinity[0].topologyKey === 'kubernetes.io/hostname' ? 'node' : 'zone'} where that app runs.` });
  if (p.spread) t.push({ text: `spread ≤${p.spread.maxSkew}`, title: 'Topology spread: no zone more than this many copies ahead of the emptiest.' });
  return t;
}
