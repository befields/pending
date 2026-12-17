// Plain-English briefings, for players who are new to Kubernetes and OpenShift.
// idea: the one thing to know, taught on the level card before playing.
// mission: what winning means, shown on the card and in the HUD while playing.
export interface Brief { idea: string; mission: string }

export const BRIEFS: Record<string, Brief> = {
  '1-1': { idea: 'Every pod asks for some CPU. A node takes it only if it has at least that much free.', mission: 'Put all three pods into racks. A rack can only give what it has free.' },
  '1-2': { idea: 'A pod lists two numbers. Its request is what it reserves; its limit is the most it may use later, once running. When picking a node, the scheduler counts only requests. The grey "limit" on a pod\'s tag is a decoy.', mission: 'Fit every pod. Count what each pod needs (CPU and memory) and ignore its limit.' },
  '1-3': { idea: 'Pods ask for memory as well as CPU. A node with plenty of CPU still says no if it is short on memory. Free memory shows in amber on each rack\'s label and in the gauge on its side.', mission: 'Fit every pod. CPU is easy here; check each node\'s free memory.' },
  '1-4': { idea: 'A machine never gives all of itself to pods: part is kept for the system (the dark, striped slots). What is left is called Allocatable, and it is the only room the scheduler uses.', mission: 'Fit every pod into the lit slots only. The dark slots are not for pods.' },
  '1-5': { idea: 'Sometimes a pod sets a limit and no request. Then Kubernetes copies the limit in as the request, so the pod reserves its whole limit.', mission: 'Fit every pod. The pod with only a limit needs its whole limit free.' },
  '1-6': { idea: 'A Pending pod comes with an event that says why. "Insufficient memory" means no node has enough memory left for what it requests.', mission: 'report is stuck. Read the event, then pick the one change that gets it running.' },

  '2-1': { idea: 'Nodes carry labels, like name tags (disktype=ssd). A pod with a nodeSelector only goes to nodes that have every label it lists.', mission: 'Fit every pod. A pod tagged "needs …" may only go to a rack showing that label.' },
  '2-2': { idea: 'Labels must match exactly, letter for letter: disktype and disk-type are different, and so are ssd and SSD.', mission: 'Fit every pod. Compare labels character by character; look-alikes don\'t count.' },
  '2-3': { idea: 'Node affinity is a richer selector. "In" means the label has one of the listed values. "NotIn" means it doesn\'t, and a node without that label passes NotIn too.', mission: 'Fit every pod. Open a pod\'s Spec to read its node rule.' },
  '2-4': { idea: 'A node rule can have several lines (terms). Any one line is enough (OR). Inside one line, every part must hold (AND).', mission: 'Fit every pod. A node must pass at least one whole line of the pod\'s rule.' },
  '2-5': { idea: '"Preferred" is a wish, not a rule. The scheduler likes those nodes better but uses any node with room.', mission: 'Fit every pod. A pod that would like the gpu node can still run elsewhere.' },
  '2-6': { idea: '"didn\'t match Pod\'s node affinity/selector" means no node has the label the pod asks for.', mission: 'db is stuck. Compare its nodeSelector with the nodes\' labels, then pick the fix.' },

  '3-1': { idea: 'A taint is a keep-out sign on a node (the amber gate). Only pods with a matching toleration may pass it.', mission: 'Fit every pod. A gated rack takes only pods that tolerate its taint.' },
  '3-2': { idea: 'A toleration lets a pod in; it does not pull it there. It must match the taint\'s key and value, and its effect if it names one.', mission: 'Fit every pod. Read each toleration to the end before you use a gated rack.' },
  '3-3': { idea: 'With operator Exists, a toleration matches any value of its key. With Equal, the value must match too.', mission: 'Fit every pod. Match each toleration to the taint it really covers.' },
  '3-4': { idea: 'A cordoned node (the red tape) takes no new pods. A PreferNoSchedule taint is a soft sign: the scheduler avoids that node when it can, but never refuses a pod for it.', mission: 'Fit every pod. The taped rack is closed; the softly tainted one is open.' },
  '3-5': { idea: 'Draining empties a node for maintenance: it is cordoned, then its pods are evicted and must find room on the other nodes.', mission: 'Place wave 1 so that when node-2 drains, its pods still fit somewhere else.' },
  '3-6': { idea: '"untolerated taint" means the node has a keep-out sign the pod doesn\'t tolerate.', mission: 'train is stuck. Pick the change that lets it onto the gpu node.' },

  '4-1': { idea: 'Pod anti-affinity keeps copies of an app apart. On kubernetes.io/hostname it means at most one per node, so one broken machine can\'t take them all.', mission: 'Fit every pod, with never two web pods on one node.' },
  '4-2': { idea: 'The topologyKey says how far apart. hostname means a different node; zone means a different zone.', mission: 'Fit every pod. Each api pod needs a zone of its own.' },
  '4-3': { idea: 'Topology spread keeps an app balanced across zones. maxSkew 1 means no zone may have more than one copy above the emptiest zone.', mission: 'Fit every pod and keep web balanced: no zone more than one ahead of the emptiest.' },
  '4-4': { idea: 'Rules combine. Pod affinity is the opposite of anti-affinity: the pod must sit where another app already runs.', mission: 'Fit every pod: web spreads over zones, cache only where web is, one api per zone.' },
  '4-5': { idea: 'A whole zone can fail. If every copy of an app sat in that zone, the app goes down.', mission: 'Place the pods so that when zone-b goes dark, two web pods and the api still run.' },
  '4-6': { idea: '"didn\'t match pod topology spread constraints" means every node with room would make the spread too uneven.', mission: 'web-4 is stuck. Pick the change that lets it run.' },

  '5-1': { idea: 'A DaemonSet runs one copy of a helper (here a log agent) on every node. Those pods take room like any other.', mission: 'Fit every pod around the log agents already on each node.' },
  '5-2': { idea: 'When a DaemonSet rolls out, its pod appears on every node it is allowed on, including tainted nodes whose taint it tolerates.', mission: 'Place wave 1 so every node the log agent will reach keeps room for it.' },
  '5-3': { idea: 'A DaemonSet can pick nodes with a nodeSelector. Nodes it doesn\'t pick need no room for it.', mission: 'Place wave 1 so the nodes the monitor will pick keep room for it.' },
  '5-4': { idea: 'When a node joins, the DaemonSet puts its pod there by itself, so the new node has a little less room than it seems.', mission: 'Place wave 1, then use the new node for wave 2, minus its agent.' },
  '5-5': { idea: 'A DaemonSet tolerates only a few built-in taints by itself. Your own taints keep its pods out unless it adds a toleration.', mission: 'Place wave 1 knowing which nodes the exporter will reach, and which it won\'t.' },
  '5-6': { idea: 'A DaemonSet pod can only run on its own node. If that node is full, it waits.', mission: 'log-agent-node-3 is stuck. Pick the change that gets it running.' },

  '6-1': { idea: 'Pods can have a priority. If an important pod can\'t fit, the scheduler may evict (preempt) less important pods on one node to make room.', mission: 'payments arrives in a full cluster. Pick the node it preempts on, then the pods to evict.' },
  '6-2': { idea: 'The scheduler picks the node where the evicted pods matter least (lowest priority), and evicts no more than it needs.', mission: 'Pick the node, then the fewest, least important pods to evict for payments.' },
  '6-3': { idea: 'preemptionPolicy: Never keeps a pod\'s place at the front of the line, but it never evicts anyone; it waits for room.', mission: 'Place everything without letting nightly-report push anyone out.' },
  '6-4': { idea: 'Pending isn\'t always a problem. Low-priority work waiting for room is the cluster doing its job.', mission: 'Run every prod pod. Batch pods may wait.' },
  '6-5': { idea: 'Where you put low-priority work now decides who gets evicted later.', mission: 'Place wave 1 so that when payments arrives, the right pod can make room.' },
  '6-6': { idea: 'A pod only preempts pods with a lower priority than its own. Equal priority waits.', mission: 'checkout is stuck although batch pods are running. Pick the fix.' },

  F: { idea: 'Everything you have learned, on one cluster.', mission: 'Place every pod. After wave 1, a-2 drains; then the log agent rolls out.' },
};

/** Who sent the ticket in each world: the team whose apps you are placing. */
export const TEAMS: Record<number, string> = { 1: 'Shop', 2: 'Data', 3: 'ML', 4: 'Web', 5: 'Platform', 6: 'Payments', 7: 'All teams' };
export const teamOf = (world: number) => TEAMS[world] ?? 'Shop';
