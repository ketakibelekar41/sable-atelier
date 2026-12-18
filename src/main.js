import * as THREE from 'three';
import gsap from 'gsap';
import Lenis from 'lenis';
import { Engine } from './engine/Engine.js';
import { House } from './world/House.js';
import { Blueprint, bakePlan, makeAnnotations } from './world/Blueprint.js';
import { Tools } from './world/Tools.js';
import { Door } from './world/Door.js';
import { Trees } from './world/Trees.js';
import { Mirror } from './world/Mirror.js';
import { Furniture } from './world/Furniture.js';
import { stateAt, cameraAt, backgroundAt } from './story/story.js';
import { Overlay, Loader } from './ui/Overlay.js';
import { U } from './shaders/patch.js';

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const engine = new Engine(document.getElementById('gl'));
const loader = new Loader();
const lenis = new Lenis({ lerp: reduced ? 1 : 0.085, smoothWheel: true, wheelMultiplier: 0.9 });
gsap.ticker.lagSmoothing(0);
gsap.ticker.add((t) => lenis.raf(t * 1000));

const overlay = new Overlay((p) => {
  const max = document.documentElement.scrollHeight - innerHeight;
  lenis.scrollTo(p * max, { duration: 2.4, easing: (t) => 1 - Math.pow(1 - t, 3) });
});
engine.onTier = (n) => overlay.setTier(n, DEBUG);
overlay.setTier(engine.tier.name, DEBUG);

async function boot() {
  loader.set(0.05);
  await Promise.all([document.fonts?.ready, document.fonts?.load('500 20px "Cormorant Garamond"'), document.fonts?.load('500 20px "Inter"')].filter(Boolean)).catch(() => {});

  const house = new House();
  await house.load('./models/royal-atelier.glb', (f) => loader.set(0.05 + f * 0.8));
  loader.set(0.9);
  engine.scene.add(house.root);

  // One-time render-target bake: real geometry -> drafting-style floor plan
  const plan = bakePlan(engine.renderer, house);
  const blueprint = new Blueprint(plan, makeAnnotations());
  const tools = await Tools.create();
  const furniture = await Furniture.create();
  const door = await Door.create();
  const trees = await Trees.create(house);
  house.hideBillboards = true;
  const mirror = Mirror.create(house);
  engine.scene.add(blueprint.group, tools.group, furniture.group, door.group, trees.group, mirror.group);

  // pre-compile every program (incl. composer) behind the loader to avoid first-scroll hitches
  engine.camera.position.set(2, 27, -5);
  engine.camera.lookAt(2, 0, -6);
  engine.renderer.compile(engine.scene, engine.camera);
  engine.render();

  await loader.done();
  start({ house, blueprint, tools, furniture, door, trees, mirror });
}

function start({ house, blueprint, tools, furniture, door, trees, mirror }) {
  const bg = new THREE.Color();
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  let pointerDirty = true;
  addEventListener('pointermove', (e) => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = (e.clientY / innerHeight) * 2 - 1; pointerDirty = true; }, { passive: true });
  addEventListener('pointerdown', () => { if (tools.hovered >= 0) tools.poke(tools.hovered); }, { passive: true });
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();

  const prog = { target: 0, value: 0 };
  const read = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    prog.target = max > 0 ? THREE.MathUtils.clamp(scrollY / max, 0, 1) : 0;
  };
  lenis.on('scroll', read); read();

  // intro: the drawing plots itself on load, before the first scroll
  const intro = { v: 0 };
  gsap.to(intro, { v: 0.34, duration: reduced ? 0.01 : 3.2, ease: 'power2.out', delay: 0.15 });

  let last = performance.now();
  const right = new THREE.Vector3(), upv = new THREE.Vector3(), fwd = new THREE.Vector3();

  const frame = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    engine.sample(dt * 1000);

    if (DEBUG && window.__p !== undefined) { prog.value = window.__p; }
    else prog.value += (prog.target - prog.value) * (1 - Math.exp(-dt * (reduced ? 60 : 7)));
    const p = prog.value;

    const S = stateAt(p);
    S.draw = Math.max(S.draw, intro.v);

    // shared shader uniforms (every house material reads these)
    U.uBuildY.value = S.buildY;
    U.uSolid.value = S.solid;
    U.uHole.value = S.hole;
    U.uLights.value = S.lights;

    house.update(S);
    blueprint.update(S);
    // hover on the drafting props (only while they still lie on the sheet)
    if (S.tools < 0.02) {
      if (pointerDirty) {
        ndc.set(mouse.x, -mouse.y);
        ray.setFromCamera(ndc, engine.camera);
        const hi = tools.pick(ray);
        document.documentElement.style.cursor = hi >= 0 ? 'pointer' : '';
        pointerDirty = false;
      }
    } else if (tools.hovered >= 0) {
      tools.hovered = -1;
      document.documentElement.style.cursor = '';
    }
    tools.update(S, now / 1000);
    furniture.update(S);
    door.update(S);
    trees.update(S);
    mirror.update(p);
    engine.scene.background = backgroundAt(S, bg);

    // camera: authored spline + eased pointer parallax
    mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-dt * 3));
    mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-dt * 3));
    const cam = cameraAt(p, engine.camera.aspect);
    if (DEBUG && window.__cam) { cam.pos.set(...window.__cam.pos); cam.tgt.set(...window.__cam.tgt); cam.fov = window.__cam.fov || 60; }
    engine.camera.up.copy(cam.up);
    engine.camera.fov = cam.fov;
    engine.camera.updateProjectionMatrix();
    engine.camera.position.copy(cam.pos);
    engine.camera.lookAt(cam.tgt);
    const amp = THREE.MathUtils.lerp(1.2, 0.22, S.interior) * (reduced ? 0 : 1);
    engine.camera.updateMatrixWorld();
    right.setFromMatrixColumn(engine.camera.matrixWorld, 0);
    upv.setFromMatrixColumn(engine.camera.matrixWorld, 1);
    engine.camera.position.addScaledVector(right, mouse.sx * amp).addScaledVector(upv, -mouse.sy * amp * 0.6);
    engine.camera.lookAt(cam.tgt);

    overlay.progress(p);
    engine.render();
    if (DEBUG) window.__info = { cam: engine.camera.position.toArray().map(v=>+v.toFixed(2)), tgt: cam.tgt.toArray().map(v=>+v.toFixed(2)), fov: engine.camera.fov, p, fps: Math.round(1000 / engine.frameMs), calls: engine.renderer.info.render.calls, tris: engine.renderer.info.render.triangles, tier: engine.tier.name };
  };
  gsap.ticker.add(frame);
  if (DEBUG) { window.__house = house; window.__tools = tools; window.__engine = engine; window.__THREE = THREE; }
  window.__ready = true;
  window.addEventListener('pagehide', () => { house.dispose(); blueprint.dispose(); tools.dispose(); furniture.dispose(); door.dispose(); trees.dispose(); mirror.dispose(); engine.dispose(); });
}

boot().catch((e) => { console.error(e); document.getElementById('loader-pct').textContent = 'error'; });
