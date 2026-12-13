import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { U } from '../shaders/patch.js';

/** Quality tiers. The engine starts on a heuristic tier and steps DOWN if frames run long. */
const TIERS = [
  { name: 'low', dpr: 1, bloom: false, bloomScale: 0 },
  { name: 'medium', dpr: 1.5, bloom: true, bloomScale: 0.5 },
  { name: 'high', dpr: 2, bloom: true, bloomScale: 0.75 },
];

function initialTier() {
  const q = new URLSearchParams(location.search).get('q');
  if (q && TIERS.some((t) => t.name === q)) return TIERS.findIndex((t) => t.name === q);
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  if (mobile || cores <= 4) return 1;
  return 2;
}

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#e7e2d6');
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.7;
    pmrem.dispose();

    this.tierIndex = initialTier();
    this.composer = null;
    this.bloom = null;
    this.frameMs = 16;
    this._acc = 0;
    this._n = 0;
    this._lastEval = performance.now();
    this._lock = new URLSearchParams(location.search).has('q');
    this.onTier = null;

    this.setTier(this.tierIndex);
    addEventListener('resize', () => this.resize());
  }

  get tier() { return TIERS[this.tierIndex]; }

  setTier(i) {
    this.tierIndex = i;
    const t = this.tier;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, t.dpr));
    U.uA2C.value = 1;
    if (t.bloom) this._buildComposer(); else this._disposeComposer();
    this.resize();
    this.onTier?.(t.name);
  }

  _buildComposer() {
    this._disposeComposer();
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.32, 0.65, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  _disposeComposer() {
    if (!this.composer) return;
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.composer.passes.forEach((p) => p.dispose?.());
    this.composer = null;
    this.bloom = null;
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
      const s = this.tier.bloomScale;
      this.bloom.resolution.set(w * s, h * s);
    }
  }

  render() {
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }

  /** Adaptive quality: step down a tier if the rolling frame time stays above ~24 ms. */
  sample(dtMs) {
    this._acc += dtMs; this._n++;
    const now = performance.now();
    if (now - this._lastEval < 2500) return;
    this.frameMs = this._acc / this._n;
    this._acc = 0; this._n = 0; this._lastEval = now;
    if (!this._lock && this.frameMs > 24 && this.tierIndex > 0 && document.visibilityState === 'visible') {
      this.setTier(this.tierIndex - 1);
    }
  }

  dispose() {
    this._disposeComposer();
    this.renderer.dispose();
  }
}
