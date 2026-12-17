import type { Level } from '../game/level.ts';
import { BIG, N, P, reps, taint, tol } from './build.ts';
import { T } from './traps.ts';

// ---------------------------------------------------------------- World 1: Fits
export const W1: Level[] = [
  {
    kind: 'puzzle', id: '1-1', world: 1, title: 'Room to run', guided: true,
    goal: 'Put every pod on a node with enough CPU left.',
    aha: 'A node takes a pod only if the CPU it has left covers what the pod requests.',
    nodes: [N('node-a', 'zone-a', 2000, BIG), N('node-b', 'zone-a', 1000, BIG), N('node-c', 'zone-a', 1000, BIG)],
    waves: [[P('db', 'db', 2000, 512), ...reps(2, 'web', 'web', 1000, 256)]],
    events: [null], teaches: ['requests'],
  },
  {
    kind: 'puzzle', id: '1-2', world: 1, title: "Limits don't count",
    goal: 'Place all six pods. Read requests and limits carefully.',
    aha: 'The scheduler adds up requests, never limits. A pod may use more than it requests, up to its limit, once it runs.',
    nodes: [
      N('node-a', 'zone-a', 3500, 6144, { cap: [4000, 7168] }),
      N('node-b', 'zone-a', 1500, 6144, { cap: [2000, 7168] }),
      N('node-c', 'zone-a', 1500, 1536, { cap: [2000, 2048] }),
    ],
    waves: [[
      P('db', 'db', 2000, 4096, { lim: [4000] }), ...reps(2, 'web', 'web', 1000, 1024),
      P('api', 'api', 1500, 2048, { lim: [3000] }), P('worker', 'worker', 500, 2048), P('cron', 'cron', 500, 512, { lim: [2000] }),
    ]],
    events: [null], trap: T.limitsAsRequests, teaches: ['limits', 'memory'],
  },
  {
    kind: 'puzzle', id: '1-3', world: 1, title: 'Memory matters',
    goal: 'CPU is easy here. Watch the memory column.',
    aha: 'A pod needs room for every resource it requests: one short resource is enough to refuse it.',
    nodes: [N('node-a', 'zone-a', 1000, 2048), N('node-b', 'zone-a', 2000, 4096), N('node-c', 'zone-a', 1000, 8192)],
    waves: [[P('cache', 'cache', 500, 6144), P('db', 'db', 1000, 3072), ...reps(2, 'web', 'web', 500, 512), P('api', 'api', 1000, 2048), P('queue', 'queue', 500, 1536)]],
    events: [null], trap: T.ignoreMemory,
  },
  {
    kind: 'puzzle', id: '1-4', world: 1, title: 'What the node can give',
    goal: 'Each node shows Capacity and Allocatable. Only one of them is room for pods.',
    aha: 'Allocatable is capacity minus what the node keeps for the system. The scheduler never fills past allocatable.',
    nodes: [
      N('node-a', 'zone-a', 3000, 7680, { cap: [3500, 8704] }),
      N('node-b', 'zone-a', 1500, 3072, { cap: [2000, 4096] }),
      N('node-c', 'zone-a', 1000, 1024, { cap: [1500, 2048] }),
      N('node-d', 'zone-a', 4000, 5120, { cap: [4500, 6144] }),
    ],
    waves: [[P('db', 'db', 2000, 4096), P('search', 'search', 2000, 3072), ...reps(3, 'web', 'web', 1000, 1024), P('api', 'api', 1500, 2048), P('auth', 'auth', 1000, 2048)]],
    events: [null], trap: T.capacityAsAllocatable, teaches: ['allocatable'],
  },
  {
    kind: 'puzzle', id: '1-5', world: 1, title: 'Only a limit',
    goal: 'One pod sets limits and no requests. What does it request?',
    aha: "If a container sets a limit but no request, Kubernetes copies the limit into the request. That's what the scheduler counts.",
    nodes: [N('node-a', 'zone-a', 2000, 1536), N('node-b', 'zone-a', 2000, 3072), N('node-c', 'zone-a', 1500, 1536)],
    waves: [[
      P('batch', 'batch', 1500, 1024, { limitsOnly: true }), P('api', 'api', 1000, 1024, { lim: [2000] }),
      ...reps(2, 'web', 'web', 500, 512, { lim: [1000] }), P('db', 'db', 1500, 2048), P('cron', 'cron', 500, 1024),
    ]],
    events: [null], trap: T.limitOnlyIsZero, teaches: ['limitsOnly'],
  },
  {
    kind: 'case', id: '1-6', world: 1, title: 'Why Pending? Out of memory',
    goal: 'report is Pending. Read the event, then pick the one change that gets it running.',
    aha: 'Insufficient memory means the request is too big for what any node has left. Limits never help.',
    nodes: [N('node-a', 'zone-a', 2000, 4096), N('node-b', 'zone-a', 2000, 4096), N('node-c', 'zone-a', 2000, 4096)],
    running: [
      { pod: P('db', 'db', 500, 2560), node: 'node-a' }, { pod: P('web-1', 'web', 500, 2048, { template: 'web' }), node: 'node-b' },
      { pod: P('api', 'api', 500, 2048), node: 'node-c' }, { pod: P('cache', 'cache', 500, 512), node: 'node-b' },
    ],
    pending: P('report', 'report', 500, 3072, { lim: [1000, 3072] }),
    fixes: [
      { label: 'Raise the memory limit', diff: 'limits:\n-  memory: 3Gi\n+  memory: 4Gi', apply: (n, p) => ({ nodes: n, pod: { ...p, resources: { ...p.resources, limits: { ...p.resources.limits, memory: 4096 } } } }), why: 'Limits are not used for scheduling; the request is still 3Gi.' },
      { label: 'Lower the memory request to what it uses', diff: 'requests:\n-  memory: 3Gi\n+  memory: 1536Mi', apply: (n, p) => ({ nodes: n, pod: { ...p, resources: { ...p.resources, requests: { ...p.resources.requests, memory: 1536 } } } }), why: 'node-a has 1536Mi left; a request that fits lets the scheduler place it. Measure real use first.' },
      { label: 'Delete the limits', diff: '- limits:\n-   cpu: 1\n-   memory: 3Gi', apply: (n, p) => ({ nodes: n, pod: { ...p, resources: { requests: p.resources.requests } } }), why: 'The request stays 3Gi, so nothing changes for the scheduler.' },
      { label: 'Request less CPU', diff: 'requests:\n-  cpu: 500m\n+  cpu: 250m', apply: (n, p) => ({ nodes: n, pod: { ...p, resources: { ...p.resources, requests: { ...p.resources.requests, cpu: 250 } } } }), why: 'CPU was never the problem: every node had CPU to spare.' },
    ],
    right: 1, teaches: ['events'],
  },
];

// ---------------------------------------------------------------- World 2: Labels
const ssd = { disktype: 'ssd' };
export const W2: Level[] = [
  {
    kind: 'puzzle', id: '2-1', world: 2, title: 'Pick by label',
    goal: 'Some pods choose nodes by label. Read each nodeSelector.',
    aha: 'nodeSelector lists labels a node must have. Every listed label must match exactly.',
    nodes: [N('node-a', 'zone-a', 2000, BIG, { labels: ssd }), N('node-b', 'zone-a', 2000, BIG, { labels: { disktype: 'hdd' } }), N('node-c', 'zone-a', 1500, 1280, { labels: { disktype: 'hdd', gpu: 'true' } })],
    waves: [[P('db', 'db', 1500, 1024, { sel: ssd }), P('train', 'train', 1000, 1024, { sel: { gpu: 'true' } }), ...reps(2, 'web', 'web', 1000, 512), P('api', 'api', 500, 512), P('cron', 'cron', 500, 256)]],
    events: [null], trap: T.ignoreSelector, teaches: ['labels', 'nodeSelector'],
  },
  {
    kind: 'puzzle', id: '2-2', world: 2, title: 'Spelled exactly',
    goal: 'Labels must match character for character.',
    aha: 'disk-type and disktype are different keys. A selector matches only the exact key and value.',
    nodes: [
      N('node-a', 'zone-a', 2000, BIG, { labels: { disktype: 'ssd' } }),
      N('node-b', 'zone-a', 2000, BIG, { labels: { 'disk-type': 'ssd' } }),
      N('node-c', 'zone-a', 1500, BIG, { labels: { disktype: 'SSD' } }),
    ],
    waves: [[P('db', 'db', 1500, 1024, { sel: ssd }), P('cache', 'cache', 500, 512, { sel: ssd }), ...reps(3, 'web', 'web', 1000, 512), P('api', 'api', 500, 512)]],
    events: [null], trap: T.labelLooksSame('node-b', 'disktype', 'ssd'),
  },
  {
    kind: 'puzzle', id: '2-3', world: 2, title: 'In and NotIn',
    goal: 'Node affinity can list values a label may or may not have.',
    aha: 'In needs the label with one of the values. NotIn passes nodes without that value, including nodes without the label.',
    nodes: [
      N('node-a', 'zone-a', 2000, BIG, { labels: { disktype: 'ssd' } }),
      N('node-b', 'zone-b', 2000, BIG, { labels: { disktype: 'nvme' } }),
      N('node-c', 'zone-c', 2000, BIG, { labels: { disktype: 'hdd' } }),
      N('node-d', 'zone-c', 500, BIG),
    ],
    waves: [[
      P('db', 'db', 1500, 1024, { aff: [[{ key: 'disktype', operator: 'In', values: ['ssd', 'nvme'] }, { key: 'topology.kubernetes.io/zone', operator: 'NotIn', values: ['zone-a'] }]] }),
      P('search', 'search', 1500, 1024, { aff: [[{ key: 'disktype', operator: 'In', values: ['ssd', 'nvme'] }]] }),
      P('batch', 'batch', 1000, 512, { aff: [[{ key: 'disktype', operator: 'NotIn', values: ['ssd', 'nvme'] }]] }),
      ...reps(2, 'web', 'web', 500, 256), P('api', 'api', 1000, 512),
      P('cron', 'cron', 500, 256, { aff: [[{ key: 'topology.kubernetes.io/zone', operator: 'NotIn', values: ['zone-a', 'zone-b'] }]] }),
    ]],
    events: [null], trap: T.notInMeansIn, teaches: ['nodeAffinity'],
  },
  {
    kind: 'puzzle', id: '2-4', world: 2, title: 'Either term will do',
    goal: 'Two nodeSelectorTerms: how do they combine?',
    aha: 'Separate nodeSelectorTerms are ORed: any one term is enough. Expressions inside one term are ANDed.',
    nodes: [
      N('node-a', 'zone-a', 2000, BIG, { labels: { gpu: 'true' } }),
      N('node-b', 'zone-a', 1500, BIG, { labels: { tier: 'fast' } }),
      N('node-c', 'zone-b', 2000, BIG, { labels: { tier: 'fast', gpu: 'true' } }),
      N('node-d', 'zone-b', 2000, BIG),
    ],
    waves: [[
      P('train', 'train', 2000, 1024, { aff: [[{ key: 'gpu', operator: 'In', values: ['true'] }], [{ key: 'tier', operator: 'In', values: ['fast'] }, { key: 'topology.kubernetes.io/zone', operator: 'In', values: ['zone-a'] }]] }),
      P('infer', 'infer', 1500, 1024, { aff: [[{ key: 'gpu', operator: 'In', values: ['true'] }, { key: 'tier', operator: 'In', values: ['fast'] }]] }),
      P('render', 'render', 1500, 1024, { aff: [[{ key: 'gpu', operator: 'Exists' }], [{ key: 'tier', operator: 'Exists' }]] }),
      ...reps(2, 'web', 'web', 1000, 512), P('api', 'api', 500, 512),
    ]],
    events: [null], trap: T.termsAnded,
  },
  {
    kind: 'puzzle', id: '2-5', world: 2, title: 'A wish, not a rule',
    goal: "One pod prefers the gpu node. Preferred isn't required.",
    aha: 'Preferred affinity only adds score. If the preferred node has no room, the pod lands elsewhere; it never stays Pending for it.',
    nodes: [N('gpu-1', 'zone-a', 2000, BIG, { labels: { gpu: 'true' } }), N('node-1', 'zone-a', 2500, BIG), N('node-2', 'zone-a', 1000, BIG)],
    waves: [[
      P('train', 'train', 2000, 1024, { sel: { gpu: 'true' } }),
      P('notebook', 'notebook', 1500, 1024, { pref: [{ weight: 80, expr: [{ key: 'gpu', operator: 'In', values: ['true'] }] }] }),
      ...reps(2, 'web', 'web', 1000, 512),
    ]],
    events: [null], trap: T.preferredIsRequired, teaches: ['preferred'],
  },
  {
    kind: 'case', id: '2-6', world: 2, title: 'Why Pending? No such label',
    goal: 'db is Pending. Its nodeSelector asks for a label. Which change gets it running?',
    aha: "didn't match Pod's node affinity/selector: compare the selector with the node labels, key and value.",
    nodes: [
      N('node-a', 'zone-a', 2000, 8192, { labels: { disktype: 'hdd' } }),
      N('node-b', 'zone-b', 2000, 8192, { labels: { disktype: 'ssd' } }),
      N('node-c', 'zone-c', 2000, 8192, { labels: { disktype: 'hdd' } }),
    ],
    running: [{ pod: P('web-1', 'web', 1000, 512, { template: 'web' }), node: 'node-a' }, { pod: P('api', 'api', 500, 512), node: 'node-b' }],
    pending: P('db', 'db', 1000, 2048, { sel: { disk: 'ssd' } }),
    fixes: [
      { label: 'Fix the key in the selector', diff: 'nodeSelector:\n-  disk: ssd\n+  disktype: ssd', apply: (n, p) => ({ nodes: n, pod: { ...p, nodeSelector: { disktype: 'ssd' } } }), why: 'node-b has disktype=ssd and room: the selector now matches.' },
      { label: 'Request less memory', diff: 'requests:\n-  memory: 2Gi\n+  memory: 1Gi', apply: (n, p) => ({ nodes: n, pod: { ...p, resources: { requests: { ...p.resources.requests, memory: 1024 } } } }), why: 'No node has a disk label at all; resources were never the problem.' },
      { label: 'Add a toleration for disk', diff: '+ tolerations:\n+ - key: disk\n+   operator: Exists', apply: (n, p) => ({ nodes: n, pod: { ...p, tolerations: [tol('disk', undefined)] } }), why: 'Tolerations are about taints. A missing label is still missing.' },
      { label: 'Change the value to SSD', diff: 'nodeSelector:\n-  disk: ssd\n+  disk: SSD', apply: (n, p) => ({ nodes: n, pod: { ...p, nodeSelector: { disk: 'SSD' } } }), why: 'The key is wrong too: no node has a label called disk.' },
    ],
    right: 0,
  },
];

// ---------------------------------------------------------------- World 3: Keep out
const gpuTaint = taint('gpu', 'true', 'NoSchedule');
export const W3: Level[] = [
  {
    kind: 'puzzle', id: '3-1', world: 3, title: 'Keep out',
    goal: 'A tainted node refuses pods that do not tolerate its taint.',
    aha: 'A NoSchedule taint keeps every pod off the node unless the pod has a matching toleration.',
    nodes: [N('db-1', 'zone-a', 2500, BIG, { labels: { dedicated: 'db' }, taints: [taint('dedicated', 'db', 'NoSchedule')] }), N('node-1', 'zone-a', 2000, BIG), N('node-2', 'zone-a', 1500, 768)],
    waves: [[
      P('db', 'db', 1500, 2048, { sel: { dedicated: 'db' }, tol: [tol('dedicated', 'db', 'NoSchedule')] }),
      P('backup', 'backup', 500, 512, { tol: [tol('dedicated', 'db', 'NoSchedule')] }),
      ...reps(2, 'web', 'web', 1000, 512), P('api', 'api', 1000, 1024), P('cron', 'cron', 500, 256),
    ]],
    events: [null], trap: T.ignoreTaints, teaches: ['taints', 'tolerations'],
  },
  {
    kind: 'puzzle', id: '3-2', world: 3, title: "Allowed, not pulled",
    goal: 'Three pods mention the gpu taint. Read each toleration to the end.',
    aha: "A toleration lets a pod onto a tainted node; it doesn't pull it there. To keep a pod on a node, add a selector too.",
    nodes: [
      N('gpu-1', 'zone-a', 4500, 16384, { labels: { accelerator: 'gpu' }, taints: [gpuTaint] }),
      N('node-1', 'zone-a', 2000, 1024), N('node-2', 'zone-a', 2000, 4096, { labels: ssd }),
    ],
    waves: [[
      P('train', 'train', 2000, 8192, { sel: { accelerator: 'gpu' }, tol: [tol('gpu', 'true', 'NoSchedule')] }),
      P('notebook', 'notebook', 1500, 2048, { tol: [tol('gpu', undefined)] }),
      P('metrics', 'metrics', 1000, 1024, { tol: [tol('gpu', 'true', 'NoExecute')] }),
      ...reps(2, 'web', 'web', 1000, 512), P('cache', 'cache', 500, 1024, { sel: ssd }), P('api', 'api', 500, 512),
    ]],
    events: [null], trap: T.ignoreEffect, teaches: ['effects'],
  },
  {
    kind: 'puzzle', id: '3-3', world: 3, title: 'Exists or Equal',
    goal: 'Two gpu nodes, two values. Which tolerations match which taint?',
    aha: 'operator: Exists matches any value of the key. operator: Equal needs the value too.',
    nodes: [
      N('gpu-a', 'zone-a', 2000, BIG, { taints: [taint('gpu', 'big', 'NoSchedule')] }),
      N('gpu-b', 'zone-a', 2000, BIG, { taints: [taint('gpu', 'small', 'NoSchedule')] }),
      N('node-1', 'zone-a', 2000, BIG),
    ],
    waves: [[
      P('train', 'train', 1500, 1024, { tol: [tol('gpu', undefined, 'NoSchedule')] }),
      P('infer', 'infer', 1500, 1024, { tol: [tol('gpu', 'small', 'NoSchedule')] }),
      P('tune', 'tune', 500, 1024, { tol: [tol('gpu', 'big', 'NoSchedule')] }),
      P('eval', 'eval', 500, 512, { tol: [tol('gpu', 'small', 'NoSchedule')] }),
      ...reps(2, 'web', 'web', 1000, 512),
    ]],
    events: [null], trap: T.ignoreValue, teaches: ['exists'],
  },
  {
    kind: 'puzzle', id: '3-4', world: 3, title: 'Cordoned, and a soft taint',
    goal: 'One node is cordoned. Another has a PreferNoSchedule taint.',
    aha: 'A cordoned node is unschedulable: no new pods. PreferNoSchedule is only a preference; it never refuses a pod.',
    nodes: [
      N('node-1', 'zone-a', 2000, BIG, { unschedulable: true }),
      N('node-2', 'zone-a', 2000, BIG, { taints: [taint('maintenance', 'soon', 'PreferNoSchedule')] }),
      N('node-3', 'zone-a', 2000, 1024), N('node-4', 'zone-a', 1000, BIG),
    ],
    waves: [[P('db', 'db', 1500, 2048), ...reps(3, 'web', 'web', 1000, 512), P('api', 'api', 500, 512)]],
    events: [null], trap: T.preferNoScheduleBlocks, teaches: ['cordon', 'prefer'],
  },
  {
    kind: 'puzzle', id: '3-5', world: 3, title: 'Drain',
    goal: 'After wave 1, node-2 is drained. Its pods come back and must fit elsewhere.',
    aha: "Drain cordons the node, then evicts its pods. They're rescheduled on the nodes that are left, so leave room.",
    nodes: [N('node-1', 'zone-a', 2000, BIG), N('node-2', 'zone-a', 2000, BIG), N('node-3', 'zone-a', 2000, BIG, { labels: ssd }), N('node-4', 'zone-a', 1500, BIG)],
    waves: [
      [P('db', 'db', 1500, 2048, { sel: ssd }), ...reps(2, 'web', 'web', 1000, 512, { anti: [['web', 'kubernetes.io/hostname']] }), P('api', 'api', 1000, 512), P('cron', 'cron', 500, 256)],
      [P('cache', 'cache', 500, 512, { sel: ssd })],
    ],
    events: [{ kind: 'drain', node: 'node-2' }, null], trap: T.forgetDrain, teaches: ['drain'],
  },
  {
    kind: 'case', id: '3-6', world: 3, title: 'Why Pending? Untolerated taint',
    goal: 'train is Pending. Pick the change that lets it run on the gpu node.',
    aha: 'untolerated taint(s): describe the node to see its taint, then add a toleration with the same key, value and effect.',
    nodes: [
      N('gpu-1', 'zone-a', 4000, 16384, { labels: { accelerator: 'gpu' }, taints: [gpuTaint] }),
      N('node-1', 'zone-a', 2000, 4096), N('node-2', 'zone-a', 2000, 4096),
    ],
    running: [{ pod: P('web-1', 'web', 1500, 1024, { template: 'web' }), node: 'node-1' }, { pod: P('api', 'api', 1500, 1024), node: 'node-2' }],
    pending: P('train', 'train', 2000, 8192, { sel: { accelerator: 'gpu' } }),
    fixes: [
      { label: 'Tolerate gpu=true:NoExecute', diff: '+ tolerations:\n+ - key: gpu\n+   value: "true"\n+   effect: NoExecute', apply: (n, p) => ({ nodes: n, pod: { ...p, tolerations: [tol('gpu', 'true', 'NoExecute')] } }), why: 'The taint is NoSchedule. A toleration with another effect does not match it.' },
      { label: 'Remove the nodeSelector', diff: '- nodeSelector:\n-   accelerator: gpu', apply: (n, p) => ({ nodes: n, pod: { ...p, nodeSelector: undefined } }), why: 'Now any node passes the selector, but the plain nodes have only 500m and 3Gi left: still Pending.' },
      { label: 'Tolerate gpu=true:NoSchedule', diff: '+ tolerations:\n+ - key: gpu\n+   value: "true"\n+   effect: NoSchedule', apply: (n, p) => ({ nodes: n, pod: { ...p, tolerations: [tol('gpu', 'true', 'NoSchedule')] } }), why: 'Key, value and effect match the taint, and the selector keeps it on gpu-1.' },
      { label: 'Raise the CPU limit', diff: '+ limits:\n+   cpu: 4', apply: (n, p) => ({ nodes: n, pod: { ...p, resources: { ...p.resources, limits: { cpu: 4000 } } } }), why: 'Limits are not used for scheduling, and CPU was not the problem.' },
    ],
    right: 2,
  },
];
