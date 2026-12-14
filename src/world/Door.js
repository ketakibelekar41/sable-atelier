import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { patchMaterial } from '../shaders/patch.js';

/* Front door. Sits in the facade opening (measured clear opening x 4.73–5.87, floor to 2.51, wall z +0.09…-0.10), shut while the
   camera arrives, then swings inward on its west hinge as the dolly approaches, so the fly-in goes through it.
   Opening is driven by S.door (0 shut → 1 open), see story.js. */
const OPEN = { x0: 4.725, x1: 5.875, h: 2.54, t: 0.075, z: -0.015, ang: THREE.MathUtils.degToRad(98) };

export class Door {
  static async create() {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync('/models/door.glb');
    return new Door(gltf.scene);
  }

  constructor(model) {
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const W = OPEN.x1 - OPEN.x0;
    // model -> unit slab centred on origin, then stretched to the doorway (a timber door tolerates a few % of stretch)
    const slab = new THREE.Group();
    slab.add(model);
    model.position.set(-c.x, -c.y, -c.z);
    slab.scale.set(-W / size.x, OPEN.h / size.y, OPEN.t / size.z);   // mirrored in x: lever handle on the free (east) edge, hinge west
    const leaf = new THREE.Group();
    leaf.add(slab);
    leaf.position.set(W / 2, OPEN.h / 2, 0);          // hinge edge at the pivot's origin

    model.traverse((o) => {
      if (!o.isMesh) return;
      const old = o.material;
      // unlit like the rest of the baked facade, tinted to sit in its dark palette
      const m = new THREE.MeshBasicMaterial({ map: old.map || null, color: new THREE.Color(0.58, 0.52, 0.48) });
      if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
      patchMaterial(m, { furniture: true });
      o.material = m;
      old.dispose();
    });

    this.pivot = new THREE.Group();
    this.pivot.add(leaf);
    this.pivot.position.set(OPEN.x0, -0.025, OPEN.z);
    this.group = new THREE.Group();
    this.group.add(this.pivot);
  }

  update(S) {
    this.pivot.rotation.y = (S.door || 0) * OPEN.ang;   // +y turns the free edge from +x toward -z (into the hall)
  }

  dispose() {
    this.group.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      if (o.material.map) o.material.map.dispose();
      o.material.dispose();
    });
  }
}
