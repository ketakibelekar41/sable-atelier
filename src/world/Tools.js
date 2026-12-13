import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CENTER } from '../constants.js';

const PAPER_Y = 0.035; // props rest just above the drafting sheet (sheet is at y = 0.03)

/**
 * Drafting-desk props loaded from GLB. Each prop is oriented, uniformly scaled to a
 * target size in scene metres, then dropped so its lowest point rests on the paper.
 *   rot    : Euler (radians) applied first, to lay the model flat
 *   length : longest dimension after rotation, in scene metres
 *   pos    : [x, z] on the sheet (relative to the plan centre)
 *   rotY   : yaw on the sheet,  dir : direction it slides off when the walls start to rise
 */
const SPEC = [
  { name: 'pencil',  url: 'models/tools/pencil.glb',  rot: [0, 0, -Math.PI / 2], length: 9.0,  pos: [-11.5, 7.2],  rotY: -0.18,             dir: [-1, 0, 0.3] },
  { name: 'rule',    url: 'models/tools/ruler.glb',   rot: [0, 0, 0],            length: 14.0, pos: [12.6, 0.8],   rotY: Math.PI / 2 + 0.08, dir: [1, 0, 0.2] },
  { name: 'compass', url: 'models/tools/compass.glb', rot: [-Math.PI / 2, 0, 0], length: 9.5,  pos: [11.4, -7.2],  rotY: 2.4,               dir: [1, 0, -0.7] },
  { name: 'eraser',  url: 'models/tools/eraser.glb',  rot: [0, 0, 0],            length: 3.4,  pos: [-12.2, -4.2], rotY: 0.5,               dir: [-1, 0, -0.6] },
];

/** Hover motion per tool: lift (m), slide along its exit direction (m), yaw / roll (rad) at full hover. */
const HOVER = {
  pencil:  { lift: 0.55, slide: 0.9, yaw: 0.16,  roll: 0.0 },
  rule:    { lift: 0.25, slide: 1.1, yaw: -0.05, roll: 0.0 },
  compass: { lift: 0.6,  slide: 0.6, yaw: 0.22,  roll: 0.0 },
  eraser:  { lift: 0.5,  slide: 0.5, yaw: 0.35,  roll: 0.25 },
};

export class Tools {
  /** Async factory: loads and normalises every prop before the scene is shown. */
  static async create(onProgress) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    let done = 0;
    const props = await Promise.all(SPEC.map(async (s) => {
      const gltf = await loader.loadAsync(s.url);
      onProgress?.(++done / SPEC.length);
      return Tools._normalise(gltf.scene, s);
    }));
    return new Tools(props);
  }

  static _normalise(model, s) {
    const holder = new THREE.Group();
    holder.add(model);
    holder.rotation.set(...s.rot);
    holder.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(holder).getSize(new THREE.Vector3());
    holder.scale.setScalar(s.length / Math.max(size.x, size.y, size.z));
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    const c = box.getCenter(new THREE.Vector3());
    holder.position.set(-c.x, PAPER_Y - box.min.y, -c.z); // centre on x/z, rest on the paper
    const wrap = new THREE.Group();
    wrap.add(holder);
    model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = true; } });
    return { spec: s, obj: wrap };
  }

  constructor(props) {
    this.group = new THREE.Group();
    this.items = [];
    const cx = CENTER.x, cz = CENTER.y;
    for (const { spec, obj } of props) {
      obj.position.set(cx + spec.pos[0], 0, cz + spec.pos[1]);
      obj.rotation.y = spec.rotY;
      this.group.add(obj);
      this.items.push({ obj, spec, home: obj.position.clone(), rot: spec.rotY, dir: new THREE.Vector3(...spec.dir).normalize(), hov: HOVER[spec.name], h: 0, v: 0 });
    this.hovered = -1;
    this._t = 0;
    }

    this.light = new THREE.DirectionalLight('#fff4e4', 2.4);
    this.light.position.set(cx + 14, 38, cz + 10);
    this.light.target.position.set(cx, 0, cz);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(1536, 1536);
    const sc = this.light.shadow.camera;
    sc.left = -26; sc.right = 26; sc.top = 22; sc.bottom = -22; sc.near = 5; sc.far = 90;
    this.light.shadow.bias = -0.0004;
    this.light.shadow.radius = 4;
    this.group.add(this.light, this.light.target);
  }

  /** Raycast the props; returns the index of the nearest one under the ray, or -1. */
  pick(raycaster) {
    this.hovered = -1;
    if (!this.group.visible) return -1;
    let best = Infinity;
    this.items.forEach((it, i) => {
      // test against the REST pose, so a prop that slides away from the cursor does not lose its hover (no flicker)
      const p = it.obj.position.clone(), ry = it.obj.rotation.y, rz = it.obj.rotation.z;
      it.obj.position.copy(it.home); it.obj.rotation.y = it.rot; it.obj.rotation.z = 0;
      it.obj.updateMatrixWorld(true);
      const hit = raycaster.intersectObject(it.obj, true)[0];
      it.obj.position.copy(p); it.obj.rotation.y = ry; it.obj.rotation.z = rz;
      it.obj.updateMatrixWorld(true);
      if (hit && hit.distance < best) { best = hit.distance; this.hovered = i; }
    });
    return this.hovered;
  }

  /** Give a prop a little springy kick (click / tap). */
  poke(i) { if (this.items[i]) this.items[i].v += 7; }

  update(S, t) {
    const k = S.tools;
    const dt = Math.min(0.05, Math.max(0, t - this._t)); this._t = t;
    this.group.visible = k < 0.999;
    this.light.visible = S.sun > 0.001;
    this.light.intensity = 2.4 * S.sun;
    this.light.castShadow = S.sun > 0.01;
    for (const it of this.items) {
      const e = k * k;
      it.obj.position.copy(it.home).addScaledVector(it.dir, e * 34);
      it.obj.position.y = it.home.y + e * 9;
      it.obj.rotation.y = it.rot + k * 0.9 * Math.sign(it.dir.x);
      it.obj.rotation.z = k * 0.5 * Math.sign(it.dir.x);
      // hover: damped spring (slight overshoot) so the prop feels like it is nudged by hand
      const live = k < 0.02 ? 1 : 0;
      const target = (this.hovered === this.items.indexOf(it) ? 1 : 0) * live;
      it.v += (160 * (target - it.h) - 14 * it.v) * dt;
      it.h += it.v * dt;
      const hv = it.h * (1 - Math.min(1, k * 10));
      if (it.hov && Math.abs(hv) > 1e-4) {
        it.obj.position.addScaledVector(it.dir, hv * it.hov.slide);
        it.obj.position.y += hv * it.hov.lift;
        it.obj.rotation.y += hv * it.hov.yaw;
        it.obj.rotation.z += hv * it.hov.roll;
      }
    }
    // idle micro-motion so the desk feels alive before the first scroll
    this.items[0].obj.rotation.y += Math.sin(t * 0.6) * 0.004 * (1 - k);
  }

  dispose() {
    this.group.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      for (const m of [].concat(o.material)) {
        for (const key of Object.keys(m)) if (m[key]?.isTexture) m[key].dispose();
        m.dispose();
      }
    });
    this.light.shadow.map?.dispose();
  }
}
