// Real-looking YAML for a pod and `describe node` lines for a node, trimmed to what the scheduler reads.
import type { NodeSpec, PodSpec, Toleration } from './model.ts';
import { cpu, mem } from './explain.ts';

const q = (v: string) => (/^(true|false|yes|no|\d+)$/.test(v) ? `"${v}"` : v);
const tolLines = (t: Toleration, ind: string) => [
  ...(t.key ? [`${ind}- key: ${t.key}`, `${ind}  operator: ${t.operator ?? 'Equal'}`] : [`${ind}- operator: ${t.operator ?? 'Exists'}`]),
  ...(t.value !== undefined ? [`${ind}  value: ${q(t.value)}`] : []),
  ...(t.effect ? [`${ind}  effect: ${t.effect}`] : []),
];

export function podYaml(p: PodSpec, kind = p.daemonSet ? 'Pod   # made by DaemonSet ' + p.daemonSet : 'Pod'): string {
  const L: string[] = [`kind: ${kind}`, 'metadata:', `  name: ${p.name}`, '  labels:', `    app: ${p.app}`, 'spec:'];
  if (p.priorityClassName) L.push(`  priorityClassName: ${p.priorityClassName}   # value: ${p.priority}`);
  if (p.preemptionPolicy) L.push(`  preemptionPolicy: ${p.preemptionPolicy}`);
  const sel = Object.entries(p.nodeSelector ?? {});
  if (sel.length) { L.push('  nodeSelector:'); for (const [k, v] of sel) L.push(`    ${k}: ${q(v)}`); }
  const tols = (p.tolerations ?? []).filter((t) => !t.key?.startsWith('node.kubernetes.io/'));
  if (tols.length) { L.push('  tolerations:'); for (const t of tols) L.push(...tolLines(t, '  ')); }
  if (p.daemonSet && p.tolerations?.some((t) => t.key?.startsWith('node.kubernetes.io/'))) L.push('  # + node-condition tolerations the DaemonSet controller adds');
  const aff = p.nodeAffinity?.length || p.preferred?.length || p.podAffinity?.length || p.podAntiAffinity?.length;
  if (aff) {
    L.push('  affinity:');
    if (p.nodeAffinity?.length || p.preferred?.length) {
      L.push('    nodeAffinity:');
      if (p.nodeAffinity?.length) {
        L.push('      requiredDuringSchedulingIgnoredDuringExecution:', '        nodeSelectorTerms:');
        for (const term of p.nodeAffinity) {
          L.push('        - matchExpressions:');
          for (const e of term) { L.push(`          - key: ${e.key}`, `            operator: ${e.operator}`); if (e.values) L.push(`            values: [${e.values.map(q).join(', ')}]`); }
        }
      }
      if (p.preferred?.length) {
        L.push('      preferredDuringSchedulingIgnoredDuringExecution:');
        for (const pr of p.preferred) {
          L.push(`      - weight: ${pr.weight}`, '        preference:', '          matchExpressions:');
          for (const e of pr.expr) { L.push(`          - key: ${e.key}`, `            operator: ${e.operator}`); if (e.values) L.push(`            values: [${e.values.map(q).join(', ')}]`); }
        }
      }
    }
    for (const [name, list] of [['podAffinity', p.podAffinity], ['podAntiAffinity', p.podAntiAffinity]] as const) {
      if (!list?.length) continue;
      L.push(`    ${name}:`, '      requiredDuringSchedulingIgnoredDuringExecution:');
      for (const t of list) L.push('      - labelSelector:', '          matchLabels:', `            app: ${t.app}`, `        topologyKey: ${t.topologyKey}`);
    }
  }
  if (p.spread) {
    L.push('  topologySpreadConstraints:', `  - maxSkew: ${p.spread.maxSkew}`, `    topologyKey: ${p.spread.topologyKey}`, `    whenUnsatisfiable: ${p.spread.whenUnsatisfiable ?? 'DoNotSchedule'}`, '    labelSelector:', '      matchLabels:', `        app: ${p.app}`);
  }
  L.push('  containers:', `  - name: ${p.app}`, '    resources:');
  const r = p.resources;
  if (r.requests) { L.push('      requests:'); if (r.requests.cpu !== undefined) L.push(`        cpu: ${cpu(r.requests.cpu)}`); if (r.requests.memory !== undefined) L.push(`        memory: ${mem(r.requests.memory)}`); }
  if (r.limits && (r.limits.cpu !== undefined || r.limits.memory !== undefined)) { L.push('      limits:'); if (r.limits.cpu !== undefined) L.push(`        cpu: ${q(cpu(r.limits.cpu))}`); if (r.limits.memory !== undefined) L.push(`        memory: ${mem(r.limits.memory)}`); }
  return L.join('\n');
}

export function describeNode(n: NodeSpec): string {
  const labels = [`kubernetes.io/hostname=${n.name}`, `topology.kubernetes.io/zone=${n.zone}`, ...Object.entries(n.labels ?? {}).map(([k, v]) => `${k}=${v}`)];
  const L = [`Name:               ${n.name}`, `Labels:             ${labels[0]}`, ...labels.slice(1).map((l) => `                    ${l}`)];
  const taints = (n.taints ?? []).map((t) => `${t.key}${t.value !== undefined ? '=' + t.value : ''}:${t.effect}`);
  if (n.unschedulable) taints.unshift('node.kubernetes.io/unschedulable:NoSchedule');
  L.push(`Taints:             ${taints[0] ?? '<none>'}`, ...taints.slice(1).map((t) => `                    ${t}`));
  L.push(`Unschedulable:      ${n.unschedulable ? 'true' : 'false'}`);
  L.push('Capacity:', `  cpu:     ${cpu(n.capacity.cpu)}`, `  memory:  ${mem(n.capacity.memory)}`, 'Allocatable:', `  cpu:     ${cpu(n.allocatable.cpu)}`, `  memory:  ${mem(n.allocatable.memory)}`);
  return L.join('\n');
}

/** One plain-English line for a pod (Easy mode, fields of the current world only). */
export function plainLine(p: PodSpec, topics: Set<string>): string {
  const parts: string[] = [];
  const req = p.resources.requests, lim = p.resources.limits;
  if (topics.has('requests') || topics.has('limits') || topics.has('limitsOnly') || topics.has('memory')) {
    if (!req && lim) parts.push(`no requests, so it requests its limits: ${cpu(lim.cpu ?? 0)} CPU${lim.memory ? `, ${mem(lim.memory)}` : ''}`);
    else parts.push(`needs ${cpu(req?.cpu ?? 0)} CPU${req?.memory ? ` and ${mem(req.memory)}` : ''} free${lim ? ' (limits are not counted)' : ''}`);
  }
  if ((topics.has('nodeSelector') || topics.has('labels')) && p.nodeSelector) parts.push(`only nodes labelled ${Object.entries(p.nodeSelector).map(([k, v]) => `${k}=${v}`).join(' and ')}`);
  if (topics.has('nodeAffinity') && p.nodeAffinity) parts.push(`nodes matching ${p.nodeAffinity.length > 1 ? 'any one of its terms' : 'every expression in its term'}`);
  if (topics.has('preferred') && p.preferred) parts.push('prefers some nodes, but can run anywhere it fits');
  if ((topics.has('taints') || topics.has('tolerations') || topics.has('effects') || topics.has('exists')) && p.tolerations?.length) parts.push('may use nodes whose taints its tolerations match (key, value and effect); not pulled to them');
  if ((topics.has('antiAffinity') || topics.has('topologyKey')) && p.podAntiAffinity) parts.push(`not in the same ${p.podAntiAffinity[0].topologyKey === 'kubernetes.io/hostname' ? 'node' : 'zone'} as another ${p.podAntiAffinity[0].app}`);
  if (topics.has('spread') && p.spread) parts.push(`spread over zones: at most ${p.spread.maxSkew} more than the emptiest`);
  if (topics.has('podAffinity') && p.podAffinity) parts.push(`only where a ${p.podAffinity[0].app} pod already runs`);
  if ((topics.has('priority') || topics.has('preemption')) && p.priority !== undefined) parts.push(`priority ${p.priority}`);
  return parts.join('; ');
}
