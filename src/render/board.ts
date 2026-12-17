// The 3D stage: a holographic cluster table. Each node is a glass tower whose CPU column fills with
// pod blocks; zones are islands under their towers. The DOM node cards below are the readable layer;
// this scene only shows it. An orthographic camera tilted about X keeps world x = screen x, so each
// tower stands exactly above its card.
import * as THREE from 'three';

export interface TowerSpec { name: string; zone: string; x: number; width: number; cpu: number; mem: number; tainted: boolean; cordoned: boolean }
export interface BlockSpec { name: string; cpu: number; mem: number; app: string; daemon: boolean }

const BIG_MEM = 65536;
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const bounce = (t: number) => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; };

export function appColor(app: string, dark = true): THREE.Color {
  let h = 0; for (const ch of app) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return new THREE.Color().setHSL((h % 360) / 360, 0.55, dark ? 0.55 : 0.48);
}

interface Tower {
  spec: TowerSpec; group: THREE.Group; glass: THREE.Mesh; edges: THREE.LineSegments; memGlass?: THREE.Mesh;
  blocks: Map<string, { mesh: THREE.Mesh; memMesh?: THREE.Mesh; target: number; memTarget: number; t0: number; from: number; leaving?: number }>;
  ring?: THREE.Mesh; bars?: THREE.Group; shake: number; flash: number; flashColor: THREE.Color; dim: number; dimTarget: number;
}

export class Board {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 4000);
  private towers = new Map<string, Tower>();
  private islands = new Map<string, THREE.Mesh>();
  private root = new THREE.Group();
  private floor: THREE.GridHelper | null = null;
  private dust: THREE.Points;
  private w = 1; private h = 1; private H = 200;
  private maxCpu = 1;
  private dark = true;
  motion = true;
  paused = false;
  frames = 0;
  private ghost: THREE.Mesh;
  private demo: { next: number; i: number } | null = null;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.5 : 2));
    this.scene.add(this.root);
    this.hemi = new THREE.HemisphereLight(0x9fc4ff, 0x10131c, 1.4);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.6);
    this.sun.position.set(-300, 900, 600);
    this.scene.add(this.hemi, this.sun);
    const g = new THREE.BufferGeometry();
    const pts = new Float32Array(240 * 3);
    for (let i = 0; i < pts.length; i += 3) { pts[i] = Math.random() * 2400 - 200; pts[i + 1] = Math.random() * 700; pts[i + 2] = -Math.random() * 600 - 50; }
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    this.dust = new THREE.Points(g, new THREE.PointsMaterial({ size: 2, color: 0x73bcf7, transparent: true, opacity: 0.5, depthWrite: false }));
    this.scene.add(this.dust);
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, depthWrite: false }));
    this.ghost.visible = false;
    this.scene.add(this.ghost);
    this.setTheme(true);
    const loop = (t: number) => { this.tick(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  setTheme(dark: boolean) {
    this.dark = dark;
    this.hemi.color.set(dark ? 0x9fc4ff : 0xffffff); this.hemi.groundColor.set(dark ? 0x10131c : 0xb9c4d6);
    this.hemi.intensity = dark ? 1.3 : 1.9;
    (this.dust.material as THREE.PointsMaterial).color.set(dark ? 0x73bcf7 : 0x8aa4c8);
    (this.dust.material as THREE.PointsMaterial).opacity = dark ? 0.5 : 0.35;
    if (this.floor) { this.root.remove(this.floor); this.floor = null; }
    this.rebuildAll();
  }

  resize(w: number, h: number) {
    this.w = Math.max(1, w); this.h = Math.max(1, h);
    this.renderer.setSize(this.w, this.h, false);
    const cam = this.camera;
    cam.left = -this.w / 2; cam.right = this.w / 2; cam.top = this.h / 2; cam.bottom = -this.h / 2;
    // Tilted about X only, so world x = screen x. Ground (y = 0) sits near the bottom edge,
    // the tallest tower reaches near the top.
    const tilt = 0.38, c = Math.cos(tilt), margin = 34;
    this.H = Math.max(40, (this.h - margin - 18) / c);
    const target = new THREE.Vector3(this.w / 2, (this.h / 2 - margin) / c, 0);
    cam.position.set(this.w / 2, target.y + Math.sin(tilt) * 1500, Math.cos(tilt) * 1500);
    cam.lookAt(target);
    cam.updateProjectionMatrix();
    if (this.towers.size) this.rebuildAll();
  }

  /** Lays out towers. x and width are in CSS pixels of the canvas. */
  layout(specs: TowerSpec[]) {
    this.demo = null;
    for (const [name, t] of this.towers) if (!specs.some((s) => s.name === name)) { this.root.remove(t.group); this.towers.delete(name); }
    this.maxCpu = Math.max(1000, ...specs.map((s) => s.cpu));
    for (const s of specs) {
      const old = this.towers.get(s.name);
      if (old && old.spec.x === s.x && old.spec.width === s.width && old.spec.cpu === s.cpu && old.spec.tainted === s.tainted && old.spec.cordoned === s.cordoned && old.spec.mem === s.mem) continue;
      const blocks = old?.blocks;
      if (old) this.root.remove(old.group);
      this.towers.set(s.name, this.buildTower(s, blocks));
    }
    this.buildIslands(specs);
  }

  private rebuildAll() {
    const specs = [...this.towers.values()].map((t) => t.spec);
    const keep = new Map([...this.towers].map(([k, t]) => [k, t.blocks]));
    for (const t of this.towers.values()) this.root.remove(t.group);
    this.towers.clear();
    for (const s of specs) this.towers.set(s.name, this.buildTower(s, keep.get(s.name)));
    this.buildIslands(specs);
  }

  private buildIslands(specs: TowerSpec[]) {
    for (const m of this.islands.values()) this.root.remove(m);
    this.islands.clear();
    const zones = new Map<string, { x0: number; x1: number; w: number }>();
    for (const s of specs) {
      const z = zones.get(s.zone) ?? { x0: Infinity, x1: -Infinity, w: s.width };
      z.x0 = Math.min(z.x0, s.x - s.width / 2); z.x1 = Math.max(z.x1, s.x + s.width / 2); zones.set(s.zone, z);
    }
    for (const [name, z] of zones) {
      const width = z.x1 - z.x0 + 24, depth = Math.max(70, z.w * 1.2);
      const geo = new THREE.BoxGeometry(width, 10, depth);
      const mat = new THREE.MeshStandardMaterial({ color: this.dark ? 0x172338 : 0xdfe7f2, emissive: this.dark ? 0x0a2a3a : 0x000000, emissiveIntensity: 0.6, roughness: 0.6, metalness: 0.2, transparent: true, opacity: 0.95 });
      const m = new THREE.Mesh(geo, mat);
      m.position.set((z.x0 + z.x1) / 2, -6, 0);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: this.dark ? 0x37a3a3 : 0x5b8fb9, transparent: true, opacity: 0.8 }));
      m.add(edge);
      this.root.add(m); this.islands.set(name, m);
    }
  }

  private buildTower(s: TowerSpec, blocks?: Tower['blocks']): Tower {
    const group = new THREE.Group();
    const tw = Math.min(64, Math.max(26, s.width * 0.42)), depth = tw * 0.8;
    const height = (s.cpu / this.maxCpu) * this.H;
    const glassGeo = new THREE.BoxGeometry(tw, height, depth);
    const glass = new THREE.Mesh(glassGeo, new THREE.MeshStandardMaterial({ color: this.dark ? 0x73bcf7 : 0x6b8db5, transparent: true, opacity: this.dark ? 0.08 : 0.12, depthWrite: false, roughness: 0.2 }));
    glass.position.y = height / 2;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(glassGeo), new THREE.LineBasicMaterial({ color: this.dark ? 0x9fd8ff : 0x2b5a85, transparent: true, opacity: 0.85 }));
    glass.add(edges);
    const base = new THREE.Mesh(new THREE.BoxGeometry(tw + 10, 6, depth + 10), new THREE.MeshStandardMaterial({ color: this.dark ? 0x26344d : 0xb7c5d8, roughness: 0.5 }));
    base.position.y = -1;
    group.add(base, glass);
    let memGlass: THREE.Mesh | undefined;
    if (s.mem < BIG_MEM) {
      const mh = Math.min(this.H, height * 1.0);
      const g2 = new THREE.BoxGeometry(6, mh, depth * 0.6);
      memGlass = new THREE.Mesh(g2, new THREE.MeshStandardMaterial({ color: 0xf0ab00, transparent: true, opacity: 0.12, depthWrite: false }));
      memGlass.position.set(tw / 2 + 7, mh / 2, 0);
      memGlass.add(new THREE.LineSegments(new THREE.EdgesGeometry(g2), new THREE.LineBasicMaterial({ color: 0xf0ab00, transparent: true, opacity: 0.6 })));
      group.add(memGlass);
    }
    let ring: THREE.Mesh | undefined;
    if (s.tainted) {
      ring = new THREE.Mesh(new THREE.TorusGeometry(tw * 0.85, 2.2, 8, 40), new THREE.MeshBasicMaterial({ color: 0xf0ab00, transparent: true, opacity: 0.85 }));
      ring.rotation.x = Math.PI / 2; ring.position.y = 4;
      group.add(ring);
    }
    let bars: THREE.Group | undefined;
    if (s.cordoned) {
      bars = new THREE.Group();
      for (const sgn of [-1, 1]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(tw * 1.5, 5, 3), new THREE.MeshBasicMaterial({ color: 0xee0000 }));
        b.rotation.z = sgn * 0.6; b.position.set(0, Math.min(height, 60) / 2 + 10, depth / 2 + 4);
        bars.add(b);
      }
      group.add(bars);
      (glass.material as THREE.MeshStandardMaterial).opacity = 0.04;
    }
    group.position.set(s.x, 0, 0);
    this.root.add(group);
    const t: Tower = { spec: s, group, glass, edges, memGlass, blocks: new Map(), ring, bars, shake: 0, flash: 0, flashColor: new THREE.Color(), dim: 0, dimTarget: 0 };
    if (blocks) for (const [name, b] of blocks) { t.blocks.set(name, { ...b, mesh: this.blockMesh(t, b.mesh.userData as BlockSpec), memMesh: undefined }); }
    if (blocks) this.restack(t, false);
    return t;
  }

  private blockMesh(t: Tower, b: BlockSpec): THREE.Mesh {
    const tw = Math.min(64, Math.max(26, t.spec.width * 0.42)) - 6, depth = tw * 0.8;
    const h = Math.max(3, (b.cpu / this.maxCpu) * this.H - 2);
    const col = appColor(b.app, this.dark);
    const mat = new THREE.MeshStandardMaterial({ color: b.daemon ? col.clone().multiplyScalar(0.55) : col, emissive: col, emissiveIntensity: this.dark ? (b.daemon ? 0.15 : 0.35) : 0.08, roughness: 0.45, metalness: 0.1, transparent: true, opacity: 1 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(tw, h, depth), mat);
    m.userData = b;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(tw * 0.92, 1.6, depth * 0.92), new THREE.MeshBasicMaterial({ color: b.daemon ? 0x9aa5b5 : 0xffffff, transparent: true, opacity: b.daemon ? 0.5 : 0.7 }));
    cap.position.y = h / 2 - 0.6;
    m.add(cap);
    t.group.add(m);
    if (t.memGlass && b.mem > 0) {
      const mh = Math.max(2, (b.mem / t.spec.mem) * (t.memGlass.geometry as THREE.BoxGeometry).parameters.height - 1);
      const mm = new THREE.Mesh(new THREE.BoxGeometry(5, mh, depth * 0.5), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.3, transparent: true }));
      mm.userData = { h: mh };
      m.userData.memMesh = mm;
      t.group.add(mm);
    }
    return m;
  }

  /** Sets the pods on a node. New ones drop in, missing ones lift away. */
  setBlocks(node: string, list: BlockSpec[], animate = true) {
    const t = this.towers.get(node); if (!t) return;
    const now = performance.now();
    for (const [name, b] of t.blocks) if (!list.some((x) => x.name === name) && b.leaving === undefined) b.leaving = now;
    for (const b of list) {
      if (t.blocks.has(b.name) && t.blocks.get(b.name)!.leaving === undefined) continue;
      const mesh = this.blockMesh(t, b);
      t.blocks.set(b.name, { mesh, target: 0, memTarget: 0, t0: animate && this.motion ? now : -1e9, from: this.H + 80 });
    }
    this.restack(t, animate);
  }

  private restack(t: Tower, animate: boolean) {
    // Order: DaemonSet pods at the bottom, then by arrival.
    let y = 0, my = 0;
    const live = [...t.blocks.values()].filter((b) => b.leaving === undefined)
      .sort((a, b) => Number((b.mesh.userData as BlockSpec).daemon) - Number((a.mesh.userData as BlockSpec).daemon));
    for (const b of live) {
      const h = (b.mesh.geometry as THREE.BoxGeometry).parameters.height;
      b.target = y + h / 2 + 1; y += h + 2;
      const mm = b.mesh.userData.memMesh as THREE.Mesh | undefined;
      if (mm) { b.memTarget = my + mm.userData.h / 2 + 0.5; my += mm.userData.h + 1; }
      if (!animate || !this.motion) { b.mesh.position.y = b.target; if (mm) mm.position.set((t.memGlass!.position.x), b.memTarget, 0); }
    }
  }

  flash(node: string, kind: 'refuse' | 'ok' | 'drain' | 'join') {
    const t = this.towers.get(node); if (!t) return;
    t.flash = 1; t.flashColor.set(kind === 'refuse' ? 0xee0000 : kind === 'drain' ? 0xf0ab00 : kind === 'join' ? 0x37a3a3 : 0x5ec46b);
    if (kind === 'refuse' && this.motion) t.shake = 1;
  }

  dimZone(zone: string, on: boolean) {
    for (const t of this.towers.values()) if (t.spec.zone === zone) t.dimTarget = on ? 1 : 0;
    const isl = this.islands.get(zone); if (isl) (isl.material as THREE.MeshStandardMaterial).opacity = on ? 0.35 : 0.95;
  }

  /** A neutral preview of a pod's size on a node (never says if it is allowed). */
  showGhost(node: string | null, cpu = 0) {
    const t = node ? this.towers.get(node) : null;
    if (!t || !cpu) { this.ghost.visible = false; return; }
    const tw = Math.min(64, Math.max(26, t.spec.width * 0.42)) - 6;
    const used = [...t.blocks.values()].filter((b) => b.leaving === undefined).reduce((s, b) => s + (b.mesh.userData as BlockSpec).cpu, 0);
    const h = Math.max(3, (cpu / this.maxCpu) * this.H - 2);
    this.ghost.scale.set(tw + 4, h, tw * 0.8 + 4);
    this.ghost.position.set(t.spec.x, (used / this.maxCpu) * this.H + h / 2 + 2, 0);
    this.ghost.visible = true;
  }

  /** Title-screen attract loop: a small cluster that fills and empties. */
  startDemo() {
    const n = Math.max(3, Math.min(6, Math.floor(this.w / 170)));
    const gap = this.w / (n + 1);
    this.layout(Array.from({ length: n }, (_, i) => ({ name: `d${i}`, zone: `z${Math.floor(i / 2)}`, x: gap * (i + 1), width: gap * 0.8, cpu: 2000 + (i % 2) * 1000, mem: BIG_MEM, tainted: i === n - 1, cordoned: false })));
    this.demo = { next: 0, i: 0 };
  }

  private demoTick(now: number) {
    const d = this.demo!; if (now < d.next) return;
    d.next = now + (this.motion ? 700 : 2500);
    const apps = ['web', 'api', 'db', 'cache', 'queue', 'cron'];
    const ts = [...this.towers.values()];
    const t = ts[d.i++ % ts.length];
    const live = [...t.blocks.values()].filter((b) => b.leaving === undefined);
    const used = live.reduce((s, b) => s + (b.mesh.userData as BlockSpec).cpu, 0);
    const cpu = [250, 500, 500, 1000][d.i % 4];
    const list = live.map((b) => b.mesh.userData as BlockSpec);
    if (used + cpu > t.spec.cpu) this.setBlocks(t.spec.name, []);
    else this.setBlocks(t.spec.name, [...list, { name: `p${d.i}`, cpu, mem: 0, app: apps[d.i % apps.length], daemon: false }]);
  }

  private tick(now: number) {
    if (document.hidden || this.paused) return;
    this.frames++;
    if (this.demo) this.demoTick(now);
    for (const t of this.towers.values()) {
      for (const [name, b] of t.blocks) {
        const mm = b.mesh.userData.memMesh as THREE.Mesh | undefined;
        if (b.leaving !== undefined) {
          const k = this.motion ? Math.min(1, (now - b.leaving) / 500) : 1;
          b.mesh.position.y += this.motion ? 2.5 : 0;
          (b.mesh.material as THREE.MeshStandardMaterial).opacity = 1 - k;
          if (mm) (mm.material as THREE.MeshStandardMaterial).opacity = 1 - k;
          if (k >= 1) { t.group.remove(b.mesh); if (mm) t.group.remove(mm); t.blocks.delete(name); this.restack(t, true); }
          continue;
        }
        const k = Math.min(1, (now - b.t0) / 520);
        b.mesh.position.y = k >= 1 ? lerp(b.mesh.position.y, b.target, 0.25) : b.from + (b.target - b.from) * bounce(k);
        if (mm) { mm.position.x = t.memGlass!.position.x; mm.position.y = lerp(mm.position.y || b.memTarget, b.memTarget, 0.25); }
      }
      if (t.flash > 0) {
        t.flash = Math.max(0, t.flash - 0.025);
        (t.edges.material as THREE.LineBasicMaterial).color.copy(new THREE.Color(this.dark ? 0x9fd8ff : 0x2b5a85).lerp(t.flashColor, t.flash));
      }
      t.group.position.x = t.spec.x + (t.shake > 0 ? Math.sin(now / 28) * 5 * t.shake : 0);
      if (t.shake > 0) t.shake = Math.max(0, t.shake - 0.03);
      t.dim += (t.dimTarget - t.dim) * 0.06;
      t.group.position.y = -t.dim * 30;
      t.group.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material & { opacity?: number }; if (m && 'opacity' in m && o.userData.baseOpacity === undefined) o.userData.baseOpacity = m.opacity; if (m && o.userData.baseOpacity !== undefined && t.dimTarget + t.dim > 0.001) m.opacity = o.userData.baseOpacity * (1 - t.dim * 0.75); });
      if (t.ring && this.motion) t.ring.rotation.z = now / 1600;
    }
    if (this.motion) { this.dust.rotation.y = Math.sin(now / 9000) * 0.03; this.dust.position.y = Math.sin(now / 4000) * 6; }
    this.renderer.render(this.scene, this.camera);
  }
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
void ease;
