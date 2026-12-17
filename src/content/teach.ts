// What the game teaches, in words: world cards, the field guide, check questions, takeaways and
// where to go deeper. Every claim here is listed in docs/facts.md with its source.
import { OPEN_EDITION, PLATFORM } from '../brand.ts';

export const TITLE_LEARN = [
  `How ${PLATFORM} picks a node for every pod: requests, labels, taints, affinity and spread.`,
  'To read real YAML and real scheduler events, and say why a pod is Pending.',
  'What happens when nodes drain, zones fail and a more important pod arrives.',
];

export interface World { n: number; name: string; tagline: string; learn: string[]; canNow: string[]; topics: string[] }
export const WORLDS: World[] = [
  { n: 1, name: 'Fits', tagline: 'Requests, limits and room on a node', topics: ['requests', 'limits', 'memory', 'allocatable', 'limitsOnly', 'events'],
    learn: ['Say which number the scheduler counts: requests, not limits.', 'Tell capacity from allocatable on a node.', 'Read "Insufficient cpu" and "Insufficient memory" in an event.'],
    canNow: ['You can now say how much room a pod needs from its requests.', 'You can now read Allocatable on a node and know what still fits.'] },
  { n: 2, name: 'Labels', tagline: 'Pods choose nodes', topics: ['nodeSelector', 'labels', 'nodeAffinity', 'preferred'],
    learn: ['Match a nodeSelector to node labels, character for character.', 'Read node affinity: In, NotIn, Exists; terms ORed, expressions ANDed.', 'Tell a required rule from a preferred one.'],
    canNow: ['You can now read a nodeSelector and a node affinity and list the nodes they allow.', 'You can now tell why a preferred rule never leaves a pod Pending.'] },
  { n: 3, name: 'Keep out', tagline: 'Nodes refuse pods', topics: ['taints', 'tolerations', 'effects', 'exists', 'cordon', 'prefer', 'drain'],
    learn: ['Read a taint and say which pods may land there.', "Explain why a toleration doesn't pull a pod onto a node.", 'Predict where pods go when a node drains.'],
    canNow: ['You can now match a toleration to a taint: key, value and effect.', 'You can now say what cordon and drain do to new and running pods.'] },
  { n: 4, name: 'Apart', tagline: 'Affinity, anti-affinity and spread', topics: ['antiAffinity', 'topologyKey', 'spread', 'podAffinity', 'outage'],
    learn: ['Keep replicas apart with pod anti-affinity.', 'Choose hostname or zone as the topologyKey.', 'Spread pods evenly with maxSkew, and see why it matters when a zone fails.'],
    canNow: ['You can now place replicas so one node or one zone failing leaves the app running.', 'You can now read maxSkew and work out where the next pod may go.'] },
  { n: 5, name: 'Every node', tagline: 'DaemonSets', topics: ['daemonSet', 'dsTaints', 'nodeJoin'],
    learn: ['Say which nodes a DaemonSet covers from its selector and tolerations.', 'Leave room for a DaemonSet before it rolls out.', 'Predict what happens when a node joins.'],
    canNow: ['You can now list the nodes a DaemonSet will run on.', 'You can now explain why a DaemonSet pod can only go to its own node.'] },
  { n: 6, name: 'First in line', tagline: 'Priority and preemption', topics: ['priority', 'preemption', 'never', 'pendingFine'],
    learn: ['Predict which node the scheduler preempts on, and which pods it evicts.', 'Explain preemptionPolicy: Never.', 'Tell a Pending pod that is broken from one that is waiting its turn.'],
    canNow: ['You can now say who gets evicted when a higher-priority pod needs room.', 'You can now tell when Pending is the cluster doing its job.'] },
  { n: 7, name: 'Finale', tagline: 'The whole cluster', topics: [],
    learn: ['Use every rule at once.', 'Plan for a drain and a DaemonSet rollout in one level.'],
    canNow: ['You can now read a pod spec and a node and say where it will run, or why it is Pending.'] },
];

/** Field guide: the first time a field appears, it's shown among look-alikes, each with what it does. */
export const FIELD_GUIDE: Record<string, { title: string; items: [string, string][] }> = {
  requests: { title: 'requests', items: [
    ['resources.requests.cpu: 500m', 'What the scheduler reserves on the node: half a CPU.'],
    ['resources.limits.cpu: 2', 'A cap while running. The scheduler ignores it.'],
    ['Allocatable: cpu 2', 'What the node offers to pods. Requests on it may not add up past this.'],
  ] },
  limits: { title: 'requests vs limits', items: [
    ['requests: { cpu: 1 }', 'Counted when placing the pod.'],
    ['limits: { cpu: 4 }', 'Not counted when placing. Enforced at run time.'],
    ['1 = 1000m', 'CPU in millicores: 250m is a quarter of a CPU.'],
  ] },
  memory: { title: 'memory', items: [
    ['requests.memory: 512Mi', 'Mebibytes. 1Gi = 1024Mi.'],
    ['Insufficient memory', 'The request is bigger than the memory the node has left.'],
  ] },
  allocatable: { title: 'Capacity and Allocatable', items: [
    ['Capacity: cpu 4', 'Everything the machine has.'],
    ['Allocatable: cpu 3500m', 'Capacity minus what is reserved for the system and eviction. Pods get only this.'],
  ] },
  limitsOnly: { title: 'a limit with no request', items: [
    ['limits: { cpu: 1500m }  (no requests)', 'Kubernetes copies the limit into the request: it requests 1500m.'],
    ['requests: { cpu: 250m }  limits: { cpu: 1 }', 'Requests 250m. The limit is not counted.'],
  ] },
  labels: { title: 'labels', items: [
    ['disktype=ssd', 'A key and a value on the node.'],
    ['disk-type=ssd', 'A different key. Labels match exactly.'],
    ['disktype=SSD', 'A different value. Case matters.'],
  ] },
  nodeSelector: { title: 'nodeSelector', items: [
    ['nodeSelector: { disktype: ssd }', 'Only nodes with that exact label.'],
    ['nodeSelector: { disktype: ssd, gpu: "true" }', 'Both labels must be on the node.'],
  ] },
  nodeAffinity: { title: 'node affinity', items: [
    ['operator: In  values: [ssd, nvme]', 'The label has one of these values.'],
    ['operator: NotIn  values: [ssd]', 'The label is not ssd, or the node has no such label.'],
    ['operator: Exists', 'The node has the key, any value.'],
    ['two nodeSelectorTerms', 'ORed: one matching term is enough.'],
    ['two matchExpressions in one term', 'ANDed: all must match.'],
  ] },
  preferred: { title: 'required vs preferred', items: [
    ['requiredDuringSchedulingIgnoredDuringExecution', 'A filter: nodes that fail it are out.'],
    ['preferredDuringSchedulingIgnoredDuringExecution', 'A score bonus (weight 1–100). Never makes a pod Pending.'],
  ] },
  taints: { title: 'taints', items: [
    ['gpu=true:NoSchedule', 'New pods without a matching toleration are not scheduled here.'],
    ['gpu=true:PreferNoSchedule', 'The scheduler tries to avoid the node, but may still use it.'],
    ['gpu=true:NoExecute', 'Like NoSchedule, and evicts running pods that do not tolerate it.'],
  ] },
  tolerations: { title: 'tolerations', items: [
    ['key: gpu  value: "true"  effect: NoSchedule', 'Matches the taint gpu=true:NoSchedule.'],
    ['no nodeSelector', 'A toleration allows the node. It does not pull the pod there.'],
  ] },
  effects: { title: 'effects must match', items: [
    ['effect: NoSchedule', 'Matches only NoSchedule taints.'],
    ['effect: NoExecute', 'Matches only NoExecute taints.'],
    ['(no effect)', 'Matches every effect for that key.'],
  ] },
  exists: { title: 'Equal and Exists', items: [
    ['operator: Equal  value: small', 'Matches gpu=small only.'],
    ['operator: Exists  (no value)', 'Matches gpu with any value.'],
  ] },
  cordon: { title: 'cordon', items: [
    [OPEN_EDITION ? 'kubectl cordon node-1' : 'oc adm cordon node-1', 'Marks the node unschedulable: no new pods. Running pods stay.'],
    ['Unschedulable: true', 'What describe node shows for a cordoned node.'],
  ] },
  prefer: { title: 'PreferNoSchedule', items: [
    ['maintenance=soon:PreferNoSchedule', 'A soft taint: the scheduler avoids the node if it can, never refuses.'],
  ] },
  drain: { title: 'drain', items: [
    [`${OPEN_EDITION ? 'kubectl' : 'oc adm'} drain node-2 --ignore-daemonsets`, 'Cordons the node, then evicts its pods. DaemonSet pods stay.'],
    ['evicted pods', 'Their controllers make new ones, and the scheduler places them on other nodes.'],
  ] },
  antiAffinity: { title: 'pod anti-affinity', items: [
    ['podAntiAffinity … app: web  topologyKey: kubernetes.io/hostname', 'Never two web pods on one node.'],
  ] },
  topologyKey: { title: 'topologyKey', items: [
    ['kubernetes.io/hostname', 'Each node is its own group.'],
    ['topology.kubernetes.io/zone', 'All nodes in a zone are one group.'],
  ] },
  spread: { title: 'topology spread', items: [
    ['maxSkew: 1', 'A zone may have at most one more matching pod than the zone with the fewest.'],
    ['whenUnsatisfiable: DoNotSchedule', 'A filter (the default).'],
    ['whenUnsatisfiable: ScheduleAnyway', 'Only a preference.'],
  ] },
  podAffinity: { title: 'pod affinity', items: [
    ['podAffinity … app: web  topologyKey: kubernetes.io/hostname', 'Only on a node that already runs a web pod.'],
  ] },
  outage: { title: 'zone outage', items: [
    ['a zone goes down', 'Every pod in it stops. What is left elsewhere keeps the app up.'],
  ] },
  daemonSet: { title: 'DaemonSet', items: [
    ['kind: DaemonSet', 'One pod on every eligible node, made by the DaemonSet controller.'],
    ['its pods', 'Request room like any pod, and each is pinned to its node.'],
  ] },
  dsTaints: { title: 'DaemonSets and taints', items: [
    ['tolerations in the pod template', 'Needed for your own taints.'],
    ['added automatically', 'Only tolerations for node conditions, such as unschedulable and not-ready.'],
  ] },
  nodeJoin: { title: 'a node joins', items: [
    ['new node Ready', 'The DaemonSet controller adds its pod there by itself.'],
  ] },
  priority: { title: 'PriorityClass', items: [
    ['priorityClassName: payments-critical', 'Points to a PriorityClass with a number (value).'],
    ['higher value', 'Goes first in the queue, and may preempt lower-priority pods.'],
  ] },
  preemption: { title: 'preemption', items: [
    ['victims', 'Lower-priority pods evicted (gracefully) to make room on one node.'],
    ['which node', 'The one whose victims have the lowest priority.'],
    ['equal priority', 'Never a victim.'],
  ] },
  never: { title: 'preemptionPolicy', items: [
    ['preemptionPolicy: Never', 'High in the queue, but waits for room. Evicts no one.'],
    ['PreemptLowerPriority', 'The default: may preempt.'],
  ] },
  pendingFine: { title: 'Pending', items: [
    ['Pending', 'Accepted by the cluster, not yet on a node.'],
    ['low priority, cluster full', 'Waiting its turn. Not a fault.'],
  ] },
  events: { title: 'reading the event', items: [
    ['0/3 nodes are available:', 'How many nodes passed: none.'],
    ['2 Insufficient memory', 'Two nodes lacked memory for the request.'],
    ['preemption: … No preemption victims found', 'Evicting lower-priority pods would not help either.'],
  ] },
};

export interface Question { topic: string; q: string; code?: string; options: string[]; right: number; why: string }
export const QUESTIONS: Question[] = [
  { topic: 'requests', q: 'A pod sets these resources. How much CPU does the scheduler need free on a node?', code: 'requests:\n  cpu: 500m\nlimits:\n  cpu: "2"', options: ['500m', '2', '2500m', 'None: CPU is not checked'], right: 0, why: 'Only requests are counted when placing a pod.' },
  { topic: 'limits', q: 'A node has 1 CPU left. Which pod can the scheduler place there?', options: ['requests cpu 750m, limits cpu 4', 'requests cpu 1500m, limits cpu 1500m', 'limits cpu 2 and no requests', 'requests cpu 2'], right: 0, why: 'Requests decide. A limit with no request becomes the request (2 CPU here).' },
  { topic: 'limitsOnly', q: 'A container sets limits cpu: 1 and no requests. What does the scheduler count?', options: ['1 CPU', 'Nothing', '500m', 'The node\'s whole capacity'], right: 0, why: 'Kubernetes copies the limit into the missing request.' },
  { topic: 'allocatable', q: 'Node: Capacity cpu 4, Allocatable cpu 3500m. Pods on it request 2 CPU. Which new request still fits?', options: ['1500m', '2 CPU', '2500m', 'Nothing fits'], right: 0, why: 'Room = allocatable minus requests: 3500m − 2000m = 1500m.' },
  { topic: 'memory', q: '"0/3 nodes are available: 3 Insufficient memory." What change can fix it?', options: ['Lower the memory request to fit a node', 'Raise the memory limit', 'Add a toleration', 'Remove the CPU request'], right: 0, why: 'The request is too big for every node. Limits and tolerations do not change that.' },
  { topic: 'events', q: 'Read the event. How many nodes failed for a taint?', code: '0/5 nodes are available: 1 node(s) had untolerated taint(s), 4 Insufficient cpu.', options: ['1', '4', '5', '0'], right: 0, why: 'Each part is "count reason". One node had a taint; four lacked CPU.' },
  { topic: 'nodeSelector', q: 'nodeSelector is { disktype: ssd }. Which node passes?', options: ['labels: disktype=ssd, zone=a', 'labels: disk-type=ssd', 'labels: disktype=SSD', 'labels: ssd=true'], right: 0, why: 'Key and value must match exactly.' },
  { topic: 'labels', q: 'A node has the label tier=fast. Which nodeSelector matches it?', options: ['tier: fast', 'Tier: fast', 'tier: Fast', 'fast: tier'], right: 0, why: 'Keys and values are case-sensitive.' },
  { topic: 'nodeAffinity', q: 'Two nodeSelectorTerms: [gpu In (true)] and [tier In (fast)]. Which node passes?', options: ['labels: tier=fast only', 'labels: zone=a only', 'no labels', 'labels: gpu=false'], right: 0, why: 'Terms are ORed: matching either one is enough.' },
  { topic: 'preferred', q: 'A pod prefers gpu nodes (weight 80). Every gpu node is full. What happens?', options: ['It is scheduled on another node', 'It stays Pending', 'It preempts a gpu pod', 'It is rejected'], right: 0, why: 'Preferred rules only add score; they never filter.' },
  { topic: 'taints', q: 'A node has the taint gpu=true:NoSchedule. Which toleration lets a pod on?', options: ['key: gpu, operator: Exists', 'key: gpu, value: "true", effect: NoExecute', 'key: gpu, value: "false"', 'nodeSelector: gpu: "true"'], right: 0, why: 'Exists matches any value, and no effect means every effect. The others mismatch the effect or value, or are not tolerations.' },
  { topic: 'tolerations', q: 'A pod tolerates gpu=true:NoSchedule and has no nodeSelector. Where can it run?', options: ['Any node with room, gpu node included', 'Only the gpu node', 'Never on the gpu node', 'Only after the taint is removed'], right: 0, why: 'A toleration allows a node; it does not attract the pod to it.' },
  { topic: 'effects', q: 'Taint: backup=yes:NoSchedule. Toleration: key backup, value yes, effect NoExecute. Does it match?', options: ['No: the effect differs', 'Yes: key and value match', 'Yes: NoExecute is stronger', 'Only for 5 minutes'], right: 0, why: 'Key, value and effect must all match (an empty effect matches all).' },
  { topic: 'exists', q: 'Taint: gpu=small:NoSchedule. Which toleration matches?', options: ['key gpu, operator Exists', 'key gpu, operator Equal, value big', 'key small, operator Exists', 'operator Equal with no key'], right: 0, why: 'Exists ignores the value. Equal needs the same value.' },
  { topic: 'cordon', q: 'You cordon node-2. What happens to the pods already on it?', options: ['They keep running', 'They are evicted', 'They restart', 'They become Pending'], right: 0, why: 'Cordon only stops new pods. Drain evicts.' },
  { topic: 'prefer', q: 'A node has a PreferNoSchedule taint and is the only one with room. A pod without a toleration arrives:', options: ['It can be scheduled there', 'It stays Pending', 'It is evicted later', 'It needs a toleration first'], right: 0, why: 'PreferNoSchedule is soft: avoided when possible, never refused.' },
  { topic: 'drain', q: 'drain node-2 --ignore-daemonsets. Which pods leave node-2?', options: ['All except DaemonSet pods', 'Only DaemonSet pods', 'None, it only cordons', 'All of them'], right: 0, why: 'Drain cordons, then evicts. DaemonSet pods are left in place.' },
  { topic: 'antiAffinity', q: 'web has required anti-affinity to web on kubernetes.io/hostname. 3 replicas, 2 nodes with room. Result?', options: ['Two run, one stays Pending', 'All three run', 'Two share a node', 'None run'], right: 0, why: 'At most one web per node, so the third has nowhere to go.' },
  { topic: 'topologyKey', q: 'Anti-affinity with topologyKey: topology.kubernetes.io/zone. Two zones, four nodes. How many replicas can run?', options: ['2', '4', '1', 'Any number'], right: 0, why: 'One per zone: the zone is the group.' },
  { topic: 'spread', q: 'maxSkew 1 over zones. Running: zone-a 2, zone-b 1, zone-c 1. Where may the next pod go?', options: ['zone-b or zone-c', 'zone-a only', 'Any zone', 'Nowhere'], right: 0, why: 'zone-a would be 3 vs a minimum of 1: skew 2.' },
  { topic: 'podAffinity', q: 'cache needs pod affinity to web on hostname. Which node passes?', options: ['A node already running a web pod', 'Any node in the web zone', 'A node with no pods', 'Any node'], right: 0, why: 'hostname means the same node.' },
  { topic: 'outage', q: 'Three web replicas, all in zone-a. zone-a fails. How many keep running?', options: ['0', '1', '3', '2'], right: 0, why: 'That is why you spread replicas across zones.' },
  { topic: 'daemonSet', q: 'A DaemonSet with no selector or tolerations. Five nodes, one tainted NoSchedule. How many pods?', options: ['4', '5', '1', '0'], right: 0, why: 'One per eligible node; the tainted node is not eligible without a toleration.' },
  { topic: 'dsTaints', q: 'Which taint does a DaemonSet pod tolerate without being told to?', options: ['node.kubernetes.io/unschedulable', 'dedicated=infra:NoSchedule', 'gpu=true:NoSchedule', 'every taint'], right: 0, why: 'Only node-condition taints are added for you. Custom taints need tolerations in the pod template.' },
  { topic: 'nodeJoin', q: 'A new node joins the cluster. What happens with an existing DaemonSet?', options: ['Its controller adds a pod on the new node', 'Nothing until you restart it', 'Its pods move to the new node', 'The new node is skipped'], right: 0, why: 'The controller keeps one pod per eligible node.' },
  { topic: 'priority', q: 'Two pods are Pending. Which is tried first?', options: ['The one with the higher priority value', 'The older one, always', 'The smaller one', 'A random one'], right: 0, why: 'The scheduling queue orders pods by priority.' },
  { topic: 'preemption', q: 'A priority-1000 pod needs room. Node-1 can free it by evicting a priority-0 pod; node-2 a priority-500 pod. Where does it go?', options: ['node-1', 'node-2', 'Either, at random', 'Nowhere'], right: 0, why: 'The scheduler prefers the node whose victims have the lowest priority.' },
  { topic: 'never', q: 'A high-priority pod has preemptionPolicy: Never and the cluster is full. What happens?', options: ['It waits Pending until room frees up', 'It evicts a low-priority pod', 'It is rejected', 'It runs over the limit'], right: 0, why: 'Never means it does not preempt; it keeps its place in the queue.' },
  { topic: 'pendingFine', q: 'A priority-0 batch pod was preempted and is now Pending. Is the cluster broken?', options: ['No: it waits for room', 'Yes: delete it', 'Yes: add a toleration', 'No: it will run on the control plane'], right: 0, why: 'Low-priority work waiting is the point of priority.' },
];

export const GO_DEEPER: string[] = OPEN_EDITION
  ? [
    'kubernetes.io: Assigning Pods to Nodes',
    'kubernetes.io: Taints and Tolerations',
    'kubernetes.io: Pod Topology Spread Constraints',
    'kubernetes.io: Pod Priority and Preemption',
    'kubernetes.io: Resource Management for Pods and Containers',
    'kubernetes.io: DaemonSet',
  ]
  : [
    'OpenShift Container Platform 5.0 docs: Use node selectors to control pod placement; Understanding node affinity',
    'OpenShift Container Platform 5.0 docs: Understanding taints and tolerations',
    'OpenShift Container Platform 5.0 docs: Understanding pod affinity; Example configurations for pod topology spread constraints',
    'OpenShift Container Platform 5.0 docs: Understanding pod priority; Understanding pod preemption',
    'kubernetes.io: Resource Management for Pods and Containers',
    'kubernetes.io: DaemonSet',
  ];

// ---------------------------------------------------------------- for someone brand new
/** The intro, before level 1: four short steps, each shown over the live server hall. */
export const BASICS: { title: string; body: string; show: 'pods' | 'nodes' | 'schedule' | 'you' }[] = [
  { show: 'pods', title: 'Apps run in pods',
    body: `${PLATFORM} runs apps for you. Each piece of an app (a website, a database) runs in a container, and containers run inside a pod. Here, every pod is a little bot.` },
  { show: 'nodes', title: 'Pods run on nodes',
    body: 'A node is a machine in the cluster. It has a fixed amount of CPU (processing power) and memory. Each lit slot on a rack is a quarter of a CPU that is still free.' },
  { show: 'schedule', title: 'The scheduler picks the node',
    body: 'When a new pod appears, the scheduler looks for a node with room for it and that the pod is allowed on. If no node fits, the pod waits. Its status is Pending.' },
  { show: 'you', title: 'In this game, you are the scheduler',
    body: 'Put every pod on a node that has room for it and follows the rules. If a node can\'t take a pod, it says no, with the same message a real cluster gives. Each level has exactly one way to fit everything: it\'s a puzzle. Then press Schedule: users arrive, and your pods answer them. Keep the apps up when a machine is taken away for repairs or a whole zone fails, and your uptime stays at 100%.' },
];

/** Plain words for every term the game uses. */
export const GLOSSARY: [string, string][] = [
  ['Cluster', `A group of machines that ${PLATFORM} runs as one.`],
  ['Node', 'One machine in the cluster. Pods run on nodes.'],
  ['Container', 'A packaged program with everything it needs to run.'],
  ['Pod', `The smallest thing ${PLATFORM} runs: one or more containers that live on one node.`],
  ['Scheduler', 'The part of the cluster that picks a node for each new pod.'],
  ['Pending', 'A pod that no node has taken yet. It waits until one can.'],
  ['CPU', 'Processing power. 1 CPU = 1000m ("millicores"); 500m is half a CPU.'],
  ['Memory', 'Working memory (RAM), in Mi and Gi. 1Gi = 1024Mi.'],
  ['Request', 'How much CPU and memory a pod asks to have reserved. This is what the scheduler counts.'],
  ['Limit', 'The most a pod may use once running. The scheduler does not count it.'],
  ['Capacity', 'Everything a node has.'],
  ['Allocatable', 'What a node offers to pods: capacity minus what it keeps for the system.'],
  ['Uptime', 'The share of time users can reach an app. Teams promise a target, such as 99.9%. Here each wrong move costs some.'],
  ['YAML', 'The text format a pod is described in. The game shows each pod\'s YAML in the Spec drawer.'],
  ['Label', 'A name=value tag on a node, like disktype=ssd. Pods can ask for nodes by label.'],
  ['nodeSelector', 'A list of labels a node must have for the pod to go there.'],
  ['Node affinity', 'A more flexible way to ask for nodes by label: In, NotIn, Exists; required or just preferred.'],
  ['Taint', 'A "keep out" mark on a node. Pods stay away unless they tolerate it.'],
  ['Toleration', 'A pod\'s permission to go on a node with a matching taint. It allows; it doesn\'t pull the pod there.'],
  ['Cordon', 'Mark a node so no new pods go there. Pods already on it keep running.'],
  ['Drain', 'Cordon a node and move its pods off, for example before maintenance.'],
  ['Zone', 'A group of nodes that can fail together, like one data center.'],
  ['Anti-affinity', 'A rule that keeps matching pods apart: not on the same node, or not in the same zone.'],
  ['Topology spread', 'A rule that spreads copies of an app evenly over zones or nodes (maxSkew = the most uneven it may get).'],
  ['Pod affinity', 'A rule that puts a pod next to another app\'s pod.'],
  ['Replica', 'One of several identical copies of a pod, like web-1, web-2.'],
  ['DaemonSet', 'Runs one copy of a pod on every node it is allowed on, like a log or monitoring agent.'],
  ['Priority', 'How important a pod is. Higher priority goes first.'],
  ['Preemption', 'When a high-priority pod can\'t fit, the scheduler may evict lower-priority pods to make room.'],
  ['Event', `A message the cluster records about a pod, like FailedScheduling. You read them with ${OPEN_EDITION ? 'kubectl' : 'oc'} describe pod.`],
];

/** The new words for each world, shown on its first level card. */
export const NEW_WORDS: Record<number, string[]> = {
  1: ['Pod', 'Node', 'Scheduler', 'Pending', 'CPU', 'Memory', 'Request', 'Limit', 'Allocatable'],
  2: ['Label', 'nodeSelector', 'Node affinity'],
  3: ['Taint', 'Toleration', 'Cordon', 'Drain'],
  4: ['Replica', 'Zone', 'Anti-affinity', 'Topology spread', 'Pod affinity'],
  5: ['DaemonSet'],
  6: ['Priority', 'Preemption'],
};
