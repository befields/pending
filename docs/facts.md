# Facts and sources

Every rule the game enforces and every line it teaches, with the page it was checked against.
Checked 2026-12-16 against kubernetes.io (latest release v1.38.0), the Kubernetes scheduler source
(`kubernetes/kubernetes` master, `pkg/scheduler/`) and the OpenShift Container Platform 5.0 docs
(5.0 "uses Kubernetes 1.36 with CRI-O runtime", per its release notes, *About this release*).

K = `https://kubernetes.io/docs`. O = `https://docs.redhat.com/en/documentation/openshift_container_platform/5.0`.

| Concept | What the game says | Source | Simplifications |
|---|---|---|---|
| Requests, limits | The scheduler adds up **requests** and compares them with **allocatable**; limits are not counted. A container that sets only a limit gets the limit copied as its request. | K/concepts/configuration/manage-resources-containers/ ("Kubernetes copies the limit you specified and uses it as the requested value") | Init containers, sidecars, pod overhead and LimitRange defaults (which can set a request at admission) are left out. |
| Capacity vs allocatable | Allocatable = capacity − reserved − hard eviction threshold. The scheduler never fills past allocatable. | K/tasks/administer-cluster/reserve-compute-resources/ ("The scheduler does not over-subscribe 'Allocatable'.") | Node sizes are made up but shaped like real ones (capacity 500m CPU and 1Gi above allocatable by default). |
| Units | 1 CPU = 1000m; memory in Mi and Gi. | K/concepts/configuration/manage-resources-containers/ | – |
| nodeSelector | The node must carry every listed label, exactly. | K/concepts/scheduling-eviction/assign-pod-node/ ; O: *Use node selectors to control pod placement* | – |
| Node affinity | Required rules filter; preferred rules only score. Terms are ORed, expressions in a term ANDed; with a nodeSelector, both must hold. | K/concepts/scheduling-eviction/assign-pod-node/ ; O: *Understanding node affinity* | The game uses In, NotIn, Exists (not Gt/Lt). |
| Taints, tolerations | NoSchedule, PreferNoSchedule, NoExecute. A toleration matches on key, value (Equal) or key only (Exists), and effect (an empty effect matches all). Tolerations allow a node; they don't attract a pod to it. PreferNoSchedule is soft. | K/concepts/scheduling-eviction/taint-and-toleration/ ("Tolerations allow scheduling but don't guarantee scheduling") ; O: *Understanding taints and tolerations* | NoExecute eviction timing (tolerationSeconds) is not modelled. Example taints are made up. |
| Cordon, drain | Cordon marks a node unschedulable; running pods stay. Drain cordons, then evicts; DaemonSet pods stay, and `--ignore-daemonsets` is needed to drain a node that has them. | K/tasks/administer-cluster/safely-drain-node/ ("you will need to specify `--ignore-daemonsets`") | PodDisruptionBudgets are not modelled. |
| Pod affinity, anti-affinity | labelSelector + topologyKey. Hostname anti-affinity: at most one matching pod per node; zone: one per zone. An existing pod's anti-affinity also keeps new pods out. | K/concepts/scheduling-eviction/assign-pod-node/ ; O: *Understanding pod affinity* | Required rules only; selectors match on `app`. |
| Topology spread | skew = pods in a domain − the minimum over eligible domains; defaults whenUnsatisfiable DoNotSchedule, nodeAffinityPolicy Honor, nodeTaintsPolicy Ignore. | K/concepts/scheduling-eviction/topology-spread-constraints/ ("If this value is null, the behavior is equivalent to the Honor policy") ; O: *Example configurations for pod topology spread constraints* | minDomains and matchLabelKeys are not used. |
| Priority, preemption | A Pending pod with higher priority may evict lower-priority pods on one node. The scheduler prefers the node whose victims have the lowest priority (no PodDisruptionBudgets here) and evicts as few as needed, keeping higher-priority pods first. `preemptionPolicy: Never` pods don't preempt; they wait. | K/concepts/scheduling-eviction/pod-priority-preemption/ ; O: *Understanding pod priority*, *Understanding pod preemption* | Graceful termination, nominatedNodeName and the later tie-breakers (fewest victims, latest start) are not modelled; levels are built so there are no ties. |
| DaemonSets | One pod per eligible node, placed by the default scheduler and pinned to its node by node affinity. Tolerations added automatically: NoExecute for not-ready and unreachable; NoSchedule for disk-pressure, memory-pressure, pid-pressure and unschedulable. Custom taints need tolerations in the pod template. | K/concepts/workloads/controllers/daemonset/ | `network-unavailable` (NoSchedule) is also added, but only for pods with host networking; the game's DaemonSets don't use it. |
| Pending | A pod no node will take stays Pending with a `FailedScheduling` event. | K/tasks/debug/debug-application/debug-pods/ | – |
| Filter then score | The scheduler filters nodes, then scores those left. | K/concepts/scheduling-eviction/kube-scheduler/ ; O: *About scheduler profiles* | The game models filters only, so a level never hinges on a score. Soft rules (preferred affinity, PreferNoSchedule) are taught by questions and puzzles, never by refusals. |
| Labels | `kubernetes.io/hostname` and `topology.kubernetes.io/zone` are well-known labels. | K/reference/labels-annotations-taints/ | – |

## Exact strings

From `kubernetes/kubernetes` master, `pkg/scheduler/`:

- `0/<n> nodes are available: <count> <reason>, ….` Reasons are counted per node and sorted as text (`framework/types.go`).
- `Insufficient cpu`, `Insufficient memory` (`framework/plugins/helper/resource_fit.go`). Every short resource is reported.
- `node(s) had untolerated taint(s)` (`plugins/tainttoleration/taint_toleration.go`, the string `Filter` returns; Kubernetes 1.35 and later, so both current Kubernetes and OpenShift 5.0 print it). Because the line no longer names the taint, the game adds its own clearly labelled line saying which taint it was, and tells the player that `describe node` shows it.
- `node(s) didn't match Pod's node affinity/selector` (`plugins/nodeaffinity`).
- `node(s) didn't match pod affinity rules`, `node(s) didn't match pod anti-affinity rules`, `node(s) didn't satisfy existing pods anti-affinity rules` (`plugins/interpodaffinity/filtering.go`).
- `node(s) didn't match pod topology spread constraints` (`plugins/podtopologyspread`).
- `node(s) were unschedulable` (`plugins/nodeunschedulable`).
- The preemption suffix ` preemption: 0/<n> nodes are available: … No preemption victims found for incoming pod.` or `… Preemption is not helpful for scheduling.` (`framework/preemption/preemption.go`).
- Normal `Scheduled`: `Successfully assigned <namespace>/<pod> to <node>`.
- Victim, Normal `Preempted`: `Preempted by <kind> <uid> on node <node>` (`framework/preemption/executor.go`). The game shows the preemptor's name instead of its UID and says so on screen.

## Commands

- Red Hat edition: `oc describe pod`, `oc describe node`, `oc adm drain <node> --ignore-daemonsets --delete-emptydir-data`, `oc adm uncordon`.
- General edition: the same with `kubectl` (`kubectl drain`, `kubectl uncordon`).

## Made up on purpose

Node names, zone names, app names, label values, taint keys (`dedicated=infra`, `gpu=true`), priority class names and every number are invented for the puzzles.
