import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { patchMaterial } from '../shaders/patch.js';

/* Garden planting. Replaces the flat photographic billboard trees with a real 3D model (tropical flowering plant), instanced
   (one draw call each) and placed on the old billboards' ground spots. They grow out of the ground with the same
   stagger as before (S.trees). The arrival corridor in front of the door stays clear. */
// sun comes from (-0.45, *, +0.42): shadows fall toward +x / -z
const SHADOW_DIR = Math.atan2(-0.42, 0.45);
const SHADOW_YAW = -SHADOW_DIR;
let _shTex = null;
function shadowTexture() {
  if (_shTex) return _shTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  _shTex = new THREE.CanvasTexture(c);
  return _shTex;
}
const ease = (t) => 1 - Math.pow(1 - t, 3);
const rnd = (i, s) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };

export class Trees {
  static async create(house) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const [full, lod] = await Promise.all(['tropical', 'tropical-lod'].map((n) => loader.loadAsync(`/models/${n}.glb`)));
    return new Trees(house, full.scene, lod.scene);
  }

  constructor(house, fullScene, lodScene) {
    this.group = new THREE.Group();
    const dead = Trees._prep(fullScene, new THREE.Color(0.9, 0.9, 0.88));   // full detail: the few plants the camera passes close to
    const plant = Trees._prep(lodScene, new THREE.Color(0.9, 0.9, 0.88));   // ~20 % triangles: everything further away

    const box = new THREE.Box3(), sz = new THREE.Vector3();
    this.items = { dead: [], plant: [] };
    house.trees.forEach((t, i) => {
      if (t.blocked) return;
      if (t.pivot.position.y >= 0.5) return;                                          // bare Privet trees are kept as they are
      if (Math.hypot(t.pivot.position.x - 2, t.pivot.position.z + 6) > 21) return;   // far back-woodland stays off: keeps triangle count low
      box.setFromObject(t.pivot); box.getSize(sz);
      const x = t.pivot.position.x, z = t.pivot.position.z, y = t.pivot.position.y;
      if (y < 0.5) {
        // tall billboard -> one big plant standing where the old crown was
        const h = THREE.MathUtils.clamp(sz.y * 0.5, 2.8, 4.4) * (0.9 + 0.2 * rnd(i, 1));
        this.items.dead.push({ x, y, z, s: h / dead.h, yaw: rnd(i, 2) * Math.PI * 2, delay: t.delay });
      } else {
        // raised hedge billboards -> a loose cluster of plants
        for (let k = 0; k < 2; k++) {
          const a = rnd(i * 7 + k, 3) * Math.PI * 2, r = 0.5 + 1.8 * rnd(i * 7 + k, 4);
          const h = 1.1 + 0.8 * rnd(i * 7 + k, 5);
          this.items.plant.push({ x: x + Math.cos(a) * r, y, z: z + Math.sin(a) * r, s: h / plant.h, yaw: rnd(i * 7 + k, 6) * Math.PI * 2, delay: t.delay + k * 0.03 });
        }
      }
    });
    const all = [...this.items.dead, ...this.items.plant].sort((a, b) => Math.hypot(a.x - 5.3, a.z - 3) - Math.hypot(b.x - 5.3, b.z - 3));
    this.items.dead = all.slice(0, 2);       // nearest to the door / dolly path -> full detail
    this.items.plant = all.slice(2, 24);       // rest -> light copy
    this.dead = this._make(dead, this.items.dead);
    this.plant = this._make(plant, this.items.plant);
    // soft ground shadow under every plant, stretched away from the sun (the baked lawn cannot receive real shadows)
    const sh = [...this.items.dead.map((t) => ({ t, w: dead.w })), ...this.items.plant.map((t) => ({ t, w: plant.w }))];
    this.shadows = sh;
    const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2);
    this.shadow = new THREE.InstancedMesh(sg, new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), Math.max(sh.length, 1));
    this.shadow.count = sh.length; this.shadow.frustumCulled = false; this.shadow.renderOrder = 1; this.shadow.visible = false;
    this.shadow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.shadow);
    this._last = -1;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0);
  }

  // geometry re-centred on x/z with its base on y=0; unlit baked-style material like the rest of the scene
  static _prep(scene, tint) {
    scene.updateMatrixWorld(true);
    let mesh = null;
    scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    const b = geo.boundingBox, c = b.getCenter(new THREE.Vector3());
    geo.translate(-c.x, -b.min.y, -c.z);
    geo.computeBoundingBox();
    const map = mesh.material.map;
    if (map) map.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map, color: tint.clone().multiplyScalar(0.8) });
    patchMaterial(mat, { furniture: true });
    // Shade the foliage like the photographic trees: a low sun from the front-left, a darker core and underside, and
    // a cool sky bounce, so the crown reads as volume instead of a flat green cut-out. (Baked scene = no real lights.)
    const H = geo.boundingBox.max.y, prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh) => {
      prev(sh);
      sh.uniforms.uTreeH = { value: H };
      sh.vertexShader = 'varying vec3 vTN; varying float vTY;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        mat3 tm = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          tm = tm * mat3(instanceMatrix);
        #endif
        vTN = normalize(tm * normal);
        vTY = transformed.y;`);
      sh.fragmentShader = 'varying vec3 vTN; varying float vTY; uniform float uTreeH;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 sun = normalize(vec3(-0.45, 0.8, 0.42));
          vec3 n = normalize(vTN);
          if (!gl_FrontFacing) n = -n;
          float hh = clamp(vTY / uTreeH, 0.0, 1.0);
          float lit = clamp(dot(n, sun) * 0.5 + 0.5, 0.0, 1.0);
          float occ = mix(0.38, 1.0, smoothstep(0.02, 0.85, hh));        // dark under the crown, bright on top
          vec3 shade = mix(vec3(0.34, 0.42, 0.40), vec3(1.0, 0.96, 0.84), lit * lit) * occ;   // cool shadow side / warm sun side
          diffuseColor.rgb *= shade * 1.05;
        }`);
    };
    mat.customProgramCacheKey = () => 'sable-patch-v1-f-tree';
    return { geo, mat, h: H, w: Math.max(geo.boundingBox.max.x - geo.boundingBox.min.x, geo.boundingBox.max.z - geo.boundingBox.min.z) };
  }

  _make({ geo, mat }, list) {
    const im = new THREE.InstancedMesh(geo, mat, Math.max(list.length, 1));
    im.count = list.length;
    im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.visible = false;
    this.group.add(im);
    return im;
  }

  update(S) {
    if (S.trees === this._last) return;
    this._last = S.trees;
    this.shadows.forEach(({ t, w }, i) => {
      const k = ease(THREE.MathUtils.clamp((S.trees - t.delay * 0.55) / 0.45, 0, 1));
      const r = w * t.s;                                              // crown diameter
      this._q.setFromAxisAngle(this._up, SHADOW_YAW);
      this._p.set(t.x + Math.cos(SHADOW_DIR) * r * 0.22, t.y + 0.035, t.z + Math.sin(SHADOW_DIR) * r * 0.22);
      this._s.set(Math.max(r * 1.35 * k, 0.0001), 1, Math.max(r * 0.95 * k, 0.0001));
      this.shadow.setMatrixAt(i, this._m.compose(this._p, this._q, this._s));
    });
    this.shadow.instanceMatrix.needsUpdate = true;
    this.shadow.visible = S.trees > 0.001;
    for (const [im, list] of [[this.dead, this.items.dead], [this.plant, this.items.plant]]) {
      let any = false;
      list.forEach((t, i) => {
        const k = ease(THREE.MathUtils.clamp((S.trees - t.delay * 0.55) / 0.45, 0, 1));
        any ||= k > 0.001;
        this._q.setFromAxisAngle(this._up, t.yaw);
        this._p.set(t.x, t.y, t.z);
        this._s.setScalar(Math.max(t.s * k, 0.0001));
        im.setMatrixAt(i, this._m.compose(this._p, this._q, this._s));
      });
      im.instanceMatrix.needsUpdate = true;
      im.visible = any;
    }
  }

  dispose() {
    this.shadow.geometry.dispose(); this.shadow.material.map?.dispose(); this.shadow.material.dispose(); this.shadow.dispose(); _shTex = null;
    for (const im of [this.dead, this.plant]) { im.geometry.dispose(); im.material.map?.dispose(); im.material.dispose(); im.dispose(); }
  }
}
