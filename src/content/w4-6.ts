import type { Level } from '../game/level.ts';
import { BIG, DS, HOST, N, P, ZONE, reps, taint, tol } from './build.ts';
import { T } from './traps.ts';

const ssd = { disktype: 'ssd' };
const prod: [string, number] = ['prod', 1000];
const low: [string, number] = ['batch-low', 0];
const high: [string, number] = ['payments-critical', 1000000];

// ---------------------------------------------------------------- World 4: Apart
export const W4: Level[] = [
  {
    kind: 'puzzle', id: '4-1', world: 4, title: 'One per node',
    goal: 'web has pod anti-affinity on kubernetes.io/hostname.',
    aha: 'Required anti-affinity on hostname means no two matching pods may share a node: at most one web per node.',
    nodes: [N('node-1', 'zone-a', 2000, BIG), N('node-2', 'zone-a', 1500, BIG), N('node-3', 'zone-a', 1500, 1024), N('node-4', 'zone-a', 1000, BIG, { labels: ssd })],
    waves: [[...reps(3, 'web', 'web', 1000, 512, { anti: [['web', HOST]] }), P('db', 'db', 1000, 2048, { sel: ssd }), P('api', 'api', 1000, 512), P('cache', 'cache', 500, 1024), P('cron', 'cron', 500, 256)]],
    events: [null], trap: T.ignoreAnti, teaches: ['antiAffinity'],
  },
  {
    kind: 'puzzle', id: '4-2', world: 4, title: 'One per zone',
    goal: 'Same rule, wider topology: api uses topology.kubernetes.io/zone.',
    aha: 'The topologyKey sets the size of "together": hostname is one node, zone is every node in that zone.',
    nodes: [
      N('a-1', 'zone-a', 2000, BIG), N('a-2', 'zone-a', 1000, 1024),
      N('b-1', 'zone-b', 2000, BIG), N('b-2', 'zone-b', 1000, BIG, { labels: ssd }),
      N('c-1', 'zone-c', 1500, BIG),
    ],
    waves: [[...reps(3, 'api', 'api', 1000, 1024, { anti: [['api', ZONE]] }), P('db', 'db', 1000, 2048, { sel: ssd }), ...reps(2, 'web', 'web', 1000, 1536, { anti: [['web', HOST]] }), P('cron', 'cron', 500, 256), P('cache', 'cache', 1000, 1536, { aff: [[{ key: 'topology.kubernetes.io/zone', operator: 'In', values: ['zone-a'] }]] })]],
    events: [null], trap: T.zoneAsHost, teaches: ['topologyKey'],
  },
  {
    kind: 'puzzle', id: '4-3', world: 4, title: 'Spread evenly',
    goal: 'Four web replicas, three zones, maxSkew: 1.',
    aha: 'maxSkew 1: no zone may have more than one web above the zone with the fewest. Four replicas over three zones: 2, 1, 1.',
    nodes: [
      N('a-1', 'zone-a', 2000, 1024), N('b-1', 'zone-b', 2000, BIG),
      N('c-1', 'zone-c', 2000, BIG, { labels: ssd }), N('c-2', 'zone-c', 1000, BIG),
    ],
    waves: [[...reps(4, 'web', 'web', 1000, 512, { spread: [1, ZONE] }), P('db', 'db', 1500, 2048, { sel: ssd }), P('api', 'api', 1000, 2048), P('cron', 'cron', 500, 256)]],
    events: [null], trap: T.ignoreSpread, teaches: ['spread'],
  },
  {
    kind: 'puzzle', id: '4-4', world: 4, title: 'Three-zone Sudoku',
    goal: 'web spreads over zones, cache follows web, api keeps to one per zone.',
    aha: 'Try db on c-1: zone c then has no room for both web and api. So db goes on a-1, and the rest follows.',
    nodes: [
      N('a-1', 'zone-a', 2000, BIG, { labels: ssd }), N('a-2', 'zone-a', 2000, BIG),
      N('b-1', 'zone-b', 2000, BIG), N('b-2', 'zone-b', 1000, BIG),
      N('c-1', 'zone-c', 2000, BIG, { labels: ssd }), N('c-2', 'zone-c', 1000, BIG),
    ],
    waves: [[
      ...reps(3, 'web', 'web', 1000, 512, { anti: [['web', HOST]], spread: [1, ZONE] }),
      ...reps(2, 'cache', 'cache', 500, 512, { podAff: [['web', HOST]], anti: [['cache', HOST]] }),
      P('db', 'db', 1500, 2048, { sel: ssd }),
      ...reps(3, 'api', 'api', 1000, 512, { anti: [['api', ZONE]] }),
    ]],
    events: [null], trap: T.ignoreSpread, teaches: ['podAffinity'],
  },
  {
    kind: 'puzzle', id: '4-5', world: 4, title: 'Zone outage',
    goal: 'After you schedule, zone-b goes dark. Two web pods and the api must still be running.',
    aha: 'Nothing in web\'s YAML spreads it here, so you had to. That is what topology spread and zone anti-affinity are for.',
    nodes: [
      N('a-1', 'zone-a', 2000, BIG), N('b-1', 'zone-b', 2000, BIG), N('b-2', 'zone-b', 2000, BIG, { labels: ssd }),
      N('c-1', 'zone-c', 1000, 512),
    ],
    waves: [[...reps(3, 'web', 'web', 1000, 512), P('db', 'db', 1500, 2048, { sel: ssd }), P('api', 'api', 1000, 1024), P('queue', 'queue', 1000, 512, { aff: [[{ key: 'topology.kubernetes.io/zone', operator: 'In', values: ['zone-b'] }]] }), P('cron', 'cron', 500, 256)]],
    events: [{ kind: 'zoneDown', zone: 'zone-b', keep: [{ app: 'web', min: 2 }, { app: 'api', min: 1 }] }],
    trap: { label: 'forgets the outage', mutate: (l) => ({ ...structuredClone({ ...l, trap: undefined }), events: [null] }) },
    teaches: ['outage'],
  },
  {
    kind: 'case', id: '4-6', world: 4, title: 'Why Pending? Spread',
    goal: 'web-4 is Pending. Pick the change that lets it run.',
    aha: "didn't match pod topology spread constraints: the zones with room would make the spread too uneven.",
    nodes: [N('a-1', 'zone-a', 2000, 4096), N('b-1', 'zone-b', 2000, 4096), N('c-1', 'zone-c', 1000, 4096)],
    running: [
      { pod: P('web-1', 'web', 1000, 512, { template: 'web', spread: [1, ZONE] }), node: 'a-1' },
      { pod: P('web-2', 'web', 1000, 512, { template: 'web', spread: [1, ZONE] }), node: 'b-1' },
      { pod: P('db', 'db', 1000, 1024), node: 'c-1' },
    ],
    pending: P('web-4', 'web', 1000, 512, { template: 'web', spread: [1, ZONE] }),
    fixes: [
      { label: 'Allow a skew of 2', diff: 'topologySpreadConstraints:\n- maxSkew: 1\n+ maxSkew: 2', apply: (n, p) => ({ nodes: n, pod: { ...p, spread: { ...p.spread!, maxSkew: 2 } } }), why: 'zone-c has no web and no room, so it stays at 0. With maxSkew 2, a second web in zone-a is allowed.' },
      { label: 'Add anti-affinity on hostname', diff: '+ podAntiAffinity:\n+   … topologyKey: kubernetes.io/hostname', apply: (n, p) => ({ nodes: n, pod: { ...p, podAntiAffinity: [{ app: 'web', topologyKey: 'kubernetes.io/hostname' }] } }), why: 'Another rule only takes nodes away. The spread rule still refuses a-1 and b-1.' },
      { label: 'Request less memory', diff: 'requests:\n-  memory: 512Mi\n+  memory: 256Mi', apply: (n, p) => ({ nodes: n, pod: { ...p, resources: { requests: { cpu: 1000, memory: 256 } } } }), why: 'Memory was never short. The spread rule decides.' },
      { label: 'Add a toleration for every taint', diff: '+ tolerations:\n+ - operator: Exists', apply: (n, p) => ({ nodes: n, pod: { ...p, tolerations: [{ operator: 'Exists' }] } }), why: 'No node is tainted. Tolerations change nothing here.' },
    ],
    right: 0,
  },
];

// ---------------------------------------------------------------- World 5: Every node
const infraTaint = taint('dedicated', 'infra', 'NoSchedule');
const logAgent = DS('log-agent', 'log-agent', 500, 256, { tol: [tol('dedicated', undefined)] });
export const W5: Level[] = [
  {
    kind: 'puzzle', id: '5-1', world: 5, title: 'Already on every node',
    goal: 'A DaemonSet runs one log-agent pod on every node. It counts too.',
    aha: 'A DaemonSet puts one pod on every eligible node, and those pods request room like any other.',
    nodes: [N('node-1', 'zone-a', 2000, BIG), N('node-2', 'zone-a', 2000, BIG, { labels: ssd }), N('node-3', 'zone-a', 1500, BIG)],
    daemonSets: [DS('log-agent', 'log-agent', 500, 256)],
    waves: [[P('db', 'db', 1500, 2048, { sel: ssd }), ...reps(2, 'web', 'web', 1000, 512, { anti: [['web', HOST]] }), P('api', 'api', 500, 512)]],
    events: [null], trap: T.forgetDaemonSet, teaches: ['daemonSet'],
  },
  {
    kind: 'puzzle', id: '5-2', world: 5, title: 'Leave room for the agent',
    goal: 'After wave 1, the log-agent DaemonSet rolls out. Read its tolerations.',
    aha: 'The agent tolerates dedicated, so it also lands on the infra node. Every node it covers needs 500m free.',
    nodes: [
      N('infra-1', 'zone-a', 2000, BIG, { labels: { 'node-role': 'infra' }, taints: [infraTaint] }),
      N('node-1', 'zone-a', 2000, 2048), N('node-2', 'zone-a', 2500, BIG), N('node-3', 'zone-a', 3500, BIG, { labels: ssd }),
    ],
    waves: [[
      P('router', 'router', 1500, 256, { sel: { 'node-role': 'infra' }, tol: [tol('dedicated', 'infra', 'NoSchedule')] }),
      P('registry', 'registry', 500, 4096, { tol: [tol('dedicated', undefined)] }),
      ...reps(3, 'web', 'web', 1000, 256, { anti: [['web', HOST]] }),
      P('db', 'db', 1500, 256, { sel: ssd }), P('api', 'api', 1000, 256), P('job', 'job', 500, 256),
    ]],
    events: [{ kind: 'daemonSet', ds: logAgent }], trap: T.daemonSkipsTaints,
  },
  {
    kind: 'puzzle', id: '5-3', world: 5, title: 'Only the gpu nodes',
    goal: 'A gpu-monitor DaemonSet arrives after wave 1. It has a nodeSelector.',
    aha: "A DaemonSet's nodeSelector picks which nodes get its pod. Nodes it doesn't select need no room for it.",
    nodes: [
      N('gpu-1', 'zone-a', 2000, BIG, { labels: { gpu: 'true' } }), N('gpu-2', 'zone-a', 1500, BIG, { labels: { gpu: 'true' } }),
      N('node-1', 'zone-a', 2000, BIG), N('node-2', 'zone-a', 1500, BIG),
    ],
    waves: [[P('train', 'train', 1500, 4096, { sel: { gpu: 'true' } }), P('infer', 'infer', 1000, 2048, { sel: { gpu: 'true' } }), ...reps(2, 'web', 'web', 1000, 512, { anti: [['web', HOST]] }), P('api', 'api', 1000, 512), P('cron', 'cron', 500, 256)]],
    events: [{ kind: 'daemonSet', ds: DS('gpu-monitor', 'gpu-monitor', 500, 256, { sel: { gpu: 'true' } }) }],
    trap: T.daemonEverywhere,
  },
  {
    kind: 'puzzle', id: '5-4', world: 5, title: 'A node joins',
    goal: 'After wave 1, node-3 joins the cluster. Wave 2 can use it.',
    aha: 'When a node joins, the DaemonSet controller adds its pod there by itself. The new node has that much less room.',
    nodes: [N('node-1', 'zone-a', 2000, BIG, { labels: ssd }), N('node-2', 'zone-a', 2000, BIG)],
    daemonSets: [DS('log-agent', 'log-agent', 500, 256)],
    waves: [
      [P('db', 'db', 1000, 2048, { sel: ssd }), P('web-1', 'web', 1000, 512, { template: 'web', anti: [['web', HOST]] }), P('cron', 'cron', 500, 256)],
      [P('web-2', 'web', 1000, 512, { template: 'web', anti: [['web', HOST]] }), P('api', 'api', 500, 512, { sel: ssd })],
    ],
    events: [{ kind: 'nodeJoin', node: N('node-3', 'zone-a', 1500, BIG) }, null], trap: T.forgetDaemonSet, teaches: ['nodeJoin'],
  },
  {
    kind: 'puzzle', id: '5-5', world: 5, title: 'Not every taint',
    goal: 'node-exporter rolls out after wave 1. It has no tolerations of its own.',
    aha: "A DaemonSet only tolerates a few node-condition taints by itself. Your own taints keep its pods off unless you add tolerations.",
    nodes: [
      N('db-1', 'zone-a', 2000, BIG, { labels: { dedicated: 'db' }, taints: [taint('dedicated', 'db', 'NoSchedule')] }),
      N('node-1', 'zone-a', 2500, BIG), N('node-2', 'zone-a', 2000, BIG),
    ],
    waves: [[
      P('db', 'db', 1500, 4096, { sel: { dedicated: 'db' }, tol: [tol('dedicated', 'db', 'NoSchedule')] }),
      P('backup', 'backup', 500, 512, { tol: [tol('dedicated', 'db', 'NoSchedule')] }),
      ...reps(2, 'web', 'web', 1000, 512, { anti: [['web', HOST]] }), P('api', 'api', 1000, 512), P('cron', 'cron', 500, 256),
    ]],
    events: [{ kind: 'daemonSet', ds: DS('node-exporter', 'node-exporter', 500, 128) }],
    trap: {
      label: 'thinks a DaemonSet tolerates every taint',
      mutate: (l) => { const c = structuredClone({ ...l, trap: undefined }); c.events = c.events.map((e) => (e && e.kind === 'daemonSet' ? { ...e, ds: { ...e.ds, tolerations: [{ operator: 'Exists' as const }] } } : e)); return c; },
    },
  },
  {
    kind: 'case', id: '5-6', world: 5, title: 'Why Pending? A full node',
    goal: 'log-agent-node-3 is Pending. Pick the change that gets it running.',
    aha: 'A DaemonSet pod can only go to its own node. If that node is full, a high priority class lets it preempt.',
    nodes: [N('node-1', 'zone-a', 2000, 4096), N('node-2', 'zone-a', 2000, 4096), N('node-3', 'zone-a', 2000, 4096)],
    running: [
      { pod: P('web-1', 'web', 1900, 512, { template: 'web', prio: prod }), node: 'node-1' },
      { pod: P('api', 'api', 1900, 512, { prio: prod }), node: 'node-2' },
      { pod: P('batch', 'batch', 1900, 512, { prio: low }), node: 'node-3' },
    ],
    pending: { ...P('log-agent-node-3', 'log-agent', 200, 128, { template: 'log-agent', aff: [[{ key: 'kubernetes.io/hostname', operator: 'In', values: ['node-3'] }]] }), daemonSet: 'log-agent' },
    fixes: [
      { label: 'Lower its request to 150m', diff: 'requests:\n-  cpu: 200m\n+  cpu: 150m', apply: (n, p) => ({ nodes: n, pod: { ...p, resources: { requests: { cpu: 150, memory: 128 } } } }), why: 'node-3 has only 100m left. Still too much.' },
      { label: 'Tolerate every taint', diff: '+ tolerations:\n+ - operator: Exists', apply: (n, p) => ({ nodes: n, pod: { ...p, tolerations: [{ operator: 'Exists' }] } }), why: 'No taint is in the way; node-3 is simply full.' },
      { label: 'Use priorityClassName: system-node-critical', diff: '+ priorityClassName: system-node-critical', apply: (n, p) => ({ nodes: n, pod: { ...p, priorityClassName: 'system-node-critical', priority: 2000001000 } }), why: 'Higher than batch-low, so the scheduler preempts the batch pod on node-3 to make room.' },
      { label: 'Remove its node affinity', diff: '- affinity:\n-   nodeAffinity: … node-3', apply: (n, p) => ({ nodes: n, pod: { ...p, nodeAffinity: undefined } }), why: 'The DaemonSet controller sets that affinity: a DaemonSet pod belongs to one node. (And no node has 200m free.)' },
    ],
    right: 2,
  },
];

// ---------------------------------------------------------------- World 6: First in line
export const W6: Level[] = [
  {
    kind: 'puzzle', id: '6-1', world: 6, title: 'Make room',
    goal: 'The cluster is full. payments has a high priority class and arrives now.',
    aha: 'A pending pod with higher priority can preempt: the scheduler evicts lower-priority pods on one node to make room.',
    nodes: [N('node-1', 'zone-a', 2000, BIG), N('node-2', 'zone-a', 2000, BIG)],
    running: [
      { pod: P('web-1', 'web', 1000, 512, { template: 'web', prio: prod }), node: 'node-1' },
      { pod: P('batch', 'batch', 1000, 512, { prio: low }), node: 'node-1' },
      { pod: P('api', 'api', 1000, 512, { prio: prod }), node: 'node-2' },
      { pod: P('web-2', 'web', 1000, 512, { template: 'web', prio: prod }), node: 'node-2' },
    ],
    waves: [[], []],
    events: [{ kind: 'preempt', pod: P('payments', 'payments', 1000, 512, { prio: high }) }, null],
    pendingOk: ['batch'], trap: T.priorityIgnored, teaches: ['priority', 'preemption'],
  },
  {
    kind: 'puzzle', id: '6-2', world: 6, title: 'Who gets evicted?',
    goal: 'payments needs 1500m. Which node, and which pods go?',
    aha: 'The scheduler picks the node whose victims have the lowest priority, and evicts only as many as it needs.',
    nodes: [N('node-1', 'zone-a', 2500, BIG), N('node-2', 'zone-a', 2500, BIG), N('node-3', 'zone-a', 2500, BIG)],
    running: [
      { pod: P('web-1', 'web', 1000, 512, { template: 'web', prio: prod }), node: 'node-1' },
      { pod: P('batch-a', 'batch', 1000, 512, { prio: low }), node: 'node-1' },
      { pod: P('api', 'api', 1000, 512, { prio: prod }), node: 'node-2' },
      { pod: P('report', 'report', 1000, 512, { prio: ['reports', 100] }), node: 'node-2' },
      { pod: P('cache', 'cache', 1000, 512, { prio: prod }), node: 'node-3' },
      { pod: P('worker', 'worker', 1000, 512, { prio: prod }), node: 'node-3' },
      { pod: P('batch-b', 'batch', 500, 512, { prio: low }), node: 'node-3' },
    ],
    waves: [[], []],
    events: [{ kind: 'preempt', pod: P('payments', 'payments', 1500, 512, { prio: high }) }, null],
    pendingOk: ['batch'], trap: T.priorityIgnored,
  },
  {
    kind: 'puzzle', id: '6-3', world: 6, title: 'Never preempt',
    goal: 'nightly-report has a high priority but preemptionPolicy: Never.',
    aha: 'preemptionPolicy: Never keeps its place at the front of the queue, but it waits for room instead of evicting anyone.',
    nodes: [N('node-1', 'zone-a', 2000, BIG), N('node-2', 'zone-a', 2000, BIG)],
    running: [
      { pod: P('web-1', 'web', 1000, 512, { template: 'web', prio: prod }), node: 'node-1' },
      { pod: P('batch', 'batch', 1000, 512, { prio: low }), node: 'node-1' },
      { pod: P('api', 'api', 1000, 512, { prio: prod }), node: 'node-2' },
      { pod: P('batch-2', 'batch', 1000, 512, { prio: low }), node: 'node-2' },
    ],
    waves: [[], []],
    events: [{ kind: 'preempt', pod: P('nightly-report', 'nightly-report', 1000, 512, { prio: high, never: true }) }, null],
    pendingOk: ['nightly-report'], trap: T.neverPreempts, teaches: ['never'],
  },
  {
    kind: 'puzzle', id: '6-4', world: 6, title: 'Pending is fine',
    goal: 'More work than room. Every prod pod must run; batch can wait.',
    aha: "Pending isn't always broken: low-priority work waiting for room is the cluster doing its job.",
    nodes: [N('node-1', 'zone-a', 2000, BIG, { labels: ssd }), N('node-2', 'zone-a', 2000, BIG), N('node-3', 'zone-a', 1500, 1024)],
    waves: [[
      P('db', 'db', 1500, 2048, { sel: ssd, prio: prod }), ...reps(2, 'web', 'web', 1000, 512, { anti: [['web', HOST]], prio: prod }),
      P('api', 'api', 1000, 1024, { prio: prod }), P('cron', 'cron', 500, 1024, { prio: prod }),
      P('batch-a', 'batch', 1000, 2048, { prio: low }), P('batch-b', 'batch', 500, 512, { prio: low }),
    ]],
    events: [null], pendingOk: ['batch'], trap: T.ignoreMemory,
  },
  {
    kind: 'puzzle', id: '6-5', world: 6, title: 'Rush hour',
    goal: 'Place wave 1, then payments arrives. Leave the right pod to evict.',
    aha: 'Where you put low-priority work decides who gets preempted later. Keep it where it can make room.',
    nodes: [N('node-1', 'zone-a', 2500, BIG, { labels: ssd }), N('node-2', 'zone-a', 2000, BIG), N('node-3', 'zone-a', 1500, BIG, { taints: [taint('gpu', 'true', 'NoSchedule')] })],
    waves: [[
      P('db', 'db', 1500, 2048, { sel: ssd, prio: prod }), ...reps(2, 'web', 'web', 1000, 512, { anti: [['web', HOST]], prio: prod }),
      P('train', 'train', 1500, 2048, { tol: [tol('gpu', 'true', 'NoSchedule')], prio: low }), P('batch', 'batch', 500, 512, { prio: low }),
    ], []],
    events: [{ kind: 'preempt', pod: P('payments', 'payments', 1000, 512, { prio: high }) }, null],
    pendingOk: ['batch', 'train'], trap: T.ignoreTaints,
  },
  {
    kind: 'case', id: '6-6', world: 6, title: 'Why Pending? No victims',
    goal: 'checkout is Pending even though batch pods are running. Why, and what fixes it?',
    aha: 'No preemption victims found: a pod only preempts pods with lower priority than its own. Equal priority waits.',
    nodes: [N('node-1', 'zone-a', 2000, 4096), N('node-2', 'zone-a', 2000, 4096)],
    running: [
      { pod: P('batch-1', 'batch', 1500, 512, { template: 'batch' }), node: 'node-1' },
      { pod: P('batch-2', 'batch', 1500, 512, { template: 'batch' }), node: 'node-2' },
    ],
    pending: P('checkout', 'checkout', 1000, 512),
    fixes: [
      { label: 'Add preemptionPolicy: Never', diff: '+ preemptionPolicy: Never', apply: (n, p) => ({ nodes: n, pod: { ...p, preemptionPolicy: 'Never' } }), why: 'That stops preemption altogether. checkout still waits.' },
      { label: 'Raise its CPU limit', diff: '+ limits:\n+   cpu: 2', apply: (n, p) => ({ nodes: n, pod: { ...p, resources: { ...p.resources, limits: { cpu: 2000 } } } }), why: 'Limits never help a pod get scheduled.' },
      { label: 'Give it a higher priority class', diff: '+ priorityClassName: shop-high   # value: 1000', apply: (n, p) => ({ nodes: n, pod: { ...p, priorityClassName: 'shop-high', priority: 1000 } }), why: 'Now checkout outranks the batch pods (priority 0), so the scheduler can preempt one to make room.' },
      { label: 'Tolerate every taint', diff: '+ tolerations:\n+ - operator: Exists', apply: (n, p) => ({ nodes: n, pod: { ...p, tolerations: [{ operator: 'Exists' }] } }), why: 'There are no taints. The nodes are just full of equal-priority pods.' },
    ],
    right: 2,
  },
];

// ---------------------------------------------------------------- Finale
export const FINALE: Level[] = [
  {
    kind: 'puzzle', id: 'F', world: 7, title: 'The whole cluster',
    goal: 'Every rule at once. After wave 1, a-2 drains. Then the log-agent rolls out.',
    aha: 'You read requests, labels, taints, affinity, spread and DaemonSets, and planned for a drain. That is the scheduler\'s whole job.',
    nodes: [
      N('a-1', 'zone-a', 3000, BIG, { labels: ssd }), N('a-2', 'zone-a', 2000, BIG),
      N('b-1', 'zone-b', 2500, BIG), N('b-2', 'zone-b', 2000, BIG, { labels: { gpu: 'true' }, taints: [taint('gpu', 'true', 'NoSchedule')] }),
      N('c-1', 'zone-c', 2500, 2048), N('c-2', 'zone-c', 1000, 1024),
    ],
    waves: [
      [
        ...reps(3, 'web', 'web', 1000, 512, { anti: [['web', HOST]], spread: [1, ZONE] }),
        P('db', 'db', 1500, 2048, { sel: ssd }),
        P('train', 'train', 1500, 4096, { sel: { gpu: 'true' }, tol: [tol('gpu', 'true', 'NoSchedule')] }),
        P('api', 'api', 1000, 512), P('cron', 'cron', 500, 256),
      ],
      [P('cache', 'cache', 500, 512, { podAff: [['web', HOST]] }), P('queue', 'queue', 500, 2048)],
    ],
    events: [{ kind: 'drain', node: 'a-2' }, { kind: 'daemonSet', ds: DS('log-agent', 'log-agent', 500, 256) }],
    trap: T.forgetDaemonSet,
  },
];
