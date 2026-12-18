import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, U } from '../shaders/patch.js';
import { FOOT } from '../constants.js';

const SKIP_PATCH = /Woodtree|Privet|Treehorizon/;
const LIGHT_NODES = /Cove diffuser|Pendant diffuser|Linen lampshade|Hearth grazing|Illuminated mirror|Frosted downlight|Shelf LED/;

/**
 * Loads the Sable Atelier GLB and prepares it for the scroll story:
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

    this._nudgeProps(scene);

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
      // keep the arrival corridor (south glazing + front door) clear so the dolly never passes through foliage
      const blocked = box.max.x > -3.2 && box.min.x < 8.6 && box.max.z > 0.2 && box.min.z < 22;
      this.trees.push({ pivot, delay: (i * 0.618) % 1, blocked });
    });

    // facade glass: reflect the sky, sun and garden (procedural environment, view-dependent fresnel) instead of a flat tinted pane
    if (this.glass && this.glass.isMeshStandardMaterial) {
      const g = this.glass;
      // clear float glass: the baked material uses roughness-blurred transmission, which reads as frosted, grainy plastic
      g.transmission = 0; g.roughness = 0.02; g.metalness = 0; g.ior = 1.5; g.envMapIntensity = 0;
      g.transparent = true; g.depthWrite = false;
      const prev = g.onBeforeCompile;
      g.onBeforeCompile = (sh, r) => {
        prev?.call(g, sh, r);
        sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `
          {
            vec3 Vv = normalize(vViewPosition);
            vec3 Rw = inverseTransformDirection(reflect(-Vv, normalize(normal)), viewMatrix);
            float ndv = max(dot(normalize(normal), Vv), 0.0);
            float F = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
            float h = Rw.y;
            vec3 sky = mix(vec3(0.80, 0.84, 0.86), vec3(0.46, 0.63, 0.84), smoothstep(0.0, 0.75, h));
            sky += vec3(1.0, 0.95, 0.85) * pow(max(dot(Rw, normalize(vec3(-0.45, 0.8, 0.42))), 0.0), 220.0) * 1.4;
            vec3 ground = mix(vec3(0.16, 0.22, 0.13), vec3(0.04, 0.06, 0.04), smoothstep(0.0, -0.5, h));
            float tree = smoothstep(0.0, 0.03, h) * (1.0 - smoothstep(0.03, 0.14, h));                 // distant treeline band
            vec3 env = mix(ground, sky, smoothstep(-0.03, 0.04, h));
            env = mix(env, vec3(0.20, 0.27, 0.16), tree * 0.55);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, env, clamp(F * 1.1, 0.0, 1.0));
            gl_FragColor.a = clamp(gl_FragColor.a + F * 0.9, 0.0, 1.0);
          }
          #include <dithering_fragment>`);
      };
      g.customProgramCacheKey = () => 'sable-glass-refl-v2';
      g.needsUpdate = true;
    }

    // bedside lamp shades: the shared 'Light' material is pure white; give these two a warm linen-lamp colour of their own
    scene.updateMatrixWorld(true);
    const lampMat = new Map();
    scene.traverse((o) => {
      if (!o.isMesh || !/Surface-005-Light/.test(o.material.name)) return;
      const c = box.setFromObject(o).getCenter(new THREE.Vector3());
      const sz = box.getSize(new THREE.Vector3());
      if (sz.x > 0.4 || sz.y > 0.4 || c.y < 4.3 || c.y > 4.8 || c.z > -10.6 || c.z < -11.3 || c.x < -2.2 || c.x > 1.6) return;
      const src = o.material;
      if (!lampMat.has(src)) {
        const m = src.clone();
        m.emissive.set('#ff9d4a');
        if (src.color) m.color.set('#ffb468');
        lampMat.set(src, m);
        this.materials.add(m);
        this.emissive.push({ mat: m, base: 0.8 * Math.max(src.emissiveIntensity ?? 1, 1) });
      }
      o.material = lampMat.get(src);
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

  /**
   * Small layout fixes on props that are baked into the shared meshes.
   * The baked coffee-table book (x 0.03..0.41, overlapping the brass cups) is buried in the table top; world/Furniture.js places real books instead.
   */
  _nudgeProps(scene) {
    const FIX = [
      { lo: [0.02, 0.355, -3.87], hi: [0.43, 0.44, -3.55], d: [0, -0.16, 0] },
      { lo: [-0.02, 0.34, -3.77], hi: [0.12, 0.47, -3.59], d: [0, -0.22, 0] },   // the cup nearest the books (brass + its baked candle): removed   // sunk into the stone: replaced by the book model (Furniture 'books')
    ];
    const v = new THREE.Vector3(), inv = new THREE.Matrix4();
    scene.traverse((o) => {
      if (!o.isMesh || !/Baked-light|Morax-polished-Brass/.test(o.material?.name || '')) return;
      const pos = o.geometry.attributes.position;
      inv.copy(o.matrixWorld).invert();
      let moved = false;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        for (const f of FIX) {
          if (v.x >= f.lo[0] && v.x <= f.hi[0] && v.y >= f.lo[1] && v.y <= f.hi[1] && v.z >= f.lo[2] && v.z <= f.hi[2]) {
            v.x += f.d[0]; v.y += f.d[1]; v.z += f.d[2];
            v.applyMatrix4(inv);
            pos.setXYZ(i, v.x, v.y, v.z);
            moved = true;
            break;
          }
        }
      }
      if (moved) { pos.needsUpdate = true; o.geometry.computeBoundingSphere(); o.geometry.computeBoundingBox(); }
    });
  }

  /** Called every frame with story state. */
  update(S) {
    // trees grow outwards from the house, staggered
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    for (const { pivot, delay, blocked } of this.trees) {
      if (blocked) { pivot.visible = false; continue; }
      if (this.hideBillboards && pivot.position.y < 0.5) { pivot.visible = false; continue; }   // leafy billboards only; the bare 'Privet' trees (raised, y>0.5) stay   // replaced by 3D models (world/Trees.js)
      const k = ease(THREE.MathUtils.clamp((S.trees - delay * 0.55) / 0.45, 0, 1));
      pivot.visible = k > 0.001;
      pivot.scale.setScalar(Math.max(k, 0.0001));
    }
    for (const m of this.horizon) {
      m.opacity = S.horizon;
      m.visible = S.horizon > 0.001;
    }
    if (this.glass) this.glass.opacity = THREE.MathUtils.lerp(0.20, 0.06, S.interior);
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
