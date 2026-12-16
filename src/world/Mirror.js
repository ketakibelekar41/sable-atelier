import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

/* House mirrors: real planar reflections instead of the baked grey-room environment on the glass.
   Two discs (glass diameter ~1.0): the halo mirror on the bathroom back wall and the one in the powder room by the stairs.
   The reflection is rendered only while it is on screen, at half rate, into a small target. */
const R = 0.487;

const SHADER = {
  name: 'MirrorShader',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix; varying vec4 vUv; varying vec2 vL;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vL = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color; uniform sampler2D tDiffuse; varying vec4 vUv; varying vec2 vL;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec3 r = texture2DProj(tDiffuse, vUv).rgb;
      float d = length(vL - 0.5) * 2.0;                                   // 0 centre .. 1 rim
      r = 1.0 - exp(-r * 0.95);                                            // soft-clip: a bright window must not blow the whole disc out to white
      r += vec3(0.020, 0.021, 0.022);                                      // glass never reflects pure black (a little sky/ceiling bounce)
      r *= vec3(0.74, 0.78, 0.80);                                        // silvered glass is never a perfect 100 %
      r *= mix(1.0, 0.62, smoothstep(0.72, 1.0, d));                      // bevel / edge darkening
      float streak = smoothstep(0.10, 0.0, abs((vL.x - vL.y) - 0.12));    // faint polish streak
      r += vec3(0.022, 0.024, 0.026) * streak;
      r = mix(r, r * vec3(1.04, 1.0, 0.94), smoothstep(0.3, 1.0, vL.y));  // warm sconce ring tints the top
      gl_FragColor = vec4(r, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

const SPECS = [
  { c: new THREE.Vector3(6.5, 1.71, -11.745), rotY: 0 },                 // upstairs-side bathroom, back wall, faces +z (halo mirror)
];

// powder-room mirror by the stairs: removed entirely (glass + white light disc)
const REMOVE_AT = new THREE.Vector3(7.75, 1.71, -3.5);

export class Mirror {
  static create(house, size = 512) {
    return new Mirror(house, size);
  }

  constructor(house, size) {
    this.group = new THREE.Group();
    this.items = [];
    const v = new THREE.Vector3();
    house.root.updateMatrixWorld(true);
    house.root.traverse((o) => {
      if (!o.isMesh || !/Morax-mirror-Steel|Surface-005-Light/.test(o.material?.name || '')) return;
      const b = new THREE.Box3().setFromObject(o), sz = b.getSize(new THREE.Vector3());
      if (sz.x < 1.6 && sz.y < 1.6 && sz.z < 1.6 && b.getCenter(v).distanceTo(REMOVE_AT) < 0.2) o.visible = false;
    });
    for (const sp of SPECS) {
      // hide the baked glass (grey environment reflection) at this spot; any light ring behind it stays
      const baked = [];
      house.root.traverse((o) => {
        if (!o.isMesh || !/Morax-mirror-Steel/.test(o.material?.name || '')) return;
        new THREE.Box3().setFromObject(o).getCenter(v);
        if (v.distanceTo(sp.c) < 0.2) baked.push(o);
      });
      const mirror = new Reflector(new THREE.CircleGeometry(R, 64), {
        textureWidth: size, textureHeight: size, clipBias: 0.003, shader: SHADER, multisample: 0,
      });
      mirror.position.copy(sp.c);
      mirror.rotation.y = sp.rotY;
      mirror.visible = false;
      this.group.add(mirror);
      // update each reflection every other frame; the texture simply persists in between
      const orig = mirror.onBeforeRender;
      let n = 0;
      mirror.onBeforeRender = (...a) => { if ((n++ & 1) === 0) orig.apply(mirror, a); };
      this.items.push({ mirror, baked });
    }
  }

  /** p = scroll progress. Visible from the moment the camera is inside; the renderer culls whichever is off-screen. */
  update(p) {
    const on = p > 0.69;
    for (const it of this.items) {
      it.mirror.visible = on;
      for (const o of it.baked) o.visible = !on;
    }
  }

  dispose() {
    for (const { mirror } of this.items) {
      mirror.geometry.dispose();
      mirror.material.dispose();
      mirror.dispose?.();
    }
  }
}
