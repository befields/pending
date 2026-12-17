// The puzzle screen: queue on the left, nodes (3D towers over DOM cards) in the middle, the
// inspector on the right. Click a pod, then a node. Every rule check is the engine's (Play).
import { Play, type Difficulty, type Miss, type ScheduleResult } from '../game/play.ts';
import { type NodeSpec, type PodSpec, legalNodes, requests, used } from '../game/model.ts';
import type { GameEvent, PuzzleLevel } from '../game/level.ts';
import { cpu, mem } from '../game/explain.ts';
import { describeNode, plainLine, podYaml } from '../game/yaml.ts';
import { WORLDS } from '../content/teach.ts';
import { CLI } from '../brand.ts';
import { appColor, type Board } from '../render/board.ts';
import { sfx } from '../audio/sfx.ts';
import { $, clear, h, yaml } from './dom.ts';

const BIG = 65536;
export interface PlayHost {
  board: Board;
  placeStage(sky: HTMLElement | null): void;
  won(play: Play): void;
  failed(play: Play): void;
  quit(): void;
  dark(): boolean;
}

const css = (app: string) => `#${appColor(app, true).getHexString()}`;
const reqLine = (p: PodSpec) => {
  const r = requests(p);
  const lim = p.resources.limits;
  const onlyLim = !p.resources.requests && lim;
  return `${onlyLim ? 'limits' : 'req'} ${cpu(r.cpu)} cpu · ${mem(r.memory)}${lim && !onlyLim ? `  (limits ${lim.cpu !== undefined ? cpu(lim.cpu) : '–'}${lim.memory !== undefined ? ' · ' + mem(lim.memory) : ''})` : ''}`;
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

export class PlayView {
  play: Play;
  root: HTMLElement;
  selected: string | null = null;
  inspect: { kind: 'pod' | 'node'; name: string; highlight?: string } | null = null;
  victims = new Set<string>();
  hintNode: string | null = null;
  private toastEl: HTMLElement | null = null;
  private modal: { close: () => void } | null = null;
  private msg = '';
  private topics: Set<string>;
  private ro: ResizeObserver;

  private host: PlayHost;
  private level: PuzzleLevel;
  private difficulty: Difficulty;

  constructor(host: PlayHost, level: PuzzleLevel, difficulty: Difficulty, root: HTMLElement) {
    this.host = host; this.level = level; this.difficulty = difficulty;
    this.root = root;
    this.play = new Play(level, difficulty);
    this.topics = new Set(WORLDS.filter((w) => w.n <= level.world).flatMap((w) => w.topics));
    this.msg = level.guided ? 'The first pod is selected. Click a node with room for it.' : '';
    this.selected = this.play.queue[0]?.name ?? null;
    this.ro = new ResizeObserver(() => this.syncBoard(false));
    this.render();
  }

  destroy() { this.ro.disconnect(); this.toastEl?.remove(); this.modal?.close(); this.host.placeStage(null); }

  // ------------------------------------------------------------------ rendering
  render() {
    const p = this.play;
    clear(this.root);
    const top = h('header', { class: 'top' },
      h('span', { class: 'lid' }, this.level.id), h('b', {}, this.level.title),
      h('span', { class: 'goal' }, this.level.goal),
      this.timeline(),
      this.chances(),
      h('button', { class: 'btn small', onclick: () => this.host.quit(), 'aria-label': 'Back to the map' }, 'Map'),
    );
    const queue = h('aside', { class: 'queue', 'aria-label': 'Queue' }, h('h3', {}, p.phase.startsWith('preempt') ? 'Arriving' : `Queue · wave ${p.wave + 1}/${this.level.waves.length}`));
    if (p.phase.startsWith('preempt') && p.pendingPreempt) queue.append(this.podCard(p.pendingPreempt.pod, true));
    for (const pod of p.queue) queue.append(this.podCard(pod));
    if (p.queue.length === 0 && !p.phase.startsWith('preempt')) queue.append(h('p', { class: 'dim' }, 'Queue empty. Press Schedule.'));
    if (p.waiting.length) { queue.append(h('h3', {}, 'Waiting (Pending)')); for (const w of p.waiting) queue.append(this.podCard(w, false, true)); }

    const sky = h('div', { class: 'sky', 'aria-hidden': 'true' });
    const nodes = h('div', { class: 'nodes', role: 'list', 'aria-label': 'Nodes' });
    p.cluster.nodes.forEach((n, i) => nodes.append(this.nodeCard(n, i)));
    nodes.addEventListener('scroll', () => this.syncBoard(false), { passive: true });
    const board = h('section', { class: 'board' }, sky, nodes);

    const inspector = h('aside', { class: 'inspector', 'aria-label': 'Inspector', 'aria-live': 'polite' });
    this.fillInspector(inspector);

    const canSched = p.phase === 'placing' && p.queue.every((q) => legalNodes(q, p.cluster).length === 0);
    const actions = h('footer', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => this.hint(), disabled: p.phase !== 'placing' }, 'Hint'),
      h('button', { class: 'btn', onclick: () => this.undo(), disabled: !p.canUndo() }, 'Undo'),
      h('button', { class: 'btn', onclick: () => this.retry(), disabled: p.phase !== 'placing' }, 'Retry wave'),
      h('div', { class: 'msg', role: 'status' }, this.msg),
      p.phase === 'preemptVictims'
        ? h('button', { class: 'btn primary big', onclick: () => this.confirmVictims() }, `Evict ${this.victims.size || ''}`.trim())
        : h('button', { class: 'btn primary big', onclick: () => this.schedule(), disabled: !canSched, title: canSched ? '' : 'Place every pod that can run first' }, 'Schedule'),
    );
    this.root.append(h('div', { class: 'play' }, top, h('div', { class: 'main' }, queue, board, inspector), actions));
    this.ro.disconnect(); this.ro.observe(sky); this.ro.observe(nodes);
    requestAnimationFrame(() => this.syncBoard(true));
  }

  private timeline() {
    const t = h('div', { class: 'timeline', 'aria-label': 'Timeline' });
    this.level.waves.forEach((_, i) => {
      t.append(h('span', { class: i === this.play.wave ? 'now' : i < this.play.wave ? 'done' : '' }, `wave ${i + 1}`));
      const e = this.level.events[i];
      if (e) t.append(h('span', { class: `ev${i < this.play.wave ? ' done' : ''}` }, evLabel(e)));
    });
    return this.level.waves.length > 1 || this.level.events.some(Boolean) ? t : h('span');
  }
  private chances() {
    const total = this.play.refusalsLeft + this.play.refusalsUsed;
    const c = h('div', { class: 'chances', title: 'Refusals you can still take before the level resets' }, 'chances');
    for (let i = 0; i < total; i++) c.append(h('i', { class: i < this.play.refusalsLeft ? '' : 'used' }));
    return c;
  }

  private podCard(pod: PodSpec, arriving = false, waiting = false) {
    const sel = this.selected === pod.name;
    const b = h('button', {
      class: `pod${sel ? ' sel' : ''}${waiting ? ' wait' : ''}`, style: `--c:${css(pod.app)}`, draggable: !arriving && !waiting ? 'true' : undefined,
      'aria-pressed': sel ? 'true' : 'false', 'data-pod': pod.name,
      onclick: () => { if (arriving || waiting) { this.inspect = { kind: 'pod', name: pod.name }; this.render(); return; } this.select(pod.name); },
      ondragstart: (e: Event) => { (e as DragEvent).dataTransfer?.setData('text/plain', pod.name); this.selected = pod.name; },
    },
    h('b', {}, pod.name), h('span', { class: 'req' }, reqLine(pod)),
    pod.priority !== undefined ? h('span', { class: 'badge' }, `priority ${pod.priority}${pod.preemptionPolicy === 'Never' ? ' · Never' : ''}`) : null,
    this.play.mayWait(pod) || waiting ? h('span', { class: 'badge' }, 'may wait') : null,
    );
    return b;
  }

  private nodeCard(n: NodeSpec, i: number) {
    const p = this.play, u = used(p.cluster, n.name);
    const pods = p.podsOn(n.name);
    const mine = p.placedThisWave();
    const target = this.hintNode === n.name || (p.phase === 'preemptVictims' && p.pendingPreempt?.node === n.name);
    const card = h('div', {
      class: `node${n.unschedulable ? ' cordoned' : ''}${target ? ' target' : ''}`, role: 'listitem button', tabindex: '0', 'data-node': n.name,
      'aria-label': `${n.name}, ${n.zone}, ${cpu(n.allocatable.cpu - u.cpu)} CPU free${n.allocatable.memory < BIG ? `, ${mem(n.allocatable.memory - u.memory)} memory free` : ''}`,
      onclick: (e: Event) => { if ((e.target as HTMLElement).closest('button.chip')) return; this.clickNode(n.name); },
      onkeydown: (e: Event) => { const k = (e as KeyboardEvent).key; if (k === 'Enter' || k === ' ') { e.preventDefault(); this.clickNode(n.name); } },
      onmouseenter: () => { const s = this.selected && p.pod(this.selected); this.host.board.showGhost(s ? n.name : null, s ? requests(s).cpu : 0); },
      onmouseleave: () => this.host.board.showGhost(null),
      ondragover: (e: Event) => { e.preventDefault(); card.classList.add('drop'); },
      ondragleave: () => card.classList.remove('drop'),
      ondrop: (e: Event) => { e.preventDefault(); card.classList.remove('drop'); const name = (e as DragEvent).dataTransfer?.getData('text/plain'); if (name) { this.selected = name; this.clickNode(n.name); } },
    },
    h('div', { class: 'nm' }, h('b', {}, n.name), h('span', { class: 'zone' }, n.zone), i < 9 ? h('kbd', { 'aria-hidden': 'true' }, String(i + 1)) : null),
    h('div', { class: 'chips' },
      ...Object.entries(n.labels ?? {}).map(([k, v]) => h('span', { class: 'lab' }, `${k}=${v}`)),
      ...(n.taints ?? []).map((t) => h('span', { class: 'lab taint' }, `${t.key}${t.value !== undefined ? '=' + t.value : ''}:${t.effect}`)),
      n.unschedulable ? h('span', { class: 'lab cordon' }, 'SchedulingDisabled') : null,
    ),
    this.bar('cpu', u.cpu, n.allocatable.cpu, n.capacity.cpu),
    n.allocatable.memory < BIG ? this.bar('mem', u.memory, n.allocatable.memory, n.capacity.memory) : null,
    h('div', { class: 'placed' }, ...pods.map((pod) => {
      const victim = this.victims.has(pod.name);
      return h('button', {
        class: `chip${pod.daemonSet ? ' ds' : ''}${mine.has(pod.name) ? '' : ' old'}${victim ? ' victim' : ''}`, style: `--c:${css(pod.app)}`,
        title: mine.has(pod.name) ? 'Click to inspect · double-click to take back' : 'Click to inspect',
        onclick: () => this.clickChip(pod, n.name), ondblclick: () => this.takeBack(pod.name), 'data-chip': pod.name,
      }, pod.name);
    })),
    );
    return card;
  }

  private bar(kind: 'cpu' | 'mem', u: number, alloc: number, capacity: number) {
    const f = kind === 'cpu' ? cpu : mem;
    return h('div', {},
      h('div', { class: `bar${kind === 'mem' ? ' mem' : ''}` }, h('i', { style: `width:${Math.min(100, (u / alloc) * 100)}%` })),
      h('div', { class: 'nums' }, h('span', { title: 'requested / allocatable' }, `${kind} ${f(u)}/${f(alloc)}`), h('span', { class: 'cap', title: 'Capacity' }, `cap ${f(capacity)}`)),
    );
  }

  private fillInspector(el: HTMLElement) {
    const p = this.play;
    const ins = this.inspect ?? (this.selected ? { kind: 'pod' as const, name: this.selected } : p.pendingPreempt ? { kind: 'pod' as const, name: p.pendingPreempt.pod.name } : null);
    if (!ins) {
      el.append(h('h3', {}, 'Inspector'), h('p', { class: 'dim' }, 'Select a pod to read its spec, or a node to describe it.'));
      return;
    }
    const tabs = h('div', { class: 'tabs' });
    el.append(tabs);
    if (ins.kind === 'pod') {
      const pod = this.findPod(ins.name);
      if (!pod) return;
      el.append(h('h3', {}, `pod/${pod.name}`));
      if (this.difficulty === 'easy') { const line = plainLine(pod, this.topics); if (line) el.append(h('p', { class: 'plain' }, line)); }
      el.append(yaml(podYaml(pod), ins.highlight));
    } else {
      const n = p.cluster.nodes.find((x) => x.name === ins.name);
      if (!n) return;
      const u = used(p.cluster, n.name);
      el.append(h('div', { class: 'cmd' }, `$ ${CLI} describe node ${n.name}`), yaml(describeNode(n), ins.highlight));
      el.append(yaml(['Allocated resources:', `  cpu:     ${cpu(u.cpu)} (${Math.round((u.cpu / n.allocatable.cpu) * 100)}%)`, `  memory:  ${mem(u.memory)}${n.allocatable.memory < BIG ? ` (${Math.round((u.memory / n.allocatable.memory) * 100)}%)` : ''}`,
        'Non-terminated Pods:', ...p.podsOn(n.name).map((x) => `  ${x.name.padEnd(18)} ${cpu(requests(x).cpu).padStart(6)}  ${mem(requests(x).memory).padStart(6)}`)].join('\n')));
    }
  }

  private findPod(name: string): PodSpec | undefined {
    const p = this.play;
    return p.pod(name) ?? p.waiting.find((x) => x.name === name) ?? p.cluster.placed.find((x) => x.pod.name === name)?.pod ?? (p.pendingPreempt?.pod.name === name ? p.pendingPreempt.pod : undefined);
  }

  /** Aligns the 3D towers to the node cards and updates the pods in them. */
  syncBoard(animate: boolean) {
    const sky = $('.sky', this.root), nodesEl = $('.nodes', this.root);
    if (!sky || !nodesEl) return;
    this.host.placeStage(sky);
    const sr = sky.getBoundingClientRect();
    const specs = this.play.cluster.nodes.map((n) => {
      const card = nodesEl.querySelector(`[data-node="${CSS.escape(n.name)}"]`) as HTMLElement;
      const r = card.getBoundingClientRect();
      return { name: n.name, zone: n.zone, x: r.left + r.width / 2 - sr.left, width: r.width, cpu: n.allocatable.cpu, mem: n.allocatable.memory, tainted: (n.taints ?? []).some((t) => t.effect !== 'PreferNoSchedule'), cordoned: !!n.unschedulable };
    });
    const b = this.host.board;
    b.layout(specs);
    for (const n of this.play.cluster.nodes) {
      b.setBlocks(n.name, this.play.podsOn(n.name).map((pod) => ({ name: pod.name, cpu: requests(pod).cpu, mem: requests(pod).memory, app: pod.app, daemon: !!pod.daemonSet })), animate);
    }
  }

  // ------------------------------------------------------------------ actions
  select(name: string) {
    this.dismissToast();
    this.selected = this.selected === name ? null : name;
    this.inspect = null; this.hintNode = null;
    sfx.select();
    this.render();
    if (this.selected) (this.root.querySelector(`[data-pod="${CSS.escape(this.selected)}"]`) as HTMLElement | null)?.focus();
  }

  clickChip(pod: PodSpec, node: string) {
    const p = this.play;
    if (p.phase === 'preemptVictims' && node === p.pendingPreempt?.node) {
      if (this.victims.has(pod.name)) this.victims.delete(pod.name); else this.victims.add(pod.name);
      this.render(); return;
    }
    this.inspect = { kind: 'pod', name: pod.name };
    this.render();
  }

  takeBack(name: string) {
    const r = this.play.unplace(name);
    if (r.ok) { this.msg = `${name} is back in the queue.`; this.selected = name; this.render(); }
    else if (r.blocker) { this.msg = `${r.blocker} only fits because of ${name}. Take ${r.blocker} back first.`; this.render(); }
  }

  clickNode(node: string) {
    const p = this.play;
    this.dismissToast();
    if (p.phase === 'preemptNode') return this.preemptNode(node);
    if (p.phase === 'preemptVictims') { this.inspect = { kind: 'node', name: node }; this.render(); return; }
    if (p.phase !== 'placing') return;
    if (!this.selected || !p.pod(this.selected)) { this.inspect = { kind: 'node', name: node }; this.render(); return; }
    const pod = this.selected;
    const res = p.tryPlace(pod, node);
    this.hintNode = null;
    if (res.ok) {
      sfx.place();
      this.msg = '';
      // Keep going with the next pod of the queue.
      this.selected = p.queue[0]?.name ?? null;
      if (this.level.guided && p.queue.length === 0) this.msg = 'Every pod is placed. Press Schedule to commit the wave.';
      this.render();
      return;
    }
    sfx.refuse();
    this.host.board.flash(node, 'refuse');
    this.inspect = { kind: 'pod', name: pod, highlight: res.why.field };
    if ((p.phase as string) === 'rolledBack') { this.render(); this.host.failed(p); return; }
    this.render();
    this.toast(h('div', { class: 'card' },
      h('div', { class: 'kicker' }, `${node} refused ${pod}`),
      eventLine('Warning', 'FailedScheduling', `pod/${pod}`, res.message),
      h('p', { class: 'why' }, h('b', {}, 'Saw: '), res.why.saw),
      h('p', { class: 'why' }, h('b', {}, 'Why: '), res.why.why),
      h('p', { class: 'dim' }, p.refusalsLeft === 0 ? 'No chances left: one more refusal resets the level.' : `${p.refusalsLeft} chance${p.refusalsLeft === 1 ? '' : 's'} left.`),
    ));
  }

  undo() { this.play.undoMove(); this.msg = ''; this.render(); }
  retry() { this.play.retryWave(); this.msg = 'Wave reset.'; this.selected = null; this.render(); }

  hint() {
    const h1 = this.play.hint();
    if (!h1) { this.msg = 'No hint here: try Schedule.'; this.render(); return; }
    this.play.hintsUsed++;
    if (h1.undo) { this.msg = `Hint: ${h1.pod} doesn't belong on ${h1.node}. Double-click it there to take it back.`; this.hintNode = h1.node; this.inspect = { kind: 'pod', name: h1.pod }; }
    else { this.msg = `Hint: ${h1.pod} goes on ${h1.node}.`; this.selected = h1.pod; this.hintNode = h1.node; this.inspect = null; }
    this.render();
  }

  toast(card: HTMLElement) {
    this.toastEl?.remove();
    const t = h('div', { class: 'toast', role: 'alert' }, card);
    const close = () => { t.remove(); if (this.toastEl === t) this.toastEl = null; };
    card.append(h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn small', onclick: close }, 'OK')));
    document.getElementById('ui')!.append(t);
    this.toastEl = t;
  }
  dismissToast() { if (this.toastEl) { this.toastEl.remove(); this.toastEl = null; return true; } return false; }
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
    this.dismissToast();
    const before = p.wave;
    const res = p.schedule();
    if (!res.ok && res.reason === 'stuck') {
      sfx.refuse();
      const m = this.show(
        h('div', { class: 'kicker' }, 'Pending'), h('h2', {}, `${res.pod.name} has nowhere to run`),
        eventLine('Warning', 'FailedScheduling', `pod/${res.pod.name}`, res.message),
        h('p', {}, (this.level.pendingOk ?? []).length ? `Only ${this.level.pendingOk!.join(', ')} may wait in this level. Rearrange so this pod fits.` : 'Every pod must run in this level. Rearrange the wave so this one fits too.'),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { m.close(); this.retry(); } }, 'Retry wave'), h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => m.close() }, 'Back to the board')),
      );
      return;
    }
    if (!res.ok) {
      sfx.event();
      this.eventEffect(res.event, true);
      const m = this.show(
        h('div', { class: 'kicker' }, evLabel(res.event)), h('h2', {}, 'It went wrong'),
        h('p', {}, res.message),
        res.detail ? eventLine('Warning', 'FailedScheduling', res.detail.split(':')[0], res.detail.slice(res.detail.indexOf(':') + 2)) : null,
        h('p', { class: 'why' }, h('b', {}, 'Why: '), p.misses[p.misses.length - 1]?.why ?? ''),
        h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => { m.close(); this.retry(); } }, `Retry wave ${p.wave + 1}`)),
      );
      return;
    }
    sfx.schedule();
    if (res.next === 'preemptNode') { this.selected = null; this.msg = `${p.pendingPreempt!.pod.name} has no room. Click the node the scheduler will preempt on.`; this.render(); this.arrival(res.event!); return; }
    this.afterAdvance(res, before);
  }

  private afterAdvance(res: Extract<ScheduleResult, { ok: true }>, before: number) {
    const p = this.play;
    this.selected = p.queue[0]?.name ?? null; this.victims.clear(); this.hintNode = null;
    this.msg = p.phase === 'placing' ? `Wave ${p.wave + 1}: place the new pods.` : '';
    if (res.event) this.eventEffect(res.event, false);
    this.render();
    const after = () => { if (p.phase === 'won') { sfx.win(); this.host.won(p); } };
    if (res.event) this.eventCard(res.event, res.requeued, after);
    else if (p.phase === 'won') after();
    else if (p.wave !== before) this.msg = `Wave ${p.wave + 1} arrived.`;
  }

  private eventEffect(e: GameEvent | null, failed: boolean) {
    if (!e) return;
    const b = this.host.board;
    if (e.kind === 'drain') b.flash(e.node, 'drain');
    if (e.kind === 'zoneDown') b.dimZone(e.zone, true);
    if (e.kind === 'nodeJoin') setTimeout(() => b.flash(e.node.name, 'join'), 50);
    if (failed) sfx.refuse(); else sfx.event();
  }

  private eventCard(e: GameEvent, requeued: PodSpec[], then: () => void) {
    const p = this.play;
    const body: (Node | string | null)[] = [];
    if (e.kind === 'drain') {
      body.push(h('pre', { class: 'event normal' }, `$ ${CLI === 'oc' ? 'oc adm drain' : 'kubectl drain'} ${e.node} --ignore-daemonsets --delete-emptydir-data`));
      body.push(h('p', {}, `${e.node} is cordoned and its pods are evicted. DaemonSet pods stay. ${requeued.length ? `Back in the queue: ${requeued.map((x) => x.name).join(', ')}.` : ''}`));
    } else if (e.kind === 'zoneDown') {
      body.push(h('p', {}, `${e.zone} goes dark: its nodes and their pods are gone. ${e.keep.map((k) => `${k.app} needed at least ${k.min} running`).join('; ')}: it held.`));
    } else if (e.kind === 'daemonSet') {
      body.push(h('p', {}, `DaemonSet ${e.ds.name} rolls out: one pod on every node its selector and tolerations allow. Each found room.`));
    } else if (e.kind === 'nodeJoin') {
      body.push(h('p', {}, `${e.node.name} joins in ${e.node.zone}. DaemonSet controllers add their pods to it right away.`));
    } else if (e.kind === 'preempt') {
      const placed = p.cluster.placed.find((x) => x.pod.name === e.pod.name);
      if (placed) body.push(eventLine('Normal', 'Scheduled', `pod/${e.pod.name}`, `Successfully assigned default/${e.pod.name} to ${placed.node}`));
      else if (e.pod.preemptionPolicy === 'Never') body.push(h('p', {}, `${e.pod.name} has preemptionPolicy: Never. It evicts no one and waits Pending at the front of the queue.`));
      body.push(h('p', {}, requeued.length ? `Back in the queue: ${requeued.map((x) => x.name).join(', ')}.` : ''));
    }
    if (p.waiting.length && p.phase === 'won') body.push(h('p', { class: 'dim' }, `Still Pending, as allowed: ${p.waiting.map((x) => x.name).join(', ')}. Low-priority work waits for room.`));
    const m = this.show(h('div', { class: 'kicker' }, 'Event'), h('h2', {}, evLabel(e)), ...body,
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => { m.close(); then(); } }, 'Continue')));
  }

  private arrival(e: GameEvent) {
    if (e.kind !== 'preempt') return;
    const pod = e.pod;
    const m = this.show(h('div', { class: 'kicker' }, 'Priority arrival'), h('h2', {}, `${pod.name} needs room`),
      h('p', {}, `${pod.name} has priority ${pod.priority} (${pod.priorityClassName}). No node has room for it, so the scheduler will preempt: evict lower-priority pods on one node.`),
      eventLine('Warning', 'FailedScheduling', `pod/${pod.name}`, this.play.pendingMessage(pod).replace(/ preemption:.*$/, '')),
      h('p', {}, h('b', {}, 'Step 1: '), 'click the node it will preempt on. ', h('b', {}, 'Step 2: '), 'pick the pods it evicts.'),
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => m.close() }, 'Choose the node')));
  }

  private preemptNode(node: string) {
    const p = this.play;
    const r = p.choosePreemptNode(node);
    if (r.ok) { sfx.select(); this.victims.clear(); this.msg = `Right node. Click the pods on ${node} it evicts, then press Evict.`; this.render(); return; }
    sfx.refuse(); this.host.board.flash(node, 'refuse');
    if (p.phase === 'rolledBack') { this.render(); this.host.failed(p); return; }
    this.render();
    this.toast(h('div', { class: 'card' }, h('div', { class: 'kicker' }, `Not ${node}`), h('p', { class: 'why' }, h('b', {}, 'Saw: '), r.saw), h('p', { class: 'why' }, h('b', {}, 'Why: '), r.why)));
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
      this.toast(h('div', { class: 'card' }, h('div', { class: 'kicker' }, 'Not those'), h('p', { class: 'why' }, h('b', {}, 'Saw: '), r.saw), h('p', { class: 'why' }, h('b', {}, 'Why: '), r.why)));
      return;
    }
    sfx.evict();
    const res = r.result as Extract<ScheduleResult, { ok: true }>;
    this.selected = null; this.victims.clear();
    this.render();
    const m = this.show(h('div', { class: 'kicker' }, 'Preempted'), h('h2', {}, `${pp.pod.name} runs on ${pp.node}`),
      ...names.map((v) => eventLine('Normal', 'Preempted', `pod/${v}`, `Preempted by pod ${pp.pod.name} on node ${pp.node}`)),
      eventLine('Normal', 'Scheduled', `pod/${pp.pod.name}`, `Successfully assigned default/${pp.pod.name} to ${pp.node}`),
      h('p', { class: 'dim' }, 'The real Preempted event names the preemptor by its UID. Evicted pods go back to the queue.'),
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => { m.close(); this.afterAdvance({ ...res, event: null }, before); } }, 'Continue')));
  }

  // ------------------------------------------------------------------ keyboard
  key(e: KeyboardEvent): boolean {
    const p = this.play;
    if (this.modal) return false;
    if (e.key === 'Escape') { if (this.dismissToast()) return true; if (this.selected) { this.selected = null; this.render(); return true; } return false; }
    if (/^[1-9]$/.test(e.key)) { const n = p.cluster.nodes[Number(e.key) - 1]; if (n) { this.clickNode(n.name); return true; } }
    if (e.key === '[' || e.key === ']') {
      if (!p.queue.length) return true;
      const i = p.queue.findIndex((x) => x.name === this.selected);
      const j = (i + (e.key === ']' ? 1 : -1) + p.queue.length) % p.queue.length;
      this.select(p.queue[j].name); return true;
    }
    if (e.key === 'u' || e.key === 'U' || ((e.ctrlKey || e.metaKey) && e.key === 'z')) { if (p.canUndo()) this.undo(); return true; }
    if (e.key === 'h' || e.key === 'H') { this.hint(); return true; }
    if (e.key === 's' || e.key === 'S') { const btn = this.root.querySelector('.actions .btn.primary') as HTMLButtonElement | null; if (btn && !btn.disabled) btn.click(); return true; }
    return false;
  }
}

export function evLabel(e: GameEvent): string {
  switch (e.kind) {
    case 'drain': return `drain ${e.node}`;
    case 'zoneDown': return `${e.zone} fails`;
    case 'daemonSet': return `DaemonSet ${e.ds.name}`;
    case 'nodeJoin': return `${e.node.name} joins`;
    case 'preempt': return `${e.pod.name} arrives`;
  }
}

export function missList(misses: Miss[]) {
  return misses.map((m) => h('div', { class: 'miss' }, h('div', {}, h('b', {}, m.pod ? `${m.pod} → ${m.node}` : m.message)), h('div', { class: 'dim' }, m.saw), h('div', {}, m.why)));
}
