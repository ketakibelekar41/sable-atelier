import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, U } from '../shaders/patch.js';
import { FOOT } from '../constants.js';

const SKIP_PATCH = /Woodtree|Privet|Treehorizon/;
const LIGHT_NODES = /Cove diffuser|Pendant diffuser|Linen lampshade|Hearth grazing|Illuminated mirror|Frosted downlight|Shelf LED/;

/**
 * Loads the Royal Atelier GLB and prepares it for the scroll story:
 *  - baked surfaces become MeshBasicMaterial (their light is already in the texture,
 *    so scene lights must not double-light them)
 *  - every material gets the shared build/ink/materialise patch
 *  - billboard trees are re-parented under ground pivots so they can "grow"
 *  - emissive fixtures are collected so the lights can switch on
 */
export class House {
  constructor() {
    this.root = new THREE.Group();
    this.trees = [];       // { pivot, delay }
    this.horizon = [];     // materials
    this.emissive = [];    // { mat, base }
    this.materials = new Set();
  }

  async load(url, onProgress) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(url, (e) => e.lengthComputable && onProgress?.(e.loaded / e.total));
    const scene = gltf.scene;
    this.root.add(scene);
    scene.updateMatrixWorld(true);

    const swap = new Map();
    const treeMeshes = [];

    scene.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = true;
      const group = (o.parent?.name || '').replace(/_/g, ' ');
      const m = o.material;

      if (!swap.has(m)) {
        let out = m;
        if (m.name.startsWith('Baked-light')) {
          out = new THREE.MeshBasicMaterial({ map: m.emissiveMap || m.map, name: m.name });
          m.dispose();
        }
        if (!SKIP_PATCH.test(m.name)) patchMaterial(out);
        swap.set(m, out);
      }
      o.material = swap.get(m);
      this.materials.add(o.material);
      if (/Glass/.test(o.material.name)) this.glass = o.material;

      if (/Photographed deciduous|Layered photographic canopy/.test(group)) treeMeshes.push(o);
      if (/Far woodland/.test(group)) {
        o.material.transparent = true;
        this.horizon.push(o.material);
      }
      if (LIGHT_NODES.test(group) || /Surface-005-Light|Surface-006-Daybulb/.test(o.material.name)) {
        if (o.material.emissive && !this.emissive.some((e) => e.mat === o.material)) {
          this.emissive.push({ mat: o.material, base: Math.max(o.material.emissiveIntensity ?? 1, 1) });
        }
      }
    });

    // Re-parent billboard trees under pivots at their base so they can scale up from the ground.
    const box = new THREE.Box3();
    treeMeshes.forEach((mesh, i) => {
      box.setFromObject(mesh);
      const pivot = new THREE.Group();
      pivot.position.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
      scene.add(pivot);
      pivot.updateMatrixWorld(true);
      pivot.attach(mesh);
      pivot.visible = false;
      // keep the arrival corridor (south glazing) clear so the dolly never passes through foliage
      const blocked = box.max.x > -3.2 && box.min.x < 3.8 && box.max.z > 0.2 && box.min.z < 22;
      this.trees.push({ pivot, delay: (i * 0.618) % 1, blocked });
    });

    this.emissive.forEach(({ mat }) => { mat.transparent = false; });
    this._buildLines(scene);
    return this;
  }

  /**
   * Architectural line-art: crease/boundary edges of every solid mesh, baked once into
   * ONE merged LineSegments (one draw call). Shares the build-front / dissolve uniforms,
   * so the same geometry that draws the sketch later materialises into the real house.
   */
  _buildLines(scene) {
    scene.updateMatrixWorld(true);
    const parts = [];
    scene.traverse((o) => {
      if (!o.isMesh || SKIP_PATCH.test(o.material.name)) return;
      const e = new THREE.EdgesGeometry(o.geometry, 32);
      e.applyMatrix4(o.matrixWorld);
      parts.push(e);
    });
    const merged = mergeGeometries(parts, false);
    parts.forEach((g) => g.dispose());
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...U },
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `
varying vec3 vW;
uniform float uBuildY, uSolid;
uniform vec3 uInk, uBrass, uOrigin;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
void main(){
  bool inFoot = vW.x > ${FOOT.minX.toFixed(2)} && vW.x < ${FOOT.maxX.toFixed(2)} && vW.z > ${FOOT.minZ.toFixed(2)} && vW.z < ${FOOT.maxZ.toFixed(2)};
  bool inBld = vW.x > ${(FOOT.minX - 0.6).toFixed(2)} && vW.x < ${(FOOT.maxX + 0.6).toFixed(2)} && vW.z > ${(FOOT.minZ - 0.6).toFixed(2)} && vW.z < ${(FOOT.maxZ + 0.6).toFixed(2)};
  if (!inBld || (vW.y < 0.15 && !inFoot)) discard;
  float nz = vn(vW.xz * 1.7 + vW.y * 0.9);
  float clipY = uBuildY + (nz - 0.5) * 0.4;
  if (vW.y > clipY) discard;
  float glow = 1.0 - smoothstep(0.0, 0.22, clipY - vW.y);
  float dist = distance(vW.xz, uOrigin.xz) * 0.045 + vW.y * 0.03 + (nz - 0.5) * 0.25;
  float s = uSolid * 1.15 - dist;
  float a = (1.0 - smoothstep(0.0, 0.14, s)) * 0.95;
  if (a < 0.02) discard;
  vec3 c = mix(uInk, uBrass, clamp(glow * 0.95 + (1.0 - smoothstep(0.0, 0.3, s)) * smoothstep(0.0, 0.05, s), 0.0, 1.0));
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.lines = new THREE.LineSegments(merged, mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 2;
    this.root.add(this.lines);
  }

  /** Called every frame with story state. */
  update(S) {
    // trees grow outwards from the house, staggered
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    for (const { pivot, delay, blocked } of this.trees) {
      if (blocked) { pivot.visible = false; continue; }
      const k = ease(THREE.MathUtils.clamp((S.trees - delay * 0.55) / 0.45, 0, 1));
      pivot.visible = k > 0.001;
      pivot.scale.setScalar(Math.max(k, 0.0001));
    }
    for (const m of this.horizon) {
      m.opacity = S.horizon;
      m.visible = S.horizon > 0.001;
    }
    if (this.glass) this.glass.opacity = THREE.MathUtils.lerp(0.35, 0.1, S.interior);
    const on = THREE.MathUtils.smoothstep(S.lights, 0, 1);
    for (const { mat, base } of this.emissive) {
      mat.emissiveIntensity = THREE.MathUtils.lerp(0.08, base * 2.2, on);
    }
  }

  dispose() {
    this.lines?.geometry.dispose(); this.lines?.material.dispose();
    this.root.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
      }
    });
    this.materials.forEach((m) => {
      for (const k of Object.keys(m)) if (m[k]?.isTexture) m[k].dispose();
      m.dispose();
    });
  }
}
