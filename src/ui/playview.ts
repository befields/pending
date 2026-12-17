// The puzzle screen: the 3D server hall fills the screen; a slim HUD sits on top, labels ride on
// the racks and bots, and the pod spec lives in a drawer. Every rule check is the engine's (Play).
import { Play, type Difficulty, type Miss, type ScheduleResult } from '../game/play.ts';
import { type NodeSpec, type PodSpec, legalNodes, requests, used } from '../game/model.ts';
import type { GameEvent, PuzzleLevel } from '../game/level.ts';
import { cpu, mem } from '../game/explain.ts';
import { describeNode, plainLine, podYaml } from '../game/yaml.ts';
import { WORLDS } from '../content/teach.ts';
import { CLI } from '../brand.ts';
import { appCss, type Hall, type HallState } from '../render/hall.ts';
import { sfx } from '../audio/sfx.ts';
import { clear, h, yaml } from './dom.ts';
import { readNode, readPod, ruleTags } from './readout.ts';
import { BRIEFS, teamOf } from '../content/briefs.ts';

const BIG = 65536;
/** What the users saw during a level: requests served and how much of the error budget is left. */
export interface DayStats { served: number; uptime: number }
export interface PlayHost {
  hall: Hall;
  placeStage(on: boolean): void;
  won(play: Play, day: DayStats): void;
  failed(play: Play): void;
  quit(): void;
  glossary(): void;
}

const cpuWords = (m: number) => `${m / 1000} CPU`;
const needLine = (p: PodSpec) => {
  const r = requests(p);
  return `${cpuWords(r.cpu)}${r.memory ? ` · ${mem(r.memory)}` : ''}`;
};
export function eventLine(type: 'Warning' | 'Normal', reason: string, obj: string, msg: string) {
  return h('div', { class: `event${type === 'Normal' ? ' normal' : ''}` }, h('span', { class: 'k' }, `${type}  ${reason}  ${obj}\n`), msg);
}
export function overlay(...kids: (Node | string | null | false)[]): { veil: HTMLElement; close: () => void } {
  const prev = document.activeElement as HTMLElement | null;
  const card = h('div', { class: 'card', role: 'dialog', 'aria-modal': 'true' }, ...kids);
  const veil = h('div', { class: 'veil' }, card);
  document.getElementById('ui')!.append(veil);
  requestAnimationFrame(() => (card.querySelector('.btn.primary') as HTMLElement | null ?? card.querySelector('button') as HTMLElement | null)?.focus());
  return { veil, close: () => { veil.remove(); prev?.focus?.(); } };
}

/** The guided first level: one step at a time, each tied to a thing on screen. */
interface CoachStep { target: string; text: string; next?: boolean; expect?: 'select' | 'refuse' | 'place' | 'allPlaced' | 'schedule'; pod?: string; node?: string }
function coachSteps(l: PuzzleLevel): CoachStep[] {
  const [big, ...small] = l.waves[0];
  const bigCpu = requests(big).cpu;
  const roomy = l.nodes.find((n) => n.allocatable.cpu >= bigCpu)!, tight = l.nodes.find((n) => n.allocatable.cpu < bigCpu)!;
  return [
    { target: `pod:${big.name}`, next: true, text: `This little bot is a pod: a program waiting for a machine to run on. Its tag says what it needs. ${big.name} needs ${cpuWords(bigCpu)}.` },
    { target: `node:${tight.name}`, next: true, text: `These racks are nodes: the machines. Each lit slot is a quarter of a CPU that is still free, so 4 slots make 1 CPU. ${tight.name} has ${cpuWords(tight.allocatable.cpu)} free.` },
    { target: `pod:${big.name}`, expect: 'select', pod: big.name, text: `Click ${big.name} to pick it up.` },
    { target: `node:${tight.name}`, expect: 'refuse', pod: big.name, node: tight.name, text: `Let's see what happens on a node that is too small. Click ${tight.name}.` },
    { target: `node:${roomy.name}`, expect: 'place', pod: big.name, node: roomy.name, text: `${tight.name} said no: it has ${cpuWords(tight.allocatable.cpu)} free and ${big.name} needs ${cpuWords(bigCpu)}. That one was free; later each wrong move costs uptime, the share of time your users can reach your apps. Now put ${big.name} on ${roomy.name}.` },
    { target: `node:${roomy.name}`, expect: 'allPlaced', text: `${big.name} is running on ${roomy.name}, and ${roomy.name} is full. Now place ${small.map((p) => p.name).join(' and ')} yourself, on nodes with room.` },
    { target: 'schedule', expect: 'schedule', text: 'Every pod has a node. Press Schedule to start them. Then watch: users arrive and your pods answer them.' },
  ];
}

export class PlayView {
  play: Play;
  root: HTMLElement;
  selected: string | null = null;
  drawer: { kind: 'pod' | 'node'; name: string; highlight?: string } | null = null;
  drawerOpen = false;
  victims = new Set<string>();
  /** True while users' traffic runs or an incident plays out; clicks wait until it ends. */
  busy = false;
  /** While the day plays, the hall keeps showing the cluster as it was when users arrived. */
  private holdHall = false;
  served = 0;
  private servedEl: HTMLElement | null = null;
  private zoneSnap = new Map<string, string>();
  private dayTimer = 0;
  hintNode: string | null = null;
  private refusalEl: HTMLElement | null = null;
  private modal: { close: () => void } | null = null;
  private msg = '';
  private msgKind: '' | 'ok' | 'warn' = '';
  private topics: Set<string>;
  private host: PlayHost;
  private level: PuzzleLevel;
  private difficulty: Difficulty;
  private coach: CoachStep[] = [];
  private coachAt = 0;
  private okTimer = 0;

  constructor(host: PlayHost, level: PuzzleLevel, difficulty: Difficulty, root: HTMLElement) {
    this.host = host; this.level = level; this.difficulty = difficulty;
    this.root = root;
    this.play = new Play(level, difficulty);
    this.topics = new Set(WORLDS.filter((w) => w.n <= level.world).flatMap((w) => w.topics));
    if (level.guided && difficulty === 'easy') this.coach = coachSteps(level);
    else this.selected = this.play.queue[0]?.name ?? null;
    this.drawerOpen = !level.guided && level.world > 1 && innerWidth > 1100;
    host.hall.onPick = (p) => { if (this.modal || this.busy) return; if (p.kind === 'pod') this.clickPod(p.name); else if (p.kind === 'chip') this.clickChip(p.name); else this.clickNode(p.name); };
    host.hall.onHover = (node) => { const s = this.selected && this.play.pod(this.selected); host.hall.showGhost(s ? node : null, s ? requests(s).cpu : 0); };
    host.placeStage(true);
    host.hall.sway = false;
    host.hall.users = true;
    this.syncHall(false);
    this.render();
  }

  destroy() { clearTimeout(this.dayTimer); this.host.hall.stopTraffic(); this.host.hall.alarm([]); this.refusalEl?.remove(); this.modal?.close(); clearTimeout(this.okTimer); this.host.hall.onPick = null; this.host.hall.onHover = null; this.host.hall.setOverlay(null); this.host.hall.sway = true; this.host.hall.users = false; this.host.placeStage(false); }

  private get coachStep(): CoachStep | null { return this.coach[this.coachAt] ?? null; }
  get coaching() { return !!this.coachStep; }
  private coachNext() { this.coachAt++; this.render(); }

  // ------------------------------------------------------------------ hall
  private hallState(): HallState {
    const p = this.play;
    const bot = (pod: PodSpec) => ({ name: pod.name, app: pod.app, cpu: requests(pod).cpu, mem: requests(pod).memory, daemon: !!pod.daemonSet });
    const placed: HallState['placed'] = {};
    for (const n of p.cluster.nodes) placed[n.name] = p.podsOn(n.name).map(bot);
    const waiting = [...(p.pendingPreempt ? [p.pendingPreempt.pod] : []), ...p.queue, ...p.waiting].map(bot);
    return {
      racks: p.cluster.nodes.map((n) => ({ name: n.name, zone: n.zone, cpu: n.allocatable.cpu, cap: n.capacity.cpu, mem: n.allocatable.memory, tainted: (n.taints ?? []).some((t) => t.effect !== 'PreferNoSchedule'), cordoned: !!n.unschedulable })),
      placed, waiting,
    };
  }
  syncHall(animate = true) { this.host.hall.setState(this.hallState(), animate); this.host.hall.select(this.selected); }

  // ------------------------------------------------------------------ rendering
  render() {
    const p = this.play;
    clear(this.root);
    const placedNow = p.placedThisWave().size;
    const total = placedNow + p.queue.length;
    const hearts = h('div', { class: 'hearts uptime', title: 'Uptime: each wrong move costs some. At zero the level resets.', 'aria-label': `Uptime ${this.uptime()}%, ${p.refusalsLeft} mistakes left` },
      h('small', {}, 'Uptime'), h('i', { class: 'bar' }, ...Array.from({ length: p.refusalsLeft + p.refusalsUsed }, (_, i) => h('span', { class: i < p.refusalsLeft ? 'on' : '' }))), h('b', {}, `${this.uptime()}%`));
    this.servedEl = h('b', {}, this.served.toLocaleString('en-US'));
    const served = h('div', { class: 'served', title: 'Requests from users that your running pods answered' }, this.servedEl, h('span', {}, 'users served'));
    const top = h('header', { class: 'hud-top' },
      h('button', { class: 'icon-btn', onclick: () => this.host.quit(), 'aria-label': 'Back to the levels' }, '‹'),
      h('div', { class: 'lvl-title' }, h('div', {}, h('span', { class: 'lid' }, this.level.id), h('span', { class: 'team' }, `${teamOf(this.level.world)} team`), h('b', {}, this.level.title)), h('span', { class: 'goal' }, BRIEFS[this.level.id]?.mission ?? this.level.goal)),
      this.timeline(),
      total ? h('div', { class: 'progress', 'aria-label': 'Pods placed' }, h('b', {}, `${placedNow}/${total}`), h('span', {}, 'placed')) : null,
      served,
      hearts,
      h('button', { class: 'btn small ghost', onclick: () => this.showIdea(), title: 'The idea of this level and what to do' }, 'Idea'),
      h('button', { class: 'btn small ghost', onclick: () => this.host.glossary() }, 'Terms'),
    );

    // Labels that ride on the 3D scene.
    const ov = h('div', { class: 'hall-overlay' });
    for (const n of p.cluster.nodes) ov.append(this.rackTag(n));
    const zones = [...new Set(p.cluster.nodes.map((n) => n.zone))];
    if (zones.length > 1) for (const z of zones) ov.append(h('div', { class: 'zone-tag', 'data-anchor': `zone:${z}`, 'data-align': 'top' }, z));
    const victimMode = p.phase === 'preemptVictims';
    const mine = p.placedThisWave();
    for (const n of p.cluster.nodes) {
      for (const pod of p.podsOn(n.name)) {
        const isVictimTarget = victimMode && p.pendingPreempt?.node === n.name;
        ov.append(h('button', {
          class: `chip-tag${pod.daemonSet ? ' ds' : ''}${this.victims.has(pod.name) ? ' victim' : ''}${isVictimTarget ? ' pickable' : ''}${mine.has(pod.name) ? ' mine' : ''}`,
          'data-anchor': `chip:${pod.name}`, 'data-chip': pod.name, 'data-align': 'mid',
          title: mine.has(pod.name) ? 'Click to send it back to the queue' : isVictimTarget ? 'Click to choose it as a victim' : 'Click to read its spec',
          onclick: () => this.clickChip(pod.name),
        }, pod.name, pod.priority !== undefined && (victimMode || p.phase === 'preemptNode') ? ` · p${pod.priority}` : ''));
      }
    }
    const arriving = p.pendingPreempt?.pod;
    for (const pod of [...(arriving ? [arriving] : []), ...p.queue, ...p.waiting]) ov.append(this.botTag(pod, pod === arriving, p.waiting.includes(pod)));
    ov.append(h('div', { class: 'gate-tag', 'data-anchor': 'gate:', 'data-align': 'top' }, 'Users'));
    const step = this.coachStep;
    if (step) ov.append(this.coachBubble(step));

    // Bottom bar: what's selected, feedback, actions.
    const sel = this.selected ? p.pod(this.selected) : null;
    const canSched = p.phase === 'placing' && p.queue.every((q) => legalNodes(q, p.cluster).length === 0);
    const allPlaced = p.phase === 'placing' && p.queue.length === 0;
    const status = this.status(allPlaced);
    const bottom = h('footer', { class: 'hud-bottom' },
      h('div', { class: 'selbox' }, sel
        ? [h('span', { class: 'dot', style: `--c:${appCss(sel.app)}` }), h('div', { class: 'seltext' }, h('b', {}, sel.name), h('span', { class: 'dim' }, ` needs ${needLine(sel)}`),
          this.difficulty === 'easy' && !this.level.guided ? h('div', { class: 'plainline' }, plainLine(sel, this.topics)) : null),
        h('button', { class: 'btn small ghost', onclick: () => { const same = this.drawer?.name === sel.name; this.drawer = { kind: 'pod', name: sel.name }; this.drawerOpen = !(this.drawerOpen && same); this.render(); } }, 'Spec')]
        : h('span', { class: 'dim' }, p.phase === 'preemptNode' ? 'Click the node the scheduler preempts on.' : victimMode ? 'Click the pods it evicts, then Evict.' : p.queue.length ? 'Click a waiting pod to pick it up.' : '')),
      h('div', { class: `status ${status.kind}`, role: 'status' }, status.text),
      h('div', { class: 'actions' },
        h('button', { class: 'btn ghost', onclick: () => this.undo(), disabled: !p.canUndo() || !!step || this.busy, 'aria-keyshortcuts': 'U' }, 'Undo'),
        h('button', { class: 'btn ghost', onclick: () => this.hint(), disabled: p.phase !== 'placing' || !!step || this.busy, 'aria-keyshortcuts': 'H' }, 'Hint'),
        victimMode
          ? h('button', { class: 'btn primary big', onclick: () => this.confirmVictims(), disabled: this.busy }, `Evict${this.victims.size ? ` ${this.victims.size}` : ''}`)
          : h('button', { class: `btn primary big${allPlaced ? ' pulse' : ''}`, 'data-coach': 'schedule', onclick: () => this.schedule(), disabled: !canSched || this.busy || (!!step && step.expect !== 'schedule'), title: canSched ? '' : 'Place every pod that can run first', 'aria-keyshortcuts': 'S' }, 'Schedule'),
      ),
    );
    const drawer = this.drawerOpen ? this.drawerEl() : null;
    this.root.append(h('div', { class: `play${drawer ? ' with-drawer' : ''}` }, top, ov, drawer, bottom));
    this.host.hall.setOverlay(ov);
    // Keep the racks clear of the HUD bars and the drawer, then show the current state.
    const vw = window.innerWidth, vh = window.innerHeight;
    const dr = drawer && vw > 760 ? vw - drawer.getBoundingClientRect().left : 0;
    this.host.hall.setInsets(top.getBoundingClientRect().bottom + 8, dr, vh - bottom.getBoundingClientRect().top + 8);
    if (!this.holdHall) this.syncHall();
  }

  private status(allPlaced: boolean): { kind: string; text: string } {
    const p = this.play;
    if (this.msg) return { kind: this.msgKind, text: this.msg };
    if (p.phase !== 'placing') return { kind: '', text: '' };
    if (allPlaced) return { kind: 'ok', text: 'Every pod has a node. Press Schedule.' };
    if (this.difficulty !== 'expert') {
      const stuck = p.queue.find((q) => !p.mayWait(q) && legalNodes(q, p.cluster).length === 0);
      if (stuck && p.placedThisWave().size) return { kind: 'warn', text: `${stuck.name} doesn't fit on any node now. Something placed earlier has to move: click a pod in a rack to send it back.` };
    }
    return { kind: '', text: '' };
  }

  private timeline() {
    if (this.level.waves.length < 2 && !this.level.events.some(Boolean)) return h('span', { class: 'spacer' });
    const t = h('div', { class: 'timeline', 'aria-label': 'What happens in this level' });
    this.level.waves.forEach((_, i) => {
      t.append(h('span', { class: i === this.play.wave ? 'now' : i < this.play.wave ? 'done' : '' }, `wave ${i + 1}`));
      const e = this.level.events[i];
      if (e) t.append(h('span', { class: `ev${i < this.play.wave ? ' done' : ''}` }, evLabel(e)));
    });
    return t;
  }

  private rackTag(n: NodeSpec) {
    const p = this.play, u = used(p.cluster, n.name);
    const target = this.hintNode === n.name || (p.phase === 'preemptVictims' && p.pendingPreempt?.node === n.name);
    const freeCpu = n.allocatable.cpu - u.cpu, freeMem = n.allocatable.memory - u.memory;
    return h('button', {
      class: `rack-tag${target ? ' target' : ''}${n.unschedulable ? ' cordoned' : ''}`, 'data-anchor': `node:${n.name}`, 'data-node': n.name,
      'aria-label': `${n.name}, ${n.zone}: ${cpuWords(freeCpu)} free${n.allocatable.memory < BIG ? `, ${mem(freeMem)} memory free` : ''}`,
      onclick: () => this.clickNode(n.name),
      onmouseenter: () => { const s = this.selected && p.pod(this.selected); this.host.hall.showGhost(s ? n.name : null, s ? requests(s).cpu : 0); },
      onmouseleave: () => this.host.hall.showGhost(null),
    },
    h('span', { class: 'nm' }, n.name, h('span', { class: 'info', role: 'presentation', onclick: (e: Event) => { e.stopPropagation(); this.drawer = { kind: 'node', name: n.name }; this.drawerOpen = true; this.render(); }, title: `Describe ${n.name}` }, 'i')),
    h('span', { class: 'free' }, h('b', {}, cpuWords(freeCpu)), ' free', n.allocatable.memory < BIG ? h('span', { class: 'mem' }, ` · ${mem(freeMem)}`) : null),
    h('span', { class: 'tags' },
      ...Object.entries(n.labels ?? {}).map(([k, v]) => h('span', { class: 'lab' }, `${k}=${v}`)),
      ...(n.taints ?? []).map((t) => h('span', { class: 'lab taint' }, `⛔ ${t.key}${t.value !== undefined ? '=' + t.value : ''}:${t.effect}`)),
      n.unschedulable ? h('span', { class: 'lab cordon' }, '✕ cordoned') : null,
      n.capacity.cpu > n.allocatable.cpu && this.level.world === 1 && this.level.id !== '1-1' ? h('span', { class: 'lab res' }, `${cpu(n.capacity.cpu - n.allocatable.cpu)} reserved`) : null,
    ),
    );
  }

  private botTag(pod: PodSpec, arriving: boolean, waiting: boolean) {
    const sel = this.selected === pod.name;
    return h('button', {
      class: `bot-tag${sel ? ' sel' : ''}${waiting ? ' wait' : ''}${arriving ? ' arriving' : ''}`, 'data-anchor': `pod:${pod.name}`, 'data-align': 'top', 'data-pod': pod.name,
      style: `--c:${appCss(pod.app)}`, 'aria-pressed': sel ? 'true' : 'false',
      onclick: () => this.clickPod(pod.name),
    },
    h('b', {}, pod.name), h('span', {}, needLine(pod)),
    this.difficulty === 'expert' ? null : ruleTags(pod).map((t) => h('span', { class: `rule${t.decoy && this.difficulty === 'easy' ? ' decoy' : ''}`, title: t.title }, t.text)),
    pod.priority !== undefined ? h('span', { class: 'badge' }, `priority ${pod.priority}${pod.preemptionPolicy === 'Never' ? ' · Never' : ''}`) : null,
    waiting || this.play.mayWait(pod) ? h('span', { class: 'badge' }, waiting ? 'Pending (allowed)' : 'may wait') : null,
    );
  }

  /** The level's idea and mission again, any time. */
  showIdea() {
    const b = BRIEFS[this.level.id];
    this.show(h('div', { class: 'kicker' }, `${this.level.id} · ${this.level.title}`),
      h('h2', {}, 'The idea'), h('p', { class: 'idea' }, b?.idea ?? this.level.aha),
      h('div', { class: 'kicker' }, 'Your mission'), h('p', {}, b?.mission ?? this.level.goal),
      h('p', { class: 'dim small' }, 'Pick a pod, then a rack. A green tick means it fits; a red card explains why not. Spec and the i on a rack show the details in plain words.'),
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => this.modal?.close() }, 'Back to the hall')));
  }

  private coachBubble(s: CoachStep) {
    const fixed = s.target === 'schedule';
    return h('div', { class: `coach${fixed ? ' fixed' : s.target.startsWith('pod:') ? ' on-pod' : ' on-node'}`, ...(fixed ? {} : { 'data-anchor': s.target, 'data-align': 'mid' }), role: 'note' },
      h('div', { class: 'coach-step' }, `Step ${this.coachAt + 1} of ${this.coach.length}`),
      h('p', {}, s.text),
      s.next ? h('button', { class: 'btn small primary', onclick: () => this.coachNext() }, 'Next') : null,
    );
  }

  private drawerEl() {
    const p = this.play;
    const d = this.drawer ?? (this.selected ? { kind: 'pod' as const, name: this.selected } : null);
    const close = h('button', { class: 'icon-btn', onclick: () => { this.drawerOpen = false; this.render(); }, 'aria-label': 'Close' }, '×');
    const el = h('aside', { class: 'drawer', 'aria-label': 'Details' });
    if (!d) { el.append(h('div', { class: 'row' }, h('b', {}, 'Details'), h('span', { class: 'spacer' }), close), h('p', { class: 'dim' }, 'Pick a pod to see what it needs, or press i on a rack to see what it has.')); return el; }
    // Plain words first; the real text underneath, folded unless a mistake points into it.
    const raw = (title: string, body: HTMLElement[]) => {
      const det = h('details', { class: 'raw' }, h('summary', {}, title), ...body);
      if (d.highlight || this.difficulty !== 'easy') det.setAttribute('open', '');
      return det;
    };
    if (d.kind === 'pod') {
      const pod = this.findPod(d.name);
      if (!pod) return el;
      el.append(
        h('div', { class: 'row' }, h('div', {}, h('div', { class: 'kicker' }, 'Pod'), h('b', { class: 'dtitle' }, pod.name)), h('span', { class: 'spacer' }), close),
        h('p', { class: 'dim small' }, `A pod is one copy of an app waiting for a machine. Here is what ${pod.name} asks for:`),
        readPod(pod),
        raw('The real thing: its YAML', [
          h('p', { class: 'dim small' }, 'YAML is the text file a person writes to ask the cluster for this pod. The fields above come from these lines.'),
          h('div', { class: 'cmd' }, `pod/${pod.name}`), yaml(podYaml(pod), d.highlight)]),
      );
    } else {
      const n = p.cluster.nodes.find((x) => x.name === d.name);
      if (!n) return el;
      const u = used(p.cluster, n.name);
      const pods = p.podsOn(n.name);
      el.append(
        h('div', { class: 'row' }, h('div', {}, h('div', { class: 'kicker' }, 'Node'), h('b', { class: 'dtitle' }, n.name)), h('span', { class: 'spacer' }), close),
        h('p', { class: 'dim small' }, `A node is one machine (a rack here). Here is what ${n.name} has:`),
        readNode(n, u.cpu, u.memory, pods.map((x) => x.name), this.topics),
        raw(`The real thing: ${CLI} describe node`, [
          h('p', { class: 'dim small' }, `This is what an admin sees when they type the command below. "Allocatable" is the room for pods; "Capacity" is the whole machine.`),
          h('div', { class: 'cmd' }, `$ ${CLI} describe node ${n.name}`), yaml(describeNode(n), d.highlight),
          yaml(['Allocated resources:', `  cpu:     ${cpu(u.cpu)} (${Math.round((u.cpu / n.allocatable.cpu) * 100)}%)`, `  memory:  ${mem(u.memory)}${n.allocatable.memory < BIG ? ` (${Math.round((u.memory / n.allocatable.memory) * 100)}%)` : ''}`,
            'Non-terminated Pods:', ...pods.map((x) => `  ${x.name.padEnd(18)} ${cpu(requests(x).cpu).padStart(6)}  ${mem(requests(x).memory).padStart(6)}`)].join('\n'))]),
      );
    }
    return el;
  }

  private findPod(name: string): PodSpec | undefined {
    const p = this.play;
    return p.pod(name) ?? p.waiting.find((x) => x.name === name) ?? p.cluster.placed.find((x) => x.pod.name === name)?.pod ?? (p.pendingPreempt?.pod.name === name ? p.pendingPreempt.pod : undefined);
  }

  // ------------------------------------------------------------------ actions
  private say(text: string, kind: '' | 'ok' | 'warn' = '', ms = 0) {
    this.msg = text; this.msgKind = kind;
    clearTimeout(this.okTimer);
    if (ms) this.okTimer = window.setTimeout(() => { this.msg = ''; this.msgKind = ''; if (!this.modal) this.render(); }, ms);
  }

  clickPod(name: string) {
    if (this.busy) return;
    const p = this.play;
    if (!p.pod(name)) { this.drawer = { kind: 'pod', name }; this.drawerOpen = true; this.render(); return; }
    this.select(name);
  }

  select(name: string) {
    const s = this.coachStep;
    if (s?.next) return;
    if (s && s.expect === 'select' && name !== s.pod) return;
    this.dismissRefusal();
    this.selected = this.selected === name && !s ? null : name;
    if (this.drawer?.kind === 'pod') this.drawer = null;
    this.hintNode = null;
    sfx.select();
    this.host.hall.select(this.selected);
    if (s?.expect === 'select') this.coachAt++;
    this.render();
    if (this.selected) (this.root.querySelector(`[data-pod="${CSS.escape(this.selected)}"]`) as HTMLElement | null)?.focus();
  }

  clickChip(name: string) {
    if (this.busy) return;
    const p = this.play;
    const on = p.cluster.placed.find((x) => x.pod.name === name);
    if (!on) return;
    if (p.phase === 'preemptVictims' && on.node === p.pendingPreempt?.node) {
      if (this.victims.has(name)) this.victims.delete(name); else this.victims.add(name);
      this.render(); return;
    }
    if (p.phase === 'preemptNode') return this.clickNode(on.node);
    // While placing, a click on a pod in a rack with a pod in hand means "this rack".
    if (p.phase === 'placing' && this.selected && p.pod(this.selected)) return this.clickNode(on.node);
    if (p.placedThisWave().has(name) && !this.coachStep) return this.takeBack(name);
    this.drawer = { kind: 'pod', name }; this.drawerOpen = true; this.render();
  }

  takeBack(name: string) {
    const r = this.play.unplace(name);
    if (r.ok) { this.say(`${name} is back in the queue.`, '', 2500); this.selected = name; this.syncHall(); this.render(); }
    else if (r.blocker) { this.say(`${r.blocker} only fits because of ${name}. Send ${r.blocker} back first.`, 'warn'); this.render(); }
  }

  clickNode(node: string) {
    if (this.busy) return;
    const p = this.play;
    const s = this.coachStep;
    if (s?.next) return;
    this.dismissRefusal();
    if (p.phase === 'preemptNode') return this.preemptNode(node);
    if (p.phase === 'preemptVictims' || p.phase !== 'placing' || !this.selected || !p.pod(this.selected)) {
      if (s) return;
      this.drawer = { kind: 'node', name: node }; this.drawerOpen = true; this.render(); return;
    }
    if (s && (s.expect === 'refuse' || s.expect === 'place') && node !== s.node) return;
    const pod = this.selected;
    const res = p.tryPlace(pod, node);
    this.hintNode = null;
    if (res.ok) {
      sfx.place();
      this.host.hall.flash(node, 'ok');
      this.say(`✓ ${pod} is running on ${node}.`, 'ok', 2200);
      this.selected = p.queue[0]?.name ?? null;
      this.syncHall();
      if (s?.expect === 'place') this.coachAt++;
      if (this.coachStep?.expect === 'allPlaced' && p.queue.length === 0) this.coachAt++;
      this.render();
      return;
    }
    sfx.refuse();
    this.host.hall.flash(node, 'refuse');
    this.host.hall.bounce(pod, node);
    // In the guided level, mistakes are free.
    if (s) { p.refusalsUsed--; p.refusalsLeft++; p.misses.pop(); if ((p.phase as string) === 'rolledBack') p.phase = 'placing'; }
    const free = !!s;
    if (s?.expect === 'refuse') this.coachAt++;
    this.drawer = { kind: 'pod', name: pod, highlight: res.why.field };
    // Show the field that decided, next to the racks, on screens wide enough for it.
    if (!s && innerWidth > 760) this.drawerOpen = true;
    if ((p.phase as string) === 'rolledBack') { this.render(); this.host.failed(p); return; }
    this.render();
    this.showRefusal(h('div', { class: 'card refusal' },
      h('div', { class: 'kicker bad' }, `✕ ${node} can't take ${pod}`),
      h('p', { class: 'saw' }, res.why.saw),
      h('p', { class: 'why' }, res.why.why),
      h('div', { class: 'kicker' }, 'What the cluster says'),
      eventLine('Warning', 'FailedScheduling', `pod/${pod}`, res.message),
      h('div', { class: 'row' },
        h('span', { class: 'dim' }, free ? 'This one was free.' : p.refusalsLeft === 0 ? 'Uptime is at 0%: one more mistake resets the level.' : `Uptime now ${this.uptime()}%.`),
        h('span', { class: 'spacer' }),
        this.drawerOpen ? null : h('button', { class: 'btn small', onclick: () => { this.dismissRefusal(); this.drawerOpen = true; this.render(); } }, 'Show in the spec'),
      ),
    ));
  }

  undo() { this.play.undoMove(); this.say(''); this.syncHall(); this.render(); }
  retry() { this.play.retryWave(); this.say('Wave reset.', '', 2000); this.selected = this.play.queue[0]?.name ?? null; this.syncHall(); this.render(); }

  hint() {
    const h1 = this.play.hint();
    if (!h1) { this.say('No hint here: try Schedule.', '', 3000); this.render(); return; }
    this.play.hintsUsed++;
    if (h1.undo) { this.say(`Hint: ${h1.pod} doesn't belong on ${h1.node}. Click it there to send it back.`, 'warn'); this.hintNode = h1.node; }
    else { this.say(`Hint: ${h1.pod} goes on ${h1.node}.`, 'warn'); this.selected = h1.pod; this.hintNode = h1.node; this.host.hall.select(h1.pod); }
    this.render();
  }

  private showRefusal(card: HTMLElement) {
    this.dismissRefusal();
    // A light backdrop: the mistake can't be missed, and any click (or Esc) puts it away.
    const ok = h('button', { class: 'btn small primary', onclick: () => this.dismissRefusal() }, 'Got it');
    const rows = card.querySelectorAll(':scope > .row');
    if (rows.length) rows[rows.length - 1].append(ok); else card.append(h('div', { class: 'row' }, h('span', { class: 'spacer' }), ok));
    const back: HTMLElement = h('div', { class: 'toast-back', onclick: (e: Event) => { if (e.target === back) this.dismissRefusal(); } }, h('div', { class: 'toast', role: 'alert' }, card));
    document.getElementById('ui')!.append(back);
    this.refusalEl = back;
    ok.focus();
  }
  dismissRefusal() { if (this.refusalEl) { this.refusalEl.remove(); this.refusalEl = null; return true; } return false; }
  hasModal() { return !!this.modal; }
  private show(...kids: (Node | string | null | false)[]) {
    this.modal?.close();
    const m = overlay(...kids);
    this.modal = { close: () => { m.close(); this.modal = null; } };
    return this.modal;
  }

  // ------------------------------------------------------------------ schedule and events
  schedule() {
    const p = this.play;
    this.dismissRefusal();
    if (this.busy) return;
    const before = p.wave;
    this.zoneSnap = new Map(p.cluster.nodes.map((n) => [n.name, n.zone]));
    const res = p.schedule();
    if (this.coachStep?.expect === 'schedule') this.coachAt++;
    if (!res.ok && res.reason === 'stuck') {
      sfx.refuse();
      const m = this.show(
        h('div', { class: 'kicker' }, 'Pending'), h('h2', {}, `${res.pod.name} has nowhere to run`),
        h('p', {}, 'No node has room for it, or every node with room is off limits. A real cluster would leave it Pending with this event:'),
        eventLine('Warning', 'FailedScheduling', `pod/${res.pod.name}`, res.message),
        h('p', {}, (this.level.pendingOk ?? []).length ? `Only ${this.level.pendingOk!.join(', ')} may wait in this level. Rearrange so this pod fits.` : 'Every pod must run in this level. Move pods around so this one fits too.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { m.close(); this.retry(); } }, 'Start the wave over'), h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => m.close() }, 'Back to the board')),
      );
      return;
    }
    if (!res.ok) {
      sfx.schedule();
      this.runDay(() => this.incident(res.event, true, () => this.brokeCard(res)));
      return;
    }
    sfx.schedule();
    if (res.next === 'preemptNode') { this.runDay(() => { this.selected = null; this.say(`${p.pendingPreempt!.pod.name} has no room. Click the node the scheduler will preempt on.`, 'warn'); this.syncHall(); this.render(); this.arrival(res.event!); }); return; }
    this.runDay(() => (res.event ? this.incident(res.event, false, () => this.afterAdvance(res, before)) : this.afterAdvance(res, before)));
  }

  private brokeCard(res: Extract<ScheduleResult, { ok: false; reason: 'event' }>) {
    const p = this.play;
    {
      this.eventEffect(res.event, true);
      const m = this.show(
        h('div', { class: 'kicker bad' }, `Outage · ${evLabel(res.event)}`), h('h2', {}, 'That plan broke'),
        h('p', {}, res.message),
        res.detail ? eventLine('Warning', 'FailedScheduling', res.detail.split(':')[0], res.detail.slice(res.detail.indexOf(':') + 2)) : null,
        h('p', { class: 'why' }, p.misses[p.misses.length - 1]?.why ?? ''),
        h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => { m.close(); if (res.event.kind === 'zoneDown') this.host.hall.dimZone(res.event.zone, false); this.retry(); } }, `Try wave ${p.wave + 1} again`)),
      );
    }
  }

  // ------------------------------------------------------------------ the day: users, then incidents
  /** Up-time as users see it: the share of the error budget (hearts) still left. */
  uptime() { const p = this.play; const t = p.refusalsLeft + p.refusalsUsed; return t ? Math.round((100 * p.refusalsLeft) / t) : 100; }
  private bumpServed(n: number) { this.served += n; if (this.servedEl) this.servedEl.textContent = this.served.toLocaleString('en-US'); }
  /** Users' requests pour in and the running pods answer them; then `then` runs. */
  private runDay(then: () => void) {
    const running = this.play.cluster.placed.filter((x) => !x.pod.daemonSet).length;
    let hits = 0;
    this.busy = true; this.holdHall = true;
    this.say('Users are arriving: your running pods answer them.', 'ok');
    this.render();
    this.host.hall.traffic(1800, () => { hits++; this.bumpServed(10); }, () => {
      if (!hits) this.bumpServed(running * 40);
      this.busy = false; this.holdHall = false;
      then();
    });
  }
  /** Drains and zone failures sound an alarm on the racks they hit before the card explains them. */
  private incident(e: GameEvent, failed: boolean, then: () => void) {
    const nodes = e.kind === 'drain' ? [e.node] : e.kind === 'zoneDown' ? [...this.zoneSnap].filter(([, z]) => z === e.zone).map(([n]) => n) : [];
    if (!nodes.length) { then(); return; }
    this.busy = true; this.holdHall = true;
    this.host.hall.alarm(nodes);
    sfx.refuse();
    this.say(`Incident: ${evLabel(e)}${failed ? '. Users are getting errors.' : '. Do the apps stay up?'}`, 'warn');
    this.render();
    this.dayTimer = window.setTimeout(() => { this.host.hall.alarm([]); this.busy = false; this.holdHall = false; then(); }, this.host.hall.motion ? 1100 : 0);
  }

  private afterAdvance(res: Extract<ScheduleResult, { ok: true }>, before: number) {
    const p = this.play;
    this.selected = p.queue[0]?.name ?? null; this.victims.clear(); this.hintNode = null;
    this.say(p.phase === 'placing' && p.wave !== before ? `Wave ${p.wave + 1}: place the new pods.` : '', '');
    if (res.event) this.eventEffect(res.event, false);
    this.syncHall();
    this.render();
    const after = () => { if (p.phase === 'won') { sfx.win(); this.host.won(p, { served: this.served, uptime: this.uptime() }); } };
    const wait = this.host.hall.motion ? 650 : 0;
    if (res.event) setTimeout(() => this.eventCard(res.event!, res.requeued, after), wait);
    else if (p.phase === 'won') setTimeout(after, wait);
  }

  private eventEffect(e: GameEvent | null, failed: boolean) {
    if (!e) return;
    const b = this.host.hall;
    if (e.kind === 'drain') b.flash(e.node, 'drain');
    if (e.kind === 'zoneDown') b.dimZone(e.zone, true);
    if (e.kind === 'nodeJoin') setTimeout(() => b.flash(e.node.name, 'join'), 100);
    if (failed) sfx.refuse(); else sfx.event();
  }

  private eventCard(e: GameEvent, requeued: PodSpec[], then: () => void) {
    const p = this.play;
    const body: (Node | string | null)[] = [];
    if (e.kind === 'drain') {
      body.push(h('p', {}, `Time for maintenance on ${e.node}. Draining it stops new pods from going there and moves its pods off. DaemonSet pods stay.`));
      body.push(h('pre', { class: 'event normal' }, `$ ${CLI === 'oc' ? 'oc adm drain' : 'kubectl drain'} ${e.node} --ignore-daemonsets --delete-emptydir-data`));
      if (requeued.length) body.push(h('p', {}, `Back in the queue, waiting for a new node: ${requeued.map((x) => x.name).join(', ')}.`));
    } else if (e.kind === 'zoneDown') {
      body.push(h('p', {}, `${e.zone} lost power: its nodes and their pods are gone. ${e.keep.map((k) => `You needed at least ${k.min} ${k.app} still running`).join('; ')}, and you have it. That's why copies are spread over zones.`));
    } else if (e.kind === 'daemonSet') {
      body.push(h('p', {}, `A DaemonSet called ${e.ds.name} rolls out: it puts one pod on every node it is allowed on (a log or monitoring agent, for example). Each one found room.`));
    } else if (e.kind === 'nodeJoin') {
      body.push(h('p', {}, `A new node, ${e.node.name}, joins in ${e.node.zone}. DaemonSets add their pods to it right away.`));
    } else if (e.kind === 'preempt') {
      const placed = p.cluster.placed.find((x) => x.pod.name === e.pod.name);
      if (placed) body.push(eventLine('Normal', 'Scheduled', `pod/${e.pod.name}`, `Successfully assigned default/${e.pod.name} to ${placed.node}`));
      else if (e.pod.preemptionPolicy === 'Never') body.push(h('p', {}, `${e.pod.name} has preemptionPolicy: Never. It evicts no one; it waits, Pending, at the front of the queue.`));
      if (requeued.length) body.push(h('p', {}, `Back in the queue: ${requeued.map((x) => x.name).join(', ')}.`));
    }
    if (p.waiting.length && p.phase === 'won') body.push(h('p', { class: 'dim' }, `Still Pending, and that's fine here: ${p.waiting.map((x) => x.name).join(', ')}. Low-priority work waits for room.`));
    const m = this.show(h('div', { class: 'kicker' }, 'Something happens'), h('h2', {}, evLabel(e)), ...body,
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => { m.close(); then(); } }, 'Continue')));
  }

  private arrival(e: GameEvent) {
    if (e.kind !== 'preempt') return;
    const pod = e.pod;
    const m = this.show(h('div', { class: 'kicker' }, 'An important pod arrives'), h('h2', {}, `${pod.name} needs room`),
      h('p', {}, `${pod.name} has priority ${pod.priority} (${pod.priorityClassName}), higher than pods already running. No node has room, so the scheduler will preempt: evict lower-priority pods on one node to make room.`),
      eventLine('Warning', 'FailedScheduling', `pod/${pod.name}`, this.play.pendingMessage(pod).replace(/ preemption:.*$/, '')),
      h('p', {}, h('b', {}, 'Step 1: '), 'click the node it will preempt on (the one where the pods to evict matter least). ', h('b', {}, 'Step 2: '), 'pick the pods it evicts.'),
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => m.close() }, 'Choose the node')));
  }

  private preemptNode(node: string) {
    const p = this.play;
    const r = p.choosePreemptNode(node);
    if (r.ok) { sfx.select(); this.victims.clear(); this.say(`Right node. Click the pods on ${node} it evicts, then press Evict.`, 'ok'); this.render(); return; }
    sfx.refuse(); this.host.hall.flash(node, 'refuse');
    if (p.phase === 'rolledBack') { this.render(); this.host.failed(p); return; }
    this.render();
    this.showRefusal(h('div', { class: 'card refusal' }, h('div', { class: 'kicker bad' }, `✕ Not ${node}`), h('p', { class: 'saw' }, r.saw), h('p', { class: 'why' }, r.why)));
  }

  private confirmVictims() {
    const p = this.play;
    const pp = p.pendingPreempt!;
    const names = [...this.victims];
    const before = p.wave;
    const r = p.chooseVictims(names);
    if (!r.ok) {
      sfx.refuse();
      if (p.phase === 'rolledBack') { this.render(); this.host.failed(p); return; }
      this.render();
      this.showRefusal(h('div', { class: 'card refusal' }, h('div', { class: 'kicker bad' }, '✕ Not those'), h('p', { class: 'saw' }, r.saw), h('p', { class: 'why' }, r.why)));
      return;
    }
    sfx.evict();
    const res = r.result as Extract<ScheduleResult, { ok: true }>;
    this.selected = null; this.victims.clear();
    this.syncHall();
    this.render();
    const m = this.show(h('div', { class: 'kicker' }, 'Preempted'), h('h2', {}, `${pp.pod.name} runs on ${pp.node}`),
      ...names.map((v) => eventLine('Normal', 'Preempted', `pod/${v}`, `Preempted by pod ${pp.pod.name} on node ${pp.node}`)),
      eventLine('Normal', 'Scheduled', `pod/${pp.pod.name}`, `Successfully assigned default/${pp.pod.name} to ${pp.node}`),
      h('p', { class: 'dim' }, 'The real Preempted event names the preemptor by its ID. Evicted pods go back to the queue.'),
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => { m.close(); this.afterAdvance({ ...res, event: null }, before); } }, 'Continue')));
  }

  // ------------------------------------------------------------------ keyboard
  key(e: KeyboardEvent): boolean {
    const p = this.play;
    if (this.modal) return false;
    if (this.busy) return e.key !== 'Escape';
    if (e.key === 'Escape') { if (this.dismissRefusal()) return true; if (this.drawerOpen) { this.drawerOpen = false; this.render(); return true; } if (this.selected && !this.coachStep) { this.selected = null; this.host.hall.select(null); this.render(); return true; } return false; }
    if (/^[1-9]$/.test(e.key)) { const n = p.cluster.nodes[Number(e.key) - 1]; if (n) { this.clickNode(n.name); return true; } }
    if (e.key === '[' || e.key === ']') {
      if (!p.queue.length) return true;
      const i = p.queue.findIndex((x) => x.name === this.selected);
      const j = (i + (e.key === ']' ? 1 : -1) + p.queue.length) % p.queue.length;
      this.select(p.queue[j].name); return true;
    }
    if (e.key === 'u' || e.key === 'U' || ((e.ctrlKey || e.metaKey) && e.key === 'z')) { if (p.canUndo() && !this.coachStep) this.undo(); return true; }
    if (e.key === 'h' || e.key === 'H') { if (!this.coachStep) this.hint(); return true; }
    if (e.key === 's' || e.key === 'S') { const btn = this.root.querySelector('.hud-bottom .btn.primary') as HTMLButtonElement | null; if (btn && !btn.disabled) btn.click(); return true; }
    if ((e.key === 'Enter' || e.key === ' ') && this.coachStep?.next) { this.coachNext(); return true; }
    return false;
  }
}

export function evLabel(e: GameEvent): string {
  switch (e.kind) {
    case 'drain': return `${e.node} is drained`;
    case 'zoneDown': return `${e.zone} goes down`;
    case 'daemonSet': return `DaemonSet ${e.ds.name} rolls out`;
    case 'nodeJoin': return `${e.node.name} joins`;
    case 'preempt': return `${e.pod.name} arrives`;
  }
}

export function missList(misses: Miss[]) {
  return misses.map((m) => h('div', { class: 'miss' }, h('div', {}, h('b', {}, m.pod ? `${m.pod} → ${m.node}` : m.message)), h('div', { class: 'dim' }, m.saw), h('div', {}, m.why)));
}
