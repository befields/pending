# Design notes

**Pending** teaches how the scheduler decides where a pod runs by making the player do the
scheduler's job, Sudoku-style: every pod must land on a node where every rule holds, and the rules
together leave exactly one way to do it.

## The loop

1. A wave of pods arrives in the queue. The player places each on a node.
2. A node that breaks a rule refuses the pod, with the real `FailedScheduling` message, what the
   game saw ("node-c has 1536Mi left") and why that refuses it. The deciding field in the pod's YAML
   is highlighted. A refusal costs uptime (5 chances in New to this, 3 in I know the basics, 1 in Expert); at 0%
   the level resets and lists every miss. A placement that holds is confirmed just as plainly: a
   green line, a green flash, and the pod dropping into the rack.
3. **Schedule** commits the wave. Users' traffic then flows from a gateway to every running pod
   (the users-served counter is the score the player feels; stars still come from mistakes and
   hints). Drains and zone failures flash an alarm on the racks they hit before the card explains
   them. Then an event may happen: a drain, a zone failing, a DaemonSet
   rolling out, a node joining, a high-priority pod arriving. A layout that only worked "for now"
   fails here, so the player plans ahead.
4. Preemption is a two-step choice: the node the scheduler would preempt on, then the victims.

## Levels

37 levels: six worlds of six (five puzzles and a "Why Pending?" case) and a finale. The case gives
one stuck pod with its real event, the pod spec and `describe node`, and four changes to choose
from; exactly one fixes it.

Each puzzle is checked by `tools/validate.ts`:

- **Exactly one answer.** The solver tries every layout (replicas treated as one kind), runs the
  events, and keys answers by the final layout (and, for a zone outage, the layout before it).
- **A trap that changes it.** Each puzzle is built around one misreading from
  `src/content/traps.ts` (limits count, capacity is room, a toleration attracts, DaemonSets tolerate
  everything, …). The solver re-solves the level as the misreading sees it, and the answer must
  differ, so a player who holds the misconception can't reach the real answer by luck.

`tests/learning-bots.ts` plays every level with bots that hold misconceptions (reading the biggest
number, matching colours, trial and error, greedy legal placement). They must lose most levels and
every booth level, while the answer bot wins all of them with three stars.

## Teaching

The player is assumed to be brand new to Kubernetes and OpenShift.

- **Start here** opens four short screens before any level (pods, nodes, the scheduler, your job),
  each shown live in the 3D hall. **Terms** opens a plain-English glossary from anywhere, and the
  first level card of each world lists that world's new words.
- Level 1-1 is guided: a coach bubble points at one thing at a time, ignores off-script clicks,
  makes the player try a node that is too small (a free mistake, to see what a refusal looks like),
  then hands over for the last pods and Schedule.
- Field guide cards the first time a field appears, shown among look-alikes.
- Three ways in, picked on the title screen. **New to this** is the default and builds up from zero.
  **I know the basics** skips the basics screens, the coach and the new-words list, and opens the
  raw YAML and `describe` output first. **Expert** also hides the rule tags on the pods.
- New to this adds one plain-English line for the pod in hand, limited to the fields taught so far.
- Each level is a ticket from a made-up team (Shop, Data, ML, Web, Platform, Payments), so the
  player keeps someone's apps up rather than filling boxes.
- New to this and I know the basics warn as soon as a pod no longer fits on any node, and say how to take a pod back.
- After each world: three check questions (topics the player missed come first, options shuffled)
  and a review: "You can now…", what tripped you up, and where to read more.
- A "What I learned" log keeps each solved level's idea.

## Look

A 3D server hall in three.js, dark or light. Each node is a rack whose lit slots are its free CPU
(one slot is 250m) and whose dark, striped slots are reserved for the system (capacity minus
allocatable); a gauge on the side shows memory. Taints are an amber gate, a cordon is red tape, and
zones are floor islands. Pods are little robots, sized by their CPU request, that wait in line and
hop into a rack, where they become a block of the slots they use.

Everything readable is a DOM label that rides on the scene: rack labels (name, free CPU and memory,
labels and taints) and pod tags (name and requests) are real buttons, so the game is fully playable
by keyboard and with a screen reader, and without WebGL the labels sit in rows and still carry the
game. One glass HUD at the top (level and team, progress, users served, the uptime bar, Terms) and one at the bottom (the pod in
hand, a status line, Undo, Hint, Schedule) frame the hall; the camera fits the racks into the space
between them and beside the spec drawer. On a tall phone screen more than three racks split into
two staggered rows. Red is kept for the one main action. Motion is reduced with the system setting
or `M`.

## Deferred to a later version

Timed mode, a daily puzzle, endless mode, pencil marks, and retries that shuffle the queue order.
