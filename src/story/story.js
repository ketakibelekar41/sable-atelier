import gsap from 'gsap';
import * as THREE from 'three';

/**
 * The whole film is a pure function of scroll progress p in [0, 1].
 * No tween state is accumulated, so scrubbing forwards, backwards or jumping
 * (chapter links, resize, refresh) always lands on exactly the same frame.
 */
const ease = (name) => gsap.parseEase(name);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const seg = (p, a, b, e = 'power2.inOut') => ease(e)(clamp01((p - a) / (b - a)));

export const CHAPTERS = [
  { id: 'plan', at: 0.0, num: '01', kicker: 'Plan', title: 'Every room begins\nas a line.', body: 'Proportion, threshold and light, set down in graphite before a single wall exists.' },
  { id: 'structure', at: 0.14, num: '02', kicker: 'Structure', title: 'The drawing\nlifts off the page.', body: 'Walls rise from the plan. Openings, mezzanine and stair find their height.' },
  { id: 'matter', at: 0.38, num: '03', kicker: 'Material', title: 'Then, matter.', body: 'Stone, brass and glass resolve out of the ink. The lights come on as the garden grows in.' },
  { id: 'arrival', at: 0.62, num: '04', kicker: 'Arrival', title: 'Step inside.', body: 'A single timber door in a dark facade. Behind it, the house opens up.' },
  { id: 'ascent', at: 0.745, num: '05', kicker: 'Ascent', title: 'Up and in.', body: 'Timber treads and a steel rail lead from the hall to the upper floor.' },
  { id: 'mezzanine', at: 0.84, num: '06', kicker: 'Mezzanine', title: 'Above\nthe room.', body: 'The bedroom looks back over the double-height living space.' },
  { id: 'interior', at: 0.89, num: '07', kicker: 'Interior', title: 'Light, held\nin the room.', body: 'Living, hearth and kitchen share one volume, lit from within.' },
  { id: 'retreat', at: 0.912, num: '08', kicker: 'Retreat', title: 'A quiet corner,\nwith a view.', body: 'An oval stone tub under a halo mirror, and the woods at the window.' },
  { id: 'end', at: 0.972, num: '09', kicker: 'Sable Atelier', title: 'From first line\nto last light.', body: 'Begin with a drawing. We will build the rest together.' },
];

export function stateAt(p) {
  return {
    draw: seg(p, 0.0, 0.115, 'none'),
    tools: seg(p, 0.09, 0.23, 'power2.inOut'),
    sun: 1 - seg(p, 0.12, 0.3, 'none'),
    planFade: 1 - seg(p, 0.125, 0.2, 'none'),
    buildY: -1 + 2.3 * seg(p, 0.09, 0.13, 'none') + 5.9 * seg(p, 0.14, 0.36, 'power1.inOut'),
    solid: seg(p, 0.38, 0.58, 'power1.inOut'),
    hole: 90 * seg(p, 0.44, 0.63, 'power1.inOut'),
    sky: seg(p, 0.46, 0.62, 'none'),
    trees: seg(p, 0.5, 0.68, 'none'),
    horizon: seg(p, 0.5, 0.63, 'none'),
    lights: seg(p, 0.54, 0.7, 'power1.inOut'),
    interior: seg(p, 0.63, 0.68, 'none'),
    door: seg(p, 0.668, 0.702, 'power2.inOut'),   // front door swings open as the dolly closes in
  };
}

/* ---------------------------- camera path ---------------------------- */
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const KEYS = [
  { p: 0.00, pos: V(-1.2, 27, -5.1), tgt: V(-1.2, 0, -5.9), fov: 36 },
  { p: 0.13, pos: V(-1.2, 25, -4.0), tgt: V(-1.2, 0, -6.0), fov: 36 },
  { p: 0.22, pos: V(-5, 17, 10), tgt: V(2, 1.5, -6), fov: 38 },
  { p: 0.34, pos: V(-17, 12.5, 12), tgt: V(2, 3, -6), fov: 40 },
  { p: 0.46, pos: V(-15, 7.5, 18), tgt: V(1, 2.8, -6), fov: 40 },
  { p: 0.58, pos: V(-4.5, 4.4, 19), tgt: V(0.5, 2.8, -6), fov: 36 },
  { p: 0.64, pos: V(9.0, 2.7, 13), tgt: V(5.3, 1.9, -2), fov: 44 },
  { p: 0.675, pos: V(5.5, 1.9, 5.5), tgt: V(5.3, 1.7, -3), fov: 48 },
  { p: 0.71, pos: V(5.3, 1.7, 0.9), tgt: V(5.3, 1.7, -3.5), fov: 58 },
  { p: 0.722, pos: V(5.3, 1.65, 0.0), tgt: V(7.0, 2.2, -3.3), fov: 70 },   // glance right: sofa, armchair, shelf
  { p: 0.74, pos: V(5.3, 1.75, -0.9), tgt: V(5.3, 2.7, -4.5), fov: 64 },    // back to the stairs
  // --- staircase (eye = tread height + 1.65; treads rise 0.69 m per metre, landing at y 3.5) ---
  { p: 0.755, pos: V(5.3, 1.85, -1.6), tgt: V(5.3, 3.2, -6.0), fov: 66 },
  { p: 0.775, pos: V(5.3, 2.5, -2.8), tgt: V(5.3, 4.2, -7.0), fov: 66 },
  { p: 0.795, pos: V(5.3, 3.45, -4.2), tgt: V(5.3, 5.0, -8.0), fov: 65 },
  { p: 0.815, pos: V(5.3, 4.5, -5.7), tgt: V(5.0, 5.0, -9.0), fov: 64 },
  { p: 0.828, pos: V(5.25, 4.95, -6.6), tgt: V(6.7, 4.5, -9.6),  fov: 64 },   // the room opens up: shelf, sofa, lamp
  { p: 0.842, pos: V(5.2, 5.2, -7.7),   tgt: V(6.9, 4.4, -10.0), fov: 64 },
  { p: 0.853, pos: V(4.3, 5.2, -8.5),   tgt: V(1.2, 4.7, -9.4),  fov: 60 },   // turn west to the bedroom
  { p: 0.865, pos: V(1.6, 5.2, -8.6), tgt: V(-0.2, 4.0, -10.4), fov: 58 },
  { p: 0.88, pos: V(0.2, 5.2, -7.6), tgt: V(0.6, 3.0, -2.0), fov: 66 },
  // --- over the rail and down into the living room ---
  { p: 0.89, pos: V(-0.5, 3.2, -4.2), tgt: V(1.5, 1.8, -6.5), fov: 64 },
  { p: 0.903, pos: V(2.2, 1.7, -5.6), tgt: V(4.8, 1.6, -8.2), fov: 64 },
  // --- bathroom ---
  { p: 0.915, pos: V(4.5, 1.7, -8.0), tgt: V(6.8, 1.3, -10.2), fov: 66 },
  { p: 0.932, pos: V(5.6, 1.8, -8.6), tgt: V(8.0, 1.9, -9.0), fov: 62 },
  { p: 0.948, pos: V(4.9, 1.75, -8.1), tgt: V(2.0, 1.5, -8.1), fov: 62 },
  // --- kitchen, then out to the garden through the glass ---
  { p: 0.966, pos: V(3.0, 1.7, -8.0), tgt: V(-0.5, 1.4, -9.5), fov: 62 },
  { p: 1.00, pos: V(0.6, 1.75, -3.6), tgt: V(0.6, 1.9, 6), fov: 56 },
];
const posCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => k.pos), false, 'centripetal');
const tgtCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => k.tgt), false, 'centripetal');

const _pos = new THREE.Vector3(), _tgt = new THREE.Vector3();
const UP_PLAN = new THREE.Vector3(0, 0, -1), UP_WORLD = new THREE.Vector3(0, 1, 0), _up = new THREE.Vector3();
export const cameraAt = (p, aspect) => {
  let i = 0;
  while (i < KEYS.length - 2 && p > KEYS[i + 1].p) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = clamp01((p - a.p) / (b.p - a.p));
  const u = (i + t) / (KEYS.length - 1);
  posCurve.getPoint(u, _pos);
  tgtCurve.getPoint(u, _tgt);
  const fov = THREE.MathUtils.lerp(a.fov, b.fov, t);

  // keep the whole building in frame on portrait / narrow screens (exterior shots only)
  const fit = THREE.MathUtils.lerp(Math.max(1, 0.85 / aspect), 1, seg(p, 0.66, 0.72, 'none'));
  _pos.sub(_tgt).multiplyScalar(fit).add(_tgt);

  _up.copy(UP_PLAN).lerp(UP_WORLD, seg(p, 0.1, 0.26, 'power2.inOut')).normalize();
  return { pos: _pos, tgt: _tgt, fov, up: _up };
};

/** Background colour: drafting paper -> hazy daylight beyond the treeline. */
const PAPER = new THREE.Color('#e7e2d6'), SKY = new THREE.Color('#c3cdd1');
export const backgroundAt = (S, out) => out.copy(PAPER).lerp(SKY, S.sky);
