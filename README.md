<div align="center">

<img src="docs/screenshots/title.webp" alt="Title screen: the word Pending with blinking dots over a 3D server hall where little pod robots hop into racks" width="800">

<h1>Pending</h1>

**A logic puzzle about where Kubernetes and OpenShift put your pods. Place every pod on a node so every rule holds, and learn to read why a pod is Pending. 37 levels, each proven to have exactly one answer.**

[![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-blue)](LICENSE)
[![One HTML file](https://img.shields.io/badge/one-HTML%20file-c9190b)](#run-it-build-it-test-it)
[![Works offline](https://img.shields.io/badge/works-offline-2e7d32)](#run-it-build-it-test-it)
[![CI](https://github.com/befields/pending/actions/workflows/ci.yml/badge.svg)](https://github.com/befields/pending/actions/workflows/ci.yml)
[![CodeQL](https://github.com/befields/pending/actions/workflows/codeql.yml/badge.svg)](https://github.com/befields/pending/actions/workflows/codeql.yml)
[![Security](https://github.com/befields/pending/actions/workflows/security.yml/badge.svg)](https://github.com/befields/pending/actions/workflows/security.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/befields/pending/badge)](https://scorecard.dev/viewer/?uri=github.com/befields/pending)

</div>

## What it is

*Pending* is a Sudoku-style logic puzzle built as one offline HTML file. You are the scheduler. Pods (little robots) wait in line in a 3D server hall; you put each one into a rack (a node). A node refuses a pod that breaks a rule and shows the same `FailedScheduling` event a real cluster prints, so you learn the real wording while you play. After a wave is placed, things happen: a node drains, a zone fails, a DaemonSet rolls out, a high-priority pod arrives and someone gets evicted.

Every puzzle is proven by a solver that runs the same rules as the game: exactly one answer, and a trap (a common misreading, like "limits count") that would lead to a different answer, so you can't solve it by luck while holding the misconception. Design notes: [`docs/design.md`](docs/design.md). Every fact and its source: [`docs/facts.md`](docs/facts.md).

## 🎓 What you'll learn

| World | The idea you apply | How the puzzles enforce it |
| --- | --- | --- |
| 1 Fits | The scheduler counts **requests** against **allocatable**, not limits, not capacity. | Nodes have room by their limits or capacity but not by requests and allocatable (and the reverse). A pod with only a limit requests its limit. |
| 2 Labels | `nodeSelector` and node affinity: exact labels, In/NotIn/Exists, terms ORed, expressions ANDed, preferred never filters. | Labels that look the same but aren't; a preferred rule that tempts you onto a full node. |
| 3 Keep out | Taints and tolerations: key, value and effect must match; a toleration allows, it doesn't attract. Cordon and drain. | A tolerating pod that has to go *elsewhere*; a drain that sends pods looking for room. |
| 4 Apart | Pod anti-affinity, topologyKey, topology spread (maxSkew), pod affinity. | A three-zone spread puzzle; a zone fails and the app must keep running. |
| 5 Every node | DaemonSets: one pod per eligible node, only node-condition taints tolerated by default. | Leave room for an agent before it rolls out; a node joins mid-level. |
| 6 First in line | Priority and preemption: which node, which victims, `preemptionPolicy: Never`, and when Pending is fine. | You pick the node the scheduler preempts on and the pods it evicts. |
| Finale | Everything at once. | A drain, then a DaemonSet rollout, on one cluster. |

The last level of each world is a **Why Pending?** case: one stuck pod, its real event, the pod spec and `describe node`. Pick the one change that gets it running. After each world, a three-question check (questions you missed come first) and a "You can now…" review that points to the official docs.

## 🎮 How to play

Open `pending.html` by double-clicking it. It needs no network.

**Pick how much you know** on the title screen: **New to this** (the default), **I know the basics** or **Expert**.

**New to Kubernetes and OpenShift?** Keep **New to this** and press **Start here**. Four short screens explain pods, nodes and the scheduler with the 3D hall, then the first level walks you through one move at a time: a coach bubble points at what to click, lets you make one safe mistake to see what a refusal looks like, and hands over once you've got it. **Terms** (top right, any time) opens a plain-English glossary, and each world's first level card lists the new words it uses.

Click a pod, then click a rack. Every move gets a clear answer:

- **Right:** a green line says the pod is running on that node, the rack flashes green and the pod drops into it.
- **Wrong:** the rack shakes red and a card says what the scheduler saw, why it said no, and the exact event a real cluster prints. Wide screens also open the pod's spec with the deciding field highlighted. It costs some **uptime** (the green bar top right); at 0% the level resets.

Each level is a ticket from a team (Shop, Data, ML, Web, Platform, Payments) asking you to get their apps running. When every pod that can run has a rack, the **Schedule** button pulses; press it. Users then pour in through the gateway behind the racks, and each running pod lights up as it answers them; the **users served** counter climbs. If a node is drained for repairs or a zone loses power, an alarm flashes on those racks first, then a card shows whether the apps stayed up. The win card shows users served, uptime and stars. No mistakes and no hints earns three stars.

| | Keyboard | Mouse / touch |
| --- | --- | --- |
| Place the selected pod | 1–9 (node number) | click or tap the rack or its label |
| Previous / next pod | `[` `]` | click or tap the pod |
| Take a pod back | U (undo) | click it in the rack (with no pod in hand) |
| What a pod needs, what a node has | | Spec, or the `i` on a rack label |
| Schedule | S | Schedule |
| Hint (costs stars) | H | Hint |
| Close, put the pod down | Esc | Got it, × |
| Light / dark, motion | L, M | Options |

### Modes

- **Levels:** 37 levels over six worlds and a finale, in three ways to play:
  - **New to this** (default): the basics screens, the guided first level, a plain-English line and rule tags on every pod, 5 chances per level.
  - **I know the basics:** no intro or coach; the pod's real YAML and the node's `describe` output open first; 3 chances.
  - **Expert:** YAML only, no rule tags on the pods, 1 chance.

  The first two warn you when a pod no longer fits on any node.
- **Booth run:** four levels in a row (limits, tolerations, spread, one Why Pending? case), about five minutes, then a review.

Progress is saved in this browser only.

## 📸 Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/basics.webp" alt="The basics, step 3: two racks have taken the web and api pods, the db pod waits with a Pending tag because no node has 2.5 CPU free, under a card that explains the scheduler"></td>
    <td width="50%"><img src="docs/screenshots/guided.webp" alt="The guided first level: a coach bubble over the node-b rack asks the player to click it to see what happens on a node that is too small"></td>
  </tr>
  <tr>
    <td align="center">The basics, for someone brand new</td>
    <td align="center">The guided first level</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/play.webp" alt="World 4, Spread evenly: racks on three zone islands, pod robots waiting in line with their CPU and memory tags, the pod spec open on the right"></td>
    <td width="50%"><img src="docs/screenshots/refused.webp" alt="A refusal: a card says what the scheduler saw, why it said no and the FailedScheduling event, with the deciding field highlighted in the spec"></td>
  </tr>
  <tr>
    <td align="center">Placing pods</td>
    <td align="center">A refusal, with the real event</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/incident.webp" alt="After Schedule, an incident: a red beacon flashes on the node-2 rack as it is drained, the users-served counter reads in the hundreds and the uptime bar is full"></td>
    <td width="50%"><img src="docs/screenshots/won.webp" alt="The win card for the first level: three stars, users served, 100% uptime and the Shop team happy"></td>
  </tr>
  <tr>
    <td align="center">Keep the cluster alive: an incident</td>
    <td align="center">Users served and uptime</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/case.webp" alt="Why Pending? case: the FailedScheduling event, the pod YAML and four possible fixes"></td>
    <td width="50%"><img src="docs/screenshots/light.webp" alt="The light theme"></td>
  </tr>
  <tr>
    <td align="center">Why Pending?</td>
    <td align="center">Light theme</td>
  </tr>
</table>

## Two editions

Two editions come from the same code. `src/brand.ts` holds the switch; `npm run build:both` builds both.

| File | Edition | What's different |
| --- | --- | --- |
| `pending.html` | Red Hat edition | The official Red Hat logo on the title; OpenShift wording and `oc` commands. |
| `pending-open.html` | General edition (`vite build --mode open`) | No logo; Kubernetes wording and `kubectl` commands. |

The scheduler's messages are the same in both, because OpenShift runs the Kubernetes scheduler.

## Run it, build it, test it

To play, open `pending.html` (or `pending-open.html`) in a browser. To work on it:

```bash
npm ci
npm run dev          # Vite dev server
npm run validate     # solve every level -> docs/solver-report.md
npm run unit         # rule tests and learning bots
npm run build        # validate, unit tests, type-check, single-file build, CSP + URL + size check
npm run build:both   # both editions
npm test             # every browser test group (headless Chrome, software WebGL)
node tests/run-all.cjs learning   # one group
```

Node.js 22 or later. Set `CHROME_PATH` if Chrome is not at `/usr/bin/google-chrome`.

**What the tests check.** The rule tests compare every filter with the scheduler's real reason strings and message format. The learning bots play every level: the answer bot wins all 37 with three stars, while bots that hold a misconception (counting limits, trusting the biggest number, matching colours, trial and error) win only a few, and none wins a booth level. In the browser: every puzzle played to the end with real clicks, refusals showing the real event and the deciding field, the reset, the cases, the world check, the booth run, no network requests or CSP violations in either edition, no logo or OpenShift wording in the general edition, and phone, tablet, laptop and big-screen layouts.

CI runs everything on every pull request: the build (and a check that the committed HTML matches it), every browser test group, CodeQL, a dependency review, a secret scan and a check for tool attribution.

## Licence

Apache License 2.0. See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md) for the fonts, the logo and three.js.
