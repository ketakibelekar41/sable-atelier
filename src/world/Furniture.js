import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { patchMaterial } from '../shaders/patch.js';

/**
 * Furniture for the stair hall (and one lounger on the lawn), loaded from GLB.
 *   fit    : [axis, metres]  scale so the model's bbox along that axis ('x' | 'y' | 'z') equals this
 *   pos    : [x, z]          floor position (scene metres)
 *   y      : floor height (default 0); for anchor 'top' it is the ceiling height the model hangs from
 *   rotY   : yaw in radians
 *   anchor : 'floor' (default) rests the lowest point on y, 'top' hangs the highest point from y
 *   glow   : material name -> emissive colour (lamp shades), switched on with the house lights
 */
const SPEC = [
  { name: 'lamp',     url: 'models/furniture/floorLamp.glb',   fit: ['y', 1.65], pos: [7.65, -0.4],  rotY: 0, glow: { 'White.004': '#ffc880' } },
  { name: 'pendants', url: 'models/furniture/pendants.glb',    fit: ['y', 2.8],  pos: [6.55, -3.0],  y: 6.55, anchor: 'top', rotY: 0, glow: { 'Light.003': '#ffd29a' } },
  // ---- upstairs room at the top of the stairs (floor y = 3.59, ceiling 6.6; x 4.1-7.9, z -11.9..-6.9) ----
  { name: 'rugUp',      url: 'models/furniture/rug.glb',       fit: ['x', 3.0],  pos: [6.15, -9.55], y: 3.592, rotY: 0, noBlob: true, tint: 2.1 },   // area rug under the seating group
  { name: 'sofaUp',     url: 'models/furniture/sofa.glb',      fit: ['x', 1.8],  pos: [7.3, -9.3],   y: 3.59, rotY: -Math.PI / 2 - 0.12, shade: { min: 0.5, h: 0.85 }, blobK: 1.0 },
  { name: 'armchairUp', url: 'models/furniture/armchair.glb',  fit: ['y', 0.92], pos: [5.45, -10.3], y: 3.59, rotY: 1.13 },
  { name: 'lampUp',     url: 'models/furniture/floorLamp.glb', fit: ['y', 1.65], pos: [7.5, -10.75], y: 3.59, rotY: 0, glow: { 'White.004': '#ffc880' } },
  { name: 'shelfUp',    url: 'models/furniture/shelf.glb',     fit: ['y', 2.75], pos: [5.7, -11.55], y: 3.59, rotY: 0, shade: { min: 0.45, h: 2.75, top: 0.2 }, blobK: 1.0 },
  { name: 'plantUp',    url: 'models/furniture/plant.glb',     fit: ['y', 1.6],  pos: [7.35, -11.3], y: 3.59, rotY: 2.0 },
  { name: 'pendantsUp', url: 'models/furniture/pendants.glb',  fit: ['y', 1.3],  pos: [6.3, -9.6],   y: 6.55, anchor: 'top', rotY: 0.4, glow: { 'Light.003': '#ffd29a' } },
  // ---- living-room coffee table (top y ~0.36; brass cups sit at x -0.28..0.10, z -3.7): a small stack of real books ----
  { name: 'books',    url: 'models/furniture/books.glb',       fit: ['x', 0.285], pos: [0.22, -3.71], y: 0.36, rotY: Math.PI / 2, noBlob: true },   // long edge along the table, filling the old book's footprint
  { name: 'lounger',  url: 'models/furniture/Rest_Chairs.glb', fit: ['z', 1.95], pos: [1.3, 4.0],    rotY: Math.PI / 2 - 0.3 },
];

let _blobTex;
function blobTexture() {
  if (_blobTex) return _blobTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  r.addColorStop(0, 'rgba(0,0,0,1)'); r.addColorStop(0.35, 'rgba(0,0,0,0.82)'); r.addColorStop(0.7, 'rgba(0,0,0,0.28)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  _blobTex = new THREE.CanvasTexture(c);
  return _blobTex;
}

export class Furniture {
  static async create(onProgress) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    let done = 0;
    const items = await Promise.all(SPEC.map(async (s) => {
      const gltf = await loader.loadAsync(s.url);
      onProgress?.(++done / SPEC.length);
      return Furniture._normalise(gltf.scene, s);
    }));
    return new Furniture(items);
  }

  static _normalise(model, s) {
    const box0 = new THREE.Box3().setFromObject(model);
    const size = box0.getSize(new THREE.Vector3());
    const ax = { x: size.x, y: size.y, z: size.z }[s.fit[0]];
    const k = s.fit[1] / ax;
    const holder = new THREE.Group();
    holder.add(model);
    holder.scale.setScalar(k);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    const c = box.getCenter(new THREE.Vector3());
    const dy = s.anchor === 'top' ? -box.max.y : -box.min.y;
    holder.position.set(-c.x, dy, -c.z);          // centre on x/z, rest on floor (or hang from top)
    const wrap = new THREE.Group();
    wrap.add(holder);
    // soft contact shadow so floor pieces sit on the ground instead of floating
    let blob = null;
    if (s.anchor !== 'top' && !s.noBlob) {
      const bk = s.blobK ?? 1.45, bw = (box.max.x - box.min.x) * 1.45 * bk / 1.0, bd = (box.max.z - box.min.z) * 1.45 * bk / 1.0;
      blob = new THREE.Mesh(
        new THREE.PlaneGeometry(bw, bd),
        new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      );
      blob.rotation.x = -Math.PI / 2;
      blob.position.y = (s.y ?? 0) > 3 ? 0.05 : 0.012;   // upstairs: sit above the rug pile so the shadows aren't buried
      blob.renderOrder = 1;
      wrap.add(blob);
    }
    wrap.position.set(s.pos[0], s.y ?? 0, s.pos[1]);
    wrap.rotation.y = s.rotY;
    const glows = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      const mats = [].concat(o.material);
      mats.forEach((m, i) => {
        const nm = m.name || '';
        const glow = s.glow && s.glow[nm];
        m.side = THREE.FrontSide;
        m.color.multiplyScalar(0.72 * (s.tint ?? 1));   // sit in the same dark palette as the baked rooms
        if (glow) { m.emissive = new THREE.Color(glow); m.emissiveIntensity = 0; glows.push(m); }
        patchMaterial(m, { furniture: true });
        if (s.shade) {
          // ambient occlusion toward the floor (and a touch under the ceiling): the baked-in studio lighting of the GLB is too flat
          const prev = m.onBeforeCompile, y0 = (s.y ?? 0).toFixed(3), sh0 = s.shade;
          m.onBeforeCompile = (sh) => {
            prev(sh);
            sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
              { float hh = clamp((vWPos.y - ${y0}) / ${sh0.h.toFixed(2)}, 0.0, 1.0);
                float occ = mix(${sh0.min.toFixed(2)}, 1.0, smoothstep(0.0, 0.8, hh)) * (1.0 - ${(sh0.top ?? 0).toFixed(2)} * smoothstep(0.65, 1.0, hh));
                diffuseColor.rgb *= occ; }`);
          };
          m.customProgramCacheKey = () => 'sable-patch-v1-f-shade-' + s.name;
        }
      });
      o.frustumCulled = true;
    });
    return { spec: s, obj: wrap, glows, blob };
  }

  constructor(items) {
    this.group = new THREE.Group();
    this.glows = [];
    this.blobs = [];
    for (const it of items) { this.group.add(it.obj); this.glows.push(...it.glows); if (it.blob) this.blobs.push(it.blob); }

    // Soft interior lighting. Intensities are driven from update(); the light *count* never changes.
    this.hemi = new THREE.HemisphereLight('#ffe9cf', '#6a4a30', 0);
    this.fill = new THREE.DirectionalLight('#ffd8a6', 0);
    this.fill.position.set(2.5, 9, 3);
    this.fill.target.position.set(6.8, 0, -3);
    this.lampLight = new THREE.PointLight('#ffb35e', 0, 7, 1.6);
    this.lampLight.position.set(7.4, 1.5, -0.7);
    this.pendLight = new THREE.PointLight('#ffc27a', 0, 11, 1.4);
    this.pendLight.position.set(6.55, 4.3, -3.0);
    this.lampLight2 = new THREE.PointLight('#ffb35e', 0, 6, 1.6);
    this.lampLight2.position.set(7.2, 5.1, -10.5);
    this.pendLight2 = new THREE.PointLight('#ffc27a', 0, 8, 1.4);
    this.pendLight2.position.set(6.3, 5.6, -9.6);
    this.group.add(this.hemi, this.fill, this.fill.target, this.lampLight, this.pendLight, this.lampLight2, this.pendLight2);
  }

  update(S) {
    const present = THREE.MathUtils.smoothstep(S.solid, 0.25, 0.9);
    const on = THREE.MathUtils.smoothstep(S.lights, 0, 1);
    this.hemi.intensity = 0.2 * present * (0.55 + 0.45 * on);
    this.fill.intensity = 0.32 * present * (0.5 + 0.5 * on);
    this.lampLight.intensity = 14 * present * on;
    this.pendLight.intensity = 26 * present * on;
    this.lampLight2.intensity = 7 * present * on;
    this.pendLight2.intensity = 9 * present * on;
    for (const m of this.glows) m.emissiveIntensity = 1.4 * on;
    for (const b of this.blobs) b.material.opacity = 0.95 * present;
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
    _blobTex?.dispose(); _blobTex = null;
  }
}
