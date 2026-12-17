# Design notes

**Pending** teaches how the scheduler decides where a pod runs by making the player do the
scheduler's job, Sudoku-style: every pod must land on a node where every rule holds, and the rules
together leave exactly one way to do it.

## The loop

1. A wave of pods arrives in the queue. The player places each on a node.
2. A node that breaks a rule refuses the pod, with the real `FailedScheduling` message, what the
   game saw ("node-c has 1536Mi left") and why that refuses it. The deciding field in the pod's YAML
   is highlighted. A refusal costs a chance (5 on Easy, 3 on Normal, 1 on Expert); running out
   resets the level and lists every miss.
3. **Schedule** commits the wave. Then an event may happen: a drain, a zone failing, a DaemonSet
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

- Field guide cards the first time a field appears, shown among look-alikes.
- Easy mode adds one plain-English line under each pod, limited to the fields taught so far.
- After each world: three check questions (topics the player missed come first, options shuffled)
  and a review: "You can now…", what tripped you up, and where to read more.
- A "What I learned" log keeps each solved level's idea.

## Look

A dark ops-console theme (and a light one): glass node towers in three.js, aligned over DOM node
cards that carry everything readable, so the game is fully playable without WebGL, by keyboard and
with a screen reader. Motion is reduced with the system setting or `M`.

## Deferred to a later version

Timed mode, a daily puzzle, endless mode, pencil marks, and retries that shuffle the queue order.
