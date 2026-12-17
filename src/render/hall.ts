// The server hall: a lit 3D room where nodes are server racks and pods are little capsule bots.
// A rack's slots are its CPU: each slot is 250m. Free slots glow, slots taken by pods hold a
// coloured module, and the slots a node keeps for the system (capacity − allocatable) sit on top,
// dark and hatched. The bots waiting for a node stand in line in front.
//
// Text never goes in the 3D scene: the UI puts HTML labels in an overlay, each tagged
// data-anchor="node:<name>" | "pod:<name>" | "chip:<name>" | "zone:<name>", and the hall moves
// them to the right spot every frame. The labels are also the keyboard and screen-reader controls.
import * as THREE from 'three';

export interface RackSpec { name: string; zone: string; cpu: number; cap: number; mem: number; tainted: boolean; cordoned: boolean }
export interface BotSpec { name: string; app: string; cpu: number; mem: number; daemon: boolean }
export interface HallState { racks: RackSpec[]; placed: Record<string, BotSpec[]>; waiting: BotSpec[] }
export type Pick = { kind: 'node' | 'pod' | 'chip'; name: string };

const BIG_MEM = 65536;
const SLOT = 0.42; // world height of 250m
const RW = 2.4, RD = 1.6; // rack width, depth
const GAP = 1.6, ZGAP = 1.4; // between racks, extra between zones
const LINE_Z = 3.6; // the waiting line, in front of the racks
const LINE_ROW = 2.5; // depth between the two parts of a long line on a tall screen
const ROWZ = RD + 5;
const ZONE_ROW = '\u0001row2'; // key suffix for the second-row part of a zone // depth between the two rows on a tall screen

const ease = (t: number) => 1 - Math.pow(1 - t, 3);
export function appColor(app: string, dark = true): THREE.Color {
  let h = 0; for (const ch of app) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return new THREE.Color().setHSL(((h % 360) / 360 + 0.02) % 1, 0.62, dark ? 0.58 : 0.5);
}
export const appCss = (app: string) => `#${appColor(app).getHexString()}`;

interface Rack {
  spec: RackSpec; group: THREE.Group; height: number; slotMeshes: THREE.Mesh[]; frame: THREE.LineSegments;
  memFill?: THREE.Mesh; barrier?: THREE.Mesh; flash: number; flashColor: THREE.Color; shake: number; sink: number; sinkTarget: number; rise: number;
}
interface Module { mesh: THREE.Mesh; node: string; y: number; h: number; spec: BotSpec; born: number; leaving?: number; glow?: number }
interface Bot { group: THREE.Group; spec: BotSpec; home: THREE.Vector3; anim?: { from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number; kind: 'hop' | 'bounce' | 'back'; done?: () => void }; leaving?: number }

export class Hall {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.1, 400);
  private root = new THREE.Group();
  private racks = new Map<string, Rack>();
  private modules = new Map<string, Module>();
  private bots = new Map<string, Bot>();
  private zones = new Map<string, { mesh: THREE.Mesh; center: THREE.Vector3 }>();
  private floor: THREE.Mesh;
  private grid: THREE.GridHelper;
  private ghost: THREE.Mesh;
  /** Where users' traffic comes from: a glowing gate behind the racks. */
  private gate = new THREE.Group();
  /** Shows the users' gate (only while a level is being played). */
  users = false;
  private packets: { mesh: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number; pod: string }[] = [];
  private packetPool: THREE.Mesh[] = [];
  private flow: { pods: string[]; until: number; next: number; onHit: () => void; done: () => void } | null = null;
  private beacons = new Map<string, THREE.Mesh>();
  private ring: THREE.Mesh;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private ray = new THREE.Raycaster();
  private w = 1; private h = 1;
  private dark = true;
  private selected: string | null = null;
  private camTarget = new THREE.Vector3();
  private camDist = 20;
  private overlay: HTMLElement | null = null;
  private dust: THREE.Points;
  private lowPower = false;
  private t = 0;
  motion = true;
  paused = false;
  frames = 0;
  onPick: ((p: Pick) => void) | null = null;
  onHover: ((node: string | null) => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.lowPower = Math.min(innerWidth, innerHeight) < 700;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.lowPower, alpha: false, powerPreference: 'default' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.lowPower ? 1.5 : 2));
    this.renderer.shadowMap.enabled = !this.lowPower;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.add(this.root);

    this.hemi = new THREE.HemisphereLight(0xa8c8ff, 0x0a0d18, 1.1);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sun.position.set(-8, 18, 12);
    this.sun.castShadow = !this.lowPower;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 80 });
    this.scene.add(this.hemi, this.sun, this.sun.target);

    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x0b1222, roughness: 0.85, metalness: 0.1 }));
    this.floor.rotation.x = -Math.PI / 2; this.floor.position.y = -0.02; this.floor.receiveShadow = true;
    this.grid = new THREE.GridHelper(400, 200, 0x1d3a5c, 0x13243c);
    (this.grid.material as THREE.Material).transparent = true; (this.grid.material as THREE.Material).opacity = 0.55;
    this.scene.add(this.floor, this.grid);

    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false }));
    this.ghost.visible = false;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffd34d }));
    this.ring.rotation.x = Math.PI / 2; this.ring.visible = false;
    this.scene.add(this.ghost, this.ring);
    const gateMat = new THREE.MeshBasicMaterial({ color: 0x73bcf7, transparent: true, opacity: 0.85 });
    const ringG = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.09, 10, 48), gateMat);
    const core = new THREE.Mesh(new THREE.CircleGeometry(1.0, 40), new THREE.MeshBasicMaterial({ color: 0x73bcf7, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }));
    this.gate.add(ringG, core); this.gate.userData = { core, ring: ringG };
    this.scene.add(this.gate);

    const g = new THREE.BufferGeometry(); const n = this.lowPower ? 120 : 300; const pts = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pts[i * 3] = Math.random() * 60 - 30; pts[i * 3 + 1] = Math.random() * 14 + 0.5; pts[i * 3 + 2] = Math.random() * 30 - 22; }
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    this.dust = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.06, color: 0x73bcf7, transparent: true, opacity: 0.6, depthWrite: false }));
    this.scene.add(this.dust);

    canvas.addEventListener('pointerdown', (e) => this.pointer(e, true));
    canvas.addEventListener('pointermove', (e) => this.pointer(e, false));
    this.setTheme(true);
    const loop = (t: number) => { this.tick(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  setOverlay(el: HTMLElement | null) { this.overlay = el; }

  setTheme(dark: boolean) {
    this.dark = dark;
    const bg = new THREE.Color(dark ? 0x070b16 : 0xdfe8f3);
    this.scene.background = bg;
    this.scene.fog = new THREE.Fog(bg, 30, 90);
    (this.floor.material as THREE.MeshStandardMaterial).color.set(dark ? 0x0b1222 : 0xeef2f7);
    const gm = this.grid.material as THREE.LineBasicMaterial;
    gm.color.set(dark ? 0x1d3a5c : 0xb8c6d8);
    this.hemi.color.set(dark ? 0xa8c8ff : 0xffffff); this.hemi.groundColor.set(dark ? 0x0a0d18 : 0x9aa8bc);
    this.hemi.intensity = dark ? 1.1 : 0.95; this.sun.intensity = dark ? 2.2 : 1.7;
    (this.dust.material as THREE.PointsMaterial).color.set(dark ? 0x73bcf7 : 0x7f9cc4);
    (this.dust.material as THREE.PointsMaterial).opacity = dark ? 0.6 : 0.35;
    // Rebuild racks with the new palette, keeping state.
    if (this.last) { const s = this.last; this.clearAll(); this.last = null; this.setState(s, false); }
  }

  resize(w: number, h: number) {
    this.w = Math.max(1, w); this.h = Math.max(1, h);
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h;
    this.applyInsets();
    const portrait = this.w < this.h;
    if (portrait !== this.portrait) { this.portrait = portrait; if (this.last) { const s = this.last; this.clearAll(); this.last = null; this.setState(s, false); } }
    this.fit();
  }
  private portrait = false;
  /** A slow camera drift for the title and the basics; off while playing so labels hold still. */
  sway = true;

  /** Screen space (CSS px) covered by the HUD, a drawer or a card: the scene centres in what is left. */
  private insets = { top: 0, right: 0, bottom: 0 };
  setInsets(top: number, right: number, bottom: number) {
    const i = this.insets;
    if (i.top === top && i.right === right && i.bottom === bottom) return;
    this.insets = { top, right, bottom };
    this.applyInsets(); this.fit();
  }
  private applyInsets() {
    const { top, right, bottom } = this.insets;
    if (top || right || bottom) this.camera.setViewOffset(this.w, this.h, right / 2, (bottom - top) / 2, this.w, this.h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ layout
  private last: HallState | null = null;
  private rackX = new Map<string, number>();
  private rackZ = new Map<string, number>();
  private rows = 1;
  private lineRows = 1;
  private extent = { x0: -3, x1: 3, hMax: 2 };
  private rz(node: string) { return this.rackZ.get(node) ?? 0; }

  private layoutRacks(racks: RackSpec[]) {
    this.rackX.clear(); this.rackZ.clear();
    if (!racks.length) { this.rows = 1; this.extent = { x0: -3, x1: 3, hMax: 2 }; return; }
    // On a tall screen, more than three racks go in two rows, split where a zone ends if possible.
    let rows: RackSpec[][] = [racks];
    if (this.portrait && racks.length > 3) {
      const half = racks.length / 2;
      const cuts = racks.map((_, i) => i).filter((i) => i > 0 && racks[i].zone !== racks[i - 1].zone);
      const best = cuts.length ? cuts.reduce((a, b) => (Math.abs(b - half) < Math.abs(a - half) ? b : a)) : -1;
      // Keep the rows even (a zone may span both rows); the wider row decides how small everything gets.
      const cut = best > 0 && Math.abs(2 * best - racks.length) <= 1 ? best : Math.ceil(half);
      rows = [racks.slice(0, cut), racks.slice(cut)];
    }
    this.rows = rows.length;
    let widest = 0;
    rows.forEach((row, ri) => {
      let x = 0, prevZone = '';
      const xs: [string, number][] = [];
      for (const r of row) {
        if (prevZone && r.zone !== prevZone) x += ZGAP;
        xs.push([r.name, x]);
        x += RW + GAP; prevZone = r.zone;
      }
      const total = x - GAP;
      widest = Math.max(widest, total + (rows.length === 2 ? (RW + GAP) / 2 : 0));
      // The back row sits half a rack to the side so the front row does not hide it.
      const shift = rows.length === 2 ? (ri === 0 ? -1 : 1) * (RW + GAP) / 4 : 0;
      for (const [k, v] of xs) { this.rackX.set(k, v - total / 2 + RW / 2 + shift); this.rackZ.set(k, rows.length === 2 && ri === 0 ? -ROWZ : 0); }
    });
    const hMax = Math.max(2, ...racks.map((r) => (Math.max(r.cap, r.cpu) / 250) * SLOT + 0.5));
    this.extent = { x0: -widest / 2, x1: widest / 2, hMax };
  }

  /** Points the camera so every rack and the waiting line fit, with room for the HUD. */
  private fit() {
    const { x0, x1, hMax } = this.extent;
    const width = Math.max(x1 - x0, 6) + (this.portrait ? 1.2 : 2.5);
    const portrait = this.w < this.h;
    // Fit into the free area only (the screen minus the insets).
    const fw = Math.max(120, this.w - this.insets.right), fh = Math.max(120, this.h - this.insets.top - this.insets.bottom);
    const vfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * fh / this.h);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * fw / fh);
    const height = hMax + LINE_Z + 2.5 + (this.rows === 2 ? ROWZ * 0.75 : 0) + (this.lineRows === 2 ? LINE_ROW * 0.8 : 0);
    const dW = width / 2 / Math.tan(hfov / 2), dH = height / 2 / Math.tan(vfov / 2);
    this.camDist = Math.max(dW, dH) * (portrait ? 1.02 : 1.08) + 3;
    this.gate.position.set((x0 + x1) / 2, hMax + 1.2, (this.rows === 2 ? -ROWZ : 0) - 2.2);
    this.camTarget.set((x0 + x1) / 2, hMax * 0.42, LINE_Z * 0.35 - (this.rows === 2 ? ROWZ * 0.5 : 0));
  }

  private clearAll() {
    for (const r of this.racks.values()) this.root.remove(r.group);
    for (const m of this.modules.values()) this.root.remove(m.mesh);
    for (const b of this.bots.values()) this.root.remove(b.group);
    for (const z of this.zones.values()) this.root.remove(z.mesh);
    this.racks.clear(); this.modules.clear(); this.bots.clear(); this.zones.clear();
  }

  /** Shows a cluster. Pods that moved since the last state hop, drop in or fly away. */
  setState(s: HallState, animate = true) {
    const anim = animate && this.motion;
    const prev = this.last;
    this.last = structuredClone(s);
    const keyRacks = (x: HallState | null) => x ? x.racks.map((r) => `${r.name}:${r.zone}:${r.cpu}:${r.cap}:${r.mem}:${r.tainted}:${r.cordoned}`).join('|') : '';
    if (keyRacks(prev) !== keyRacks(s) || !prev) {
      const keepY = new Map([...this.racks].map(([k, r]) => [k, r.sink] as const));
      for (const r of this.racks.values()) this.root.remove(r.group);
      this.racks.clear();
      this.layoutRacks(s.racks);
      for (const spec of s.racks) {
        const r = this.buildRack(spec);
        const existed = prev?.racks.some((x) => x.name === spec.name);
        if (!existed && prev && anim) r.rise = 1;
        r.sink = keepY.get(spec.name) ?? 0;
        this.racks.set(spec.name, r);
      }
      this.buildZones(s.racks);
      // A long line on a tall screen waits in two rows (decided per level, so the camera holds still).
      this.lineRows = this.portrait && s.waiting.length > 4 ? 2 : 1;
      this.fit();
    }
    const now = performance.now();
    // Modules (pods in racks).
    const want = new Map<string, { node: string; spec: BotSpec }>();
    for (const [node, list] of Object.entries(s.placed)) for (const b of list) want.set(b.name, { node, spec: b });
    for (const [name, m] of this.modules) {
      const w = want.get(name);
      if (!w || w.node !== m.node || !this.racks.has(m.node)) {
        if (m.leaving === undefined) m.leaving = now;
        // A pod that went back to the queue jumps out as a bot.
        if (anim && s.waiting.some((x) => x.name === name) && this.racks.has(m.node)) this.pendingFrom.set(name, this.moduleWorld(m));
      }
    }
    // Bots (waiting line).
    const two = this.lineRows === 2 && s.waiting.length > 4;
    const perRow = two ? Math.ceil(s.waiting.length / 2) : s.waiting.length;
    const lineGap = Math.min(this.portrait ? (two ? 2.9 : 1.5) : 2.6, (this.extent.x1 - this.extent.x0 + (this.portrait ? 1 : 3)) / Math.max(1, perRow));
    const lineX = (i: number) => { const row = two && i >= perRow ? 1 : 0, k = row ? i - perRow : i, n = row ? s.waiting.length - perRow : perRow; return (this.extent.x0 + this.extent.x1) / 2 - ((n - 1) * lineGap) / 2 + k * lineGap + (two ? (row ? 0.5 : -0.5) * lineGap / 2 : 0); };
    const fromBot = new Map<string, THREE.Vector3>();
    for (const [name, b] of this.bots) {
      if (!s.waiting.some((x) => x.name === name)) {
        if (want.has(name)) fromBot.set(name, b.group.position.clone());
        this.root.remove(b.group); this.bots.delete(name);
      }
    }
    s.waiting.forEach((spec, i) => {
      const home = new THREE.Vector3(lineX(i), 0, LINE_Z + (two && i >= perRow ? LINE_ROW : 0));
      let b = this.bots.get(spec.name);
      if (!b) {
        b = { group: this.buildBot(spec), spec, home };
        const from = this.pendingFrom.get(spec.name);
        if (from) { b.group.position.copy(from); b.anim = { from, to: home.clone(), t0: now, dur: 650, kind: 'back' }; this.pendingFrom.delete(spec.name); }
        else { b.group.position.copy(home); if (anim && prev) { b.group.position.y = 6; b.anim = { from: new THREE.Vector3(home.x, 6, home.z), to: home.clone(), t0: now + i * 60, dur: 600, kind: 'back' }; } }
        this.root.add(b.group); this.bots.set(spec.name, b);
      }
      b.home = home;
      if (!b.anim) b.group.position.set(home.x, b.group.position.y, home.z);
      else b.anim.to = home.clone();
    });
    // New modules.
    for (const [node, list] of Object.entries(s.placed)) {
      let y = 0.12;
      const sorted = [...list].sort((a, b) => Number(b.daemon) - Number(a.daemon));
      for (const spec of sorted) {
        const hgt = Math.max(0.12, (spec.cpu / 250) * SLOT - 0.06);
        const old = this.modules.get(spec.name);
        if (old && old.node === node && old.leaving === undefined) { old.y = y + hgt / 2; y += hgt + 0.06; continue; }
        const m = this.buildModule(spec, node, hgt);
        m.y = y + hgt / 2; y += hgt + 0.06;
        const fb = fromBot.get(spec.name);
        if (fb && anim) {
          // The bot hops onto the rack, then becomes the module.
          const bot = this.buildBot(spec); bot.position.copy(fb); this.root.add(bot);
          const target = new THREE.Vector3(this.rackX.get(node)!, (this.racks.get(node)?.height ?? 3) + 0.6, this.rz(node));
          const tmp: Bot = { group: bot, spec, home: target, anim: { from: fb, to: target, t0: now, dur: 520, kind: 'hop', done: () => { this.root.remove(bot); this.transient.delete(tmp); } } };
          this.transient.add(tmp);
          m.born = now + 480; m.mesh.visible = false;
        } else m.born = anim && prev ? now : -1e9;
        this.modules.set(spec.name, m);
      }
    }
    this.updateMemFill(s);
    this.select(this.selected);
  }

  private pendingFrom = new Map<string, THREE.Vector3>();
  private transient = new Set<Bot>();

  private moduleWorld(m: Module) { return new THREE.Vector3(this.rackX.get(m.node) ?? 0, m.y, this.rz(m.node) + RD / 2 + 0.3); }

  private updateMemFill(s: HallState) {
    for (const r of this.racks.values()) {
      if (!r.memFill) continue;
      const used = (s.placed[r.spec.name] ?? []).reduce((a, b) => a + b.mem, 0);
      const k = Math.min(1, used / r.spec.mem);
      r.memFill.scale.y = Math.max(0.001, k);
      r.memFill.position.y = 0.1 + (r.height - 0.2) * k / 2;
    }
  }

  // ------------------------------------------------------------------ building
  private buildRack(spec: RackSpec): Rack {
    const group = new THREE.Group();
    group.userData = { node: spec.name };
    const freeSlots = spec.cpu / 250, resSlots = Math.max(0, (spec.cap - spec.cpu) / 250);
    const height = (freeSlots + resSlots) * SLOT + 0.24;
    const metal = new THREE.MeshStandardMaterial({ color: this.dark ? 0x1c2536 : 0x8c98aa, roughness: 0.45, metalness: this.dark ? 0.7 : 0.4 });
    // Frame: two posts, top, base, back panel.
    const parts: [number, number, number, number, number, number][] = [
      [0.14, height, RD, -RW / 2 + 0.07, height / 2, 0], [0.14, height, RD, RW / 2 - 0.07, height / 2, 0],
      [RW, 0.12, RD, 0, height - 0.06, 0], [RW + 0.2, 0.16, RD + 0.2, 0, 0.08, 0], [RW, height, 0.08, 0, height / 2, -RD / 2 + 0.04],
    ];
    for (const [w, h, d, x, y, z] of parts) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), metal);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; m.userData = { node: spec.name };
      group.add(m);
    }
    // Slots: free (glowing) and reserved (dark) on top.
    const slotMeshes: THREE.Mesh[] = [];
    const glow = new THREE.Color(this.dark ? 0x2a7fd4 : 0x2f7fd0);
    for (let i = 0; i < Math.ceil(freeSlots + resSlots - 1e-6); i++) {
      const reserved = i >= Math.round(freeSlots);
      const mat = reserved
        ? new THREE.MeshStandardMaterial({ color: this.dark ? 0x2a2f3a : 0x5d6878, roughness: 0.9 })
        : new THREE.MeshStandardMaterial({ color: this.dark ? 0x0d1a2c : 0x7fb4ea, emissive: glow, emissiveIntensity: this.dark ? 0.55 : 0.3, roughness: 0.4 });
      const s = new THREE.Mesh(new THREE.BoxGeometry(RW - 0.36, SLOT - 0.08, 0.05), mat);
      s.position.set(0, 0.12 + i * SLOT + SLOT / 2, RD / 2 - 0.02);
      s.userData = { node: spec.name, reserved };
      group.add(s); slotMeshes.push(s);
      if (reserved) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(RW - 0.4, 0.04, 0.06), new THREE.MeshBasicMaterial({ color: this.dark ? 0x4a5160 : 0x3d4654 }));
        stripe.position.set(0, s.position.y, RD / 2 + 0.01); stripe.rotation.z = 0.18; group.add(stripe);
      }
    }
    // Edge light.
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(RW, height, RD)), new THREE.LineBasicMaterial({ color: this.dark ? 0x4fa8ff : 0x3f7cc0, transparent: true, opacity: this.dark ? 0.7 : 0.5 }));
    frame.position.y = height / 2; group.add(frame);
    // Memory gauge on the right side.
    let memFill: THREE.Mesh | undefined;
    if (spec.mem < BIG_MEM) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, height - 0.2, 12), new THREE.MeshStandardMaterial({ color: 0xf0ab00, transparent: true, opacity: 0.18, depthWrite: false }));
      tube.position.set(RW / 2 + 0.22, height / 2, RD / 2 - 0.25); group.add(tube);
      memFill = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, height - 0.2, 12), new THREE.MeshStandardMaterial({ color: 0xf0ab00, emissive: 0xf0ab00, emissiveIntensity: 0.6 }));
      memFill.position.set(RW / 2 + 0.22, 0.1, RD / 2 - 0.25); memFill.scale.y = 0.001; group.add(memFill);
    }
    // Taint: an amber energy gate across the front.
    let barrier: THREE.Mesh | undefined;
    if (spec.tainted) {
      barrier = new THREE.Mesh(new THREE.PlaneGeometry(RW + 0.3, Math.min(height, 2.4)), new THREE.MeshBasicMaterial({ color: 0xf0ab00, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
      barrier.position.set(0, Math.min(height, 2.4) / 2, RD / 2 + 0.45); group.add(barrier);
      for (const sx of [-1, 1]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, Math.min(height, 2.4) + 0.2, 8), new THREE.MeshStandardMaterial({ color: 0xf0ab00, emissive: 0xf0ab00, emissiveIntensity: 0.8 })); post.position.set(sx * (RW / 2 + 0.15), Math.min(height, 2.4) / 2, RD / 2 + 0.45); group.add(post); }
    }
    // Cordon: red tape.
    if (spec.cordoned) {
      for (const sgn of [-1, 1]) {
        const tape = new THREE.Mesh(new THREE.BoxGeometry(RW * 1.25, 0.18, 0.04), new THREE.MeshStandardMaterial({ color: 0xee0000, emissive: 0xee0000, emissiveIntensity: 0.5 }));
        tape.rotation.z = sgn * 0.55; tape.position.set(0, Math.min(height, 2.2) / 2 + 0.2, RD / 2 + 0.15); group.add(tape);
      }
    }
    group.position.set(this.rackX.get(spec.name) ?? 0, 0, this.rz(spec.name));
    this.root.add(group);
    return { spec, group, height, slotMeshes, frame, memFill, barrier, flash: 0, flashColor: new THREE.Color(), shake: 0, sink: 0, sinkTarget: 0, rise: 0 };
  }

  private buildZones(racks: RackSpec[]) {
    for (const z of this.zones.values()) this.root.remove(z.mesh);
    this.zones.clear();
    if (new Set(racks.map((r) => r.zone)).size < 2) return;
    // One floor island per zone and row; the first one carries the zone's label.
    const span = new Map<string, [number, number]>();
    const zz = new Map<string, number>();
    for (const r of racks) {
      const z = this.rz(r.name), key = span.has(r.zone) && zz.get(r.zone) !== z ? `${r.zone}${ZONE_ROW}` : r.zone;
      const x = this.rackX.get(r.name)!; const s = span.get(key) ?? [Infinity, -Infinity];
      span.set(key, [Math.min(s[0], x - RW / 2), Math.max(s[1], x + RW / 2)]); zz.set(key, z);
    }
    for (const [name, [a, b]] of span) {
      const w = b - a + 0.9;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, RD + 1.6), new THREE.MeshStandardMaterial({ color: this.dark ? 0x10203a : 0xd2deec, emissive: this.dark ? 0x0a3550 : 0x000000, emissiveIntensity: 0.5, roughness: 0.6 }));
      const z0 = zz.get(name) ?? 0;
      mesh.position.set((a + b) / 2, 0.0, z0 + 0.2); mesh.receiveShadow = true;
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: this.dark ? 0x37a3a3 : 0x3a8f8f }));
      mesh.add(edge);
      this.root.add(mesh);
      this.zones.set(name, { mesh, center: new THREE.Vector3((a + b) / 2, 0, z0 + RD / 2 + 1.1) });
    }
  }

  private buildBot(spec: BotSpec): THREE.Group {
    const g = new THREE.Group();
    g.userData = { pod: spec.name };
    const col = appColor(spec.app, this.dark);
    const scale = 0.75 + Math.min(1, spec.cpu / 2000) * 0.45;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.42, 6, 16), new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.15, emissive: col, emissiveIntensity: this.dark ? 0.18 : 0.04 }));
    body.position.y = 0.6; body.castShadow = true; body.userData = { pod: spec.name };
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0b1020, roughness: 0.2, metalness: 0.5 }));
    visor.rotation.x = Math.PI / 2; visor.position.set(0, 0.74, 0.2); visor.scale.set(1, 0.5, 0.8); visor.userData = { pod: spec.name };
    const eyeM = new THREE.MeshBasicMaterial({ color: 0x9ff3ff });
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), eyeM); e.position.set(sx * 0.1, 0.76, 0.36); g.add(e); }
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 6), new THREE.MeshStandardMaterial({ color: 0xcfd6e2 }));
    antenna.position.y = 1.12;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: spec.daemon ? 0x9aa5b5 : 0xffd34d }));
    tip.position.y = 1.24;
    g.add(body, visor, antenna, tip);
    g.scale.setScalar(scale);
    return g;
  }

  private buildModule(spec: BotSpec, node: string, h: number): Module {
    const col = appColor(spec.app, this.dark);
    const mat = new THREE.MeshStandardMaterial({ color: spec.daemon ? col.clone().lerp(new THREE.Color(0x777f8c), 0.6) : col, emissive: col, emissiveIntensity: spec.daemon ? 0.08 : this.dark ? 0.35 : 0.1, roughness: 0.35, metalness: 0.2, transparent: true });
    // Slightly deeper than the rack, so a placed pod visibly covers the lit slots it uses.
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(RW - 0.3, h, RD + 0.08), mat);
    mesh.castShadow = true; mesh.userData = { chip: spec.name };
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.16, Math.min(0.12, h * 0.5), 0.02), new THREE.MeshBasicMaterial({ color: spec.daemon ? 0x9aa5b5 : 0x7dffb0 }));
    light.position.set(RW / 2 - 0.4, 0, (RD + 0.08) / 2 + 0.011); mesh.add(light);
    mesh.position.set(this.rackX.get(node) ?? 0, 0, this.rz(node));
    this.root.add(mesh);
    return { mesh, node, y: 0, h, spec, born: 0 };
  }

  // ------------------------------------------------------------------ the day: traffic and alarms
  /**
   * Users' requests fly from the gate to every running pod for `ms`. `onHit` runs per request that
   * arrives, `done` once at the end. With motion off, it calls `done` at once (the caller counts).
   */
  traffic(ms: number, onHit: () => void, done: () => void) {
    const pods = [...this.modules.entries()].filter(([, m]) => m.leaving === undefined && !m.spec.daemon).map(([k]) => k);
    if (!this.motion || !pods.length || this.paused) { done(); return false; }
    const now = performance.now();
    this.flow = { pods, until: now + ms, next: now, onHit, done };
    return true;
  }
  /** Stops the traffic at once (Esc, leaving the level). */
  stopTraffic() {
    for (const p of this.packets) { p.mesh.visible = false; this.packetPool.push(p.mesh); }
    this.packets = [];
    const f = this.flow; this.flow = null; f?.done();
  }
  /** Red beacons flash on these racks; an empty list turns them off. */
  alarm(nodes: string[]) {
    for (const [k, b] of this.beacons) if (!nodes.includes(k)) { b.parent?.remove(b); this.beacons.delete(k); }
    for (const n of nodes) {
      const r = this.racks.get(n);
      if (!r || this.beacons.has(n)) continue;
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.34, 16), new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.95 }));
      b.position.set(0, r.height + 0.2, 0.2); r.group.add(b); this.beacons.set(n, b);
    }
  }
  private stepTraffic(now: number) {
    const f = this.flow;
    if (f && now < f.until && now >= f.next) {
      // A few requests per frame, to random running pods.
      for (let k = 0; k < 2; k++) {
        const pod = f.pods[Math.floor(Math.random() * f.pods.length)];
        const m = this.modules.get(pod);
        if (!m || m.leaving !== undefined) continue;
        const mesh = this.packetPool.pop() ?? new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
        (mesh.material as THREE.MeshBasicMaterial).color.copy(appColor(m.spec.app, this.dark)).lerp(new THREE.Color(0xffffff), 0.35);
        mesh.visible = true; if (!mesh.parent) this.scene.add(mesh);
        const from = this.gate.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, 0));
        const to = new THREE.Vector3(m.mesh.position.x + (Math.random() - 0.5) * 0.8, m.mesh.position.y, m.mesh.position.z + RD / 2 + 0.05);
        this.packets.push({ mesh, from, to, t0: now, dur: 520 + Math.random() * 260, pod });
      }
      f.next = now + 45;
    }
    for (let i = this.packets.length - 1; i >= 0; i--) {
      const p = this.packets[i];
      const k = Math.min(1, (now - p.t0) / p.dur);
      p.mesh.position.copy(p.from).lerp(p.to, k); p.mesh.position.y += Math.sin(Math.PI * k) * 1.4;
      if (k >= 1) {
        p.mesh.visible = false; this.packetPool.push(p.mesh); this.packets.splice(i, 1);
        const m = this.modules.get(p.pod); if (m) m.glow = 1;
        f?.onHit();
      }
    }
    if (f && now >= f.until && !this.packets.length) { this.flow = null; f.done(); }
    // The gate breathes while traffic flows.
    this.gate.visible = this.users;
    const core = this.gate.userData.core as THREE.Mesh;
    (core.material as THREE.MeshBasicMaterial).opacity = this.flow ? 0.35 + Math.sin(now / 120) * 0.1 : 0.14;
    this.gate.rotation.y = 0;
    for (const b of this.beacons.values()) (b.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.abs(Math.sin(now / 160)) * 0.65;
  }

  // ------------------------------------------------------------------ effects
  select(pod: string | null) {
    this.selected = pod;
    this.ghost.visible = false;
  }

  /** A neutral preview of how many slots the selected pod takes on a rack (never says if allowed). */
  showGhost(node: string | null, cpu = 0) {
    const r = node ? this.racks.get(node) : null;
    if (!r || !cpu || !this.last) { this.ghost.visible = false; return; }
    const used = (this.last.placed[node!] ?? []).reduce((a, b) => a + b.cpu, 0);
    const h = (cpu / 250) * SLOT - 0.06;
    this.ghost.scale.set(RW - 0.26, h, RD + 0.12);
    this.ghost.position.set(this.rackX.get(node!)!, 0.12 + (used / 250) * SLOT + h / 2, this.rz(node!));
    this.ghost.visible = true;
  }

  flash(node: string, kind: 'refuse' | 'ok' | 'drain' | 'join') {
    const r = this.racks.get(node); if (!r) return;
    r.flash = 1; r.flashColor.set(kind === 'refuse' ? 0xff3b3b : kind === 'drain' ? 0xf0ab00 : kind === 'join' ? 0x37e0c0 : 0x5eff8b);
    if (kind === 'refuse' && this.motion) r.shake = 1;
  }

  /** The selected bot jumps at the rack and bounces back. */
  bounce(pod: string, node: string) {
    const b = this.bots.get(pod), x = this.rackX.get(node);
    if (!b || x === undefined || !this.motion) return;
    const to = new THREE.Vector3(x, 1.6, this.rz(node) + RD / 2 + 0.8);
    b.anim = { from: b.group.position.clone(), to, t0: performance.now(), dur: 280, kind: 'bounce', done: () => { b.anim = { from: b.group.position.clone(), to: b.home.clone(), t0: performance.now(), dur: 420, kind: 'back' }; } };
  }

  dimZone(zone: string, on: boolean) {
    for (const r of this.racks.values()) if (r.spec.zone === zone) r.sinkTarget = on ? 1 : 0;
    for (const key of [zone, `${zone}${ZONE_ROW}`]) {
      const z = this.zones.get(key);
      if (z) (z.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = on ? 0 : 0.5;
    }
  }

  /** Screen position (CSS px in the canvas) of a rack top, a bot or a zone; null if unknown. */
  anchor(kind: string, name: string): { x: number; y: number } | null {
    let p: THREE.Vector3 | null = null;
    if (kind === 'node') { const r = this.racks.get(name); if (r) p = new THREE.Vector3(r.group.position.x, r.group.position.y + r.height + 0.35, r.group.position.z + 0.3); }
    else if (kind === 'nodebase') { const r = this.racks.get(name); if (r) p = new THREE.Vector3(r.group.position.x, r.group.position.y, r.group.position.z + RD / 2 + 0.6); }
    else if (kind === 'pod') { const b = this.bots.get(name); if (b) p = b.group.position.clone().add(new THREE.Vector3(0, -0.05, 0.45)); }
    else if (kind === 'chip') { const m = this.modules.get(name); if (m && m.leaving === undefined) p = new THREE.Vector3(m.mesh.position.x, m.mesh.position.y, m.mesh.position.z + RD / 2 - 0.2); }
    else if (kind === 'zone') { const z = this.zones.get(name); if (z) p = z.center.clone(); }
    else if (kind === 'gate') p = this.gate.position.clone().add(new THREE.Vector3(0, 1.6, 0));
    if (!p) return null;
    p.project(this.camera);
    return { x: (p.x + 1) / 2 * this.w, y: (1 - p.y) / 2 * this.h };
  }

  private pointer(e: PointerEvent, click: boolean) {
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    const hits = this.ray.intersectObjects(this.root.children, true);
    let pick: Pick | null = null;
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.node && !o.userData.pod && !o.userData.chip) o = o.parent;
      if (!o) continue;
      pick = o.userData.pod ? { kind: 'pod', name: o.userData.pod } : o.userData.chip ? { kind: 'chip', name: o.userData.chip } : { kind: 'node', name: o.userData.node };
      break;
    }
    // A module sits inside a rack: when placing, a click on it means the rack.
    if (click) { if (pick) this.onPick?.(pick); }
    else {
      const node = pick?.kind === 'node' ? pick.name : pick?.kind === 'chip' ? this.modules.get(pick.name)?.node ?? null : null;
      (e.target as HTMLElement).style.cursor = pick ? 'pointer' : 'default';
      this.onHover?.(node);
    }
  }

  // ------------------------------------------------------------------ frame
  private tick(now: number) {
    if (document.hidden || this.paused) return;
    this.frames++;
    const dt = Math.min(50, now - (this.t || now)); this.t = now;
    // Camera: a slow, small sway (off with motion off).
    const sway = this.motion && this.sway ? Math.sin(now / 6000) * 0.05 : 0;
    const elev = this.rows === 2 ? 0.9 : this.w < this.h ? 0.5 : 0.42;
    const cam = this.camera;
    cam.position.set(this.camTarget.x + Math.sin(sway) * this.camDist, this.camTarget.y + Math.sin(elev) * this.camDist, this.camTarget.z + Math.cos(elev) * Math.cos(sway) * this.camDist);
    cam.lookAt(this.camTarget);
    this.sun.target.position.copy(this.camTarget);

    for (const r of this.racks.values()) {
      if (r.flash > 0) {
        r.flash = Math.max(0, r.flash - dt / 900);
        (r.frame.material as THREE.LineBasicMaterial).color.copy(new THREE.Color(this.dark ? 0x4fa8ff : 0x3f7cc0).lerp(r.flashColor, r.flash));
        (r.frame.material as THREE.LineBasicMaterial).opacity = 0.7 + r.flash * 0.3;
      }
      r.sink += (r.sinkTarget - r.sink) * Math.min(1, dt / 300);
      if (r.rise > 0) r.rise = Math.max(0, r.rise - dt / 900);
      r.group.position.y = -r.sink * (r.height + 0.5) - ease(r.rise) * (r.height + 0.5);
      r.group.position.x = (this.rackX.get(r.spec.name) ?? 0) + (r.shake > 0 ? Math.sin(now / 25) * 0.12 * r.shake : 0);
      if (r.shake > 0) r.shake = Math.max(0, r.shake - dt / 450);
      if (r.barrier) (r.barrier.material as THREE.MeshBasicMaterial).opacity = 0.16 + (this.motion ? Math.sin(now / 400) * 0.06 : 0);
    }
    for (const [name, m] of this.modules) {
      const r = this.racks.get(m.node);
      const baseY = r ? r.group.position.y : 0;
      if (m.leaving !== undefined) {
        const k = this.motion ? Math.min(1, (now - m.leaving) / 450) : 1;
        m.mesh.position.y += this.motion ? dt * 0.006 : 0;
        (m.mesh.material as THREE.MeshStandardMaterial).opacity = 1 - k;
        if (k >= 1) { this.root.remove(m.mesh); this.modules.delete(name); }
        continue;
      }
      const k = Math.min(1, Math.max(0, (now - m.born) / 380));
      m.mesh.visible = now >= m.born;
      m.mesh.position.x = r ? r.group.position.x : m.mesh.position.x;
      m.mesh.position.y = baseY + m.y + (1 - ease(k)) * 2.5;
      (m.mesh.material as THREE.MeshStandardMaterial).opacity = 1;
      if (m.glow) { m.glow = Math.max(0, m.glow - dt / 260); (m.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = (m.spec.daemon ? 0.08 : this.dark ? 0.35 : 0.1) + m.glow * 0.9; }
    }
    this.stepTraffic(now);
    const all = [...this.bots.values(), ...this.transient];
    for (const b of all) {
      const sel = b.spec.name === this.selected;
      if (b.anim) {
        const a = b.anim;
        const k = Math.min(1, Math.max(0, (now - a.t0) / a.dur));
        const p = a.from.clone().lerp(a.to, a.kind === 'bounce' ? k : ease(k));
        p.y += Math.sin(Math.PI * k) * (a.kind === 'hop' ? 2.2 : a.kind === 'back' ? 1.2 : 0.8);
        b.group.position.copy(p);
        if (k >= 1) { b.anim = undefined; a.done?.(); }
      } else if (this.motion) {
        b.group.position.y = (sel ? 0.35 + Math.abs(Math.sin(now / 260)) * 0.25 : Math.abs(Math.sin(now / 700 + b.home.x)) * 0.06);
      } else b.group.position.y = sel ? 0.35 : 0;
      b.group.rotation.y = sel && this.motion ? Math.sin(now / 500) * 0.25 : 0;
    }
    const sb = this.selected ? this.bots.get(this.selected) : null;
    this.ring.visible = !!sb;
    if (sb) { this.ring.position.set(sb.group.position.x, 0.04, sb.group.position.z); this.ring.scale.setScalar(1 + (this.motion ? Math.sin(now / 300) * 0.08 : 0)); }
    if (this.motion) { this.dust.rotation.y = Math.sin(now / 12000) * 0.05; this.dust.position.y = Math.sin(now / 5000) * 0.3; }

    this.renderer.render(this.scene, this.camera);
    this.placeLabels();
  }

  /** Moves every overlay label to its anchor. */
  private placeLabels() {
    if (!this.overlay) return;
    for (const el of this.overlay.querySelectorAll<HTMLElement>('[data-anchor]')) {
      const [kind, ...rest] = el.dataset.anchor!.split(':');
      const p = this.anchor(kind, rest.join(':'));
      if (!p) { el.style.visibility = 'hidden'; continue; }
      el.style.visibility = '';
      el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, ${el.dataset.align === 'top' ? '0' : '-100%'})`;
    }
  }
}
