import * as THREE from 'three';
import { CENTER, PLAN_SIZE, PLAN_CUT, FOOT } from '../constants.js';

/* ------------------------------------------------------------------ *
 * 1. Plan bake (render target technique)
 *    Render the real model from above, cut at PLAN_CUT metres, writing
 *    height + facing into a float RT. A second pass runs a dilated Sobel
 *    over it and produces drafting-style ink: outlines for furniture and
 *    openings plus solid poché where the cut passes through walls.
 *    The result is a texture sampled by the paper shader.
 * ------------------------------------------------------------------ */
const GEO_VERT = /* glsl */ `
varying vec3 vWPos;
void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const GEO_FRAG = /* glsl */ `
varying vec3 vWPos;
uniform float uCut;
void main(){
  if (vWPos.y > uCut) discard;
  vec3 fn = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
  bool inFoot = vWPos.x > ${FOOT.minX.toFixed(2)} && vWPos.x < ${FOOT.maxX.toFixed(2)} && vWPos.z > ${FOOT.minZ.toFixed(2)} && vWPos.z < ${FOOT.maxZ.toFixed(2)};
  if (abs(fn.y) > 0.85 && vWPos.y < 0.15 && !inFoot) discard;
  gl_FragColor = vec4(vWPos.y / 8.0, gl_FrontFacing ? 1.0 : 0.0, 0.0, 1.0);
}`;
const INK_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const INK_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tGeo;
uniform vec2 uPx;
float H(vec2 uv){ vec4 s = texture2D(tGeo, uv); return s.a > 0.5 ? s.r : -0.4; }
float sobel(vec2 uv){
  float a = H(uv + uPx * vec2(-1.,-1.)), b = H(uv + uPx * vec2(0.,-1.)), c = H(uv + uPx * vec2(1.,-1.));
  float d = H(uv + uPx * vec2(-1., 0.)),                                   f = H(uv + uPx * vec2(1., 0.));
  float g = H(uv + uPx * vec2(-1., 1.)), h = H(uv + uPx * vec2(0., 1.)), i = H(uv + uPx * vec2(1., 1.));
  float gx = (c + 2.*f + i) - (a + 2.*d + g);
  float gy = (g + 2.*h + i) - (a + 2.*b + c);
  return length(vec2(gx, gy));
}
void main(){
  float e = 0.0;
  for (int k = 0; k < 5; k++) {
    vec2 o = k == 0 ? vec2(0.) : k == 1 ? vec2(1.,0.) : k == 2 ? vec2(-1.,0.) : k == 3 ? vec2(0.,1.) : vec2(0.,-1.);
    e = max(e, sobel(vUv + o * uPx * 1.0));
  }
  float edge = smoothstep(0.006, 0.02, e);
  vec4 g = texture2D(tGeo, vUv);
  float poche = (g.a > 0.5 && g.g < 0.5) ? 0.92 : 0.0;
  gl_FragColor = vec4(0.0, 0.0, 0.0, max(edge * 0.95, poche));
}`;

export function bakePlan(renderer, house, res = 2048) {
  const half = PLAN_SIZE / 2;
  const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 80);
  cam.position.set(CENTER.x, 40, CENTER.y);
  cam.up.set(0, 0, -1);
  cam.lookAt(CENTER.x, 0, CENTER.y);
  cam.updateMatrixWorld(true);

  const geoRT = new THREE.WebGLRenderTarget(res, res, { type: THREE.HalfFloatType, depthBuffer: true });
  const inkRT = new THREE.WebGLRenderTarget(res, res, { type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  inkRT.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const geoMat = new THREE.ShaderMaterial({ vertexShader: GEO_VERT, fragmentShader: GEO_FRAG, side: THREE.DoubleSide, uniforms: { uCut: { value: PLAN_CUT } } });
  const prev = { rt: renderer.getRenderTarget(), clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), ac: renderer.autoClear };

  const hidden = [];
  house.root.traverse((o) => { if (o.isMesh && o.visible) { const g = (o.parent?.name || '').replace(/_/g, ' '); if (/deciduous|canopy|Far woodland/.test(g) || /Glass/.test(o.material?.name || '')) { hidden.push(o); o.visible = false; } } });
  house.trees.forEach(({ pivot }) => { if (!pivot.visible) { pivot.visible = false; } });

  const parent = house.root.parent;
  const scene = new THREE.Scene();
  scene.add(house.root);
  scene.overrideMaterial = geoMat;
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(geoRT);
  renderer.clear();
  renderer.render(scene, cam);

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: INK_VERT, fragmentShader: INK_FRAG,
    uniforms: { tGeo: { value: geoRT.texture }, uPx: { value: new THREE.Vector2(1 / res, 1 / res) } },
    depthTest: false, depthWrite: false,
  }));
  const qs = new THREE.Scene(); qs.add(quad);
  renderer.setRenderTarget(inkRT);
  renderer.clear();
  renderer.render(qs, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));

  // restore
  scene.overrideMaterial = null;
  scene.remove(house.root);
  parent?.add(house.root);
  hidden.forEach((o) => (o.visible = true));
  renderer.setRenderTarget(prev.rt);
  renderer.setClearColor(prev.clear, prev.alpha);

  geoRT.dispose(); geoMat.dispose(); quad.geometry.dispose(); quad.material.dispose();
  return inkRT.texture;
}

/* ------------------------------------------------------------------ *
 * 2. Annotation layer (Canvas2D): axes, dimensions, labels, title block
 * ------------------------------------------------------------------ */
export function makeAnnotations(res = 2048) {
  const c = document.createElement('canvas');
  c.width = c.height = res;
  const g = c.getContext('2d');
  const k = res / PLAN_SIZE;                       // px per metre
  const X = (x) => (x - CENTER.x + PLAN_SIZE / 2) * k;
  const Z = (z) => (z - CENTER.y + PLAN_SIZE / 2) * k;

  const graphite = '#2a2622', red = '#a8503c', faint = 'rgba(42,38,34,0.45)';
  const serif = '"Cormorant Garamond", Georgia, serif';
  const sans = '"Inter", system-ui, sans-serif';

  const x0 = -4.2, x1 = 8.2, z0 = -11.8, z1 = 0.2;

  // axis centre-lines (dash-dot) + bubbles
  g.strokeStyle = faint; g.lineWidth = 1.5; g.setLineDash([22, 6, 3, 6]);
  const colsX = [x0, 3.9, x1], rowsZ = [z0, -6.8, z1];
  colsX.forEach((x) => { g.beginPath(); g.moveTo(X(x), Z(z0) - 1.0 * k); g.lineTo(X(x), Z(z1) + 0.7 * k); g.stroke(); });
  rowsZ.forEach((z) => { g.beginPath(); g.moveTo(X(x0) - 1.0 * k, Z(z)); g.lineTo(X(x1) + 1.0 * k, Z(z)); g.stroke(); });
  g.setLineDash([]);
  g.font = `600 ${0.42 * k}px ${sans}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = graphite; g.lineWidth = 2; g.strokeStyle = graphite;
  const bubble = (px, py, t) => { g.beginPath(); g.arc(px, py, 0.34 * k, 0, 7); g.stroke(); g.fillText(t, px, py + 1); };
  colsX.forEach((x, i) => bubble(X(x), Z(z0) - 1.35 * k, 'ABC'[i]));
  rowsZ.forEach((z, i) => bubble(X(x0) - 1.35 * k, Z(z), String(i + 1)));

  // dimension strings
  const tick = (px, py, a) => { g.save(); g.translate(px, py); g.rotate(a); g.beginPath(); g.moveTo(-0.14 * k, 0.14 * k); g.lineTo(0.14 * k, -0.14 * k); g.stroke(); g.restore(); };
  g.strokeStyle = red; g.fillStyle = red; g.lineWidth = 2;
  // bottom
  let py = Z(z1) + 0.9 * k;
  g.beginPath(); g.moveTo(X(x0), py); g.lineTo(X(x1), py); g.stroke(); tick(X(x0), py, 0); tick(X(x1), py, 0);
  g.font = `500 ${0.36 * k}px ${sans}`; g.textAlign = 'center'; g.textBaseline = 'bottom';
  g.fillText('12 400', X((x0 + x1) / 2), py - 0.1 * k);
  // right
  let px = X(x1) + 1.0 * k;
  g.beginPath(); g.moveTo(px, Z(z0)); g.lineTo(px, Z(z1)); g.stroke(); tick(px, Z(z0), 0); tick(px, Z(z1), 0);
  g.save(); g.translate(px + 0.1 * k, Z((z0 + z1) / 2)); g.rotate(-Math.PI / 2); g.textBaseline = 'bottom'; g.fillText('12 000', 0, 0); g.restore();

  // room labels
  g.fillStyle = graphite; g.textBaseline = 'middle'; g.textAlign = 'center';
  g.font = `italic 500 ${0.55 * k}px ${serif}`;
  g.fillText('Living', X(-0.6), Z(-2.7));
  g.fillText('Kitchen', X(-0.6), Z(-8.35));
  g.fillText('Bath', X(6.4), Z(-11.0));
  g.fillText('Stair', X(5.6), Z(-3.0));
  g.font = `400 ${0.28 * k}px ${sans}`; g.fillStyle = faint;
  g.fillText('+3.30  MEZZANINE ABOVE', X(-0.4), Z(-10.9));

  // north arrow
  const nx = X(x0) - 2.4 * k, ny = Z(z0) - 0.2 * k;
  g.strokeStyle = graphite; g.fillStyle = graphite; g.lineWidth = 2.5;
  g.beginPath(); g.arc(nx, ny, 0.55 * k, 0, 7); g.stroke();
  g.beginPath(); g.moveTo(nx, ny - 0.8 * k); g.lineTo(nx - 0.28 * k, ny + 0.25 * k); g.lineTo(nx, ny + 0.05 * k); g.lineTo(nx + 0.28 * k, ny + 0.25 * k); g.closePath(); g.fill();
  g.font = `600 ${0.3 * k}px ${sans}`; g.textBaseline = 'bottom'; g.fillText('N', nx, ny - 0.9 * k);

  // scale bar
  const sx = X(x0), sy = Z(z1) + 1.9 * k;
  g.lineWidth = 2; g.strokeStyle = graphite;
  for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#fff' : graphite; g.fillRect(sx + i * k, sy, k, 0.14 * k); g.strokeRect(sx + i * k, sy, k, 0.14 * k); }
  g.fillStyle = graphite; g.font = `400 ${0.26 * k}px ${sans}`; g.textAlign = 'left'; g.textBaseline = 'top';
  g.fillText('0', sx - 3, sy + 0.2 * k); g.fillText('4 m', sx + 4 * k - 12, sy + 0.2 * k);

  // title block
  const tx = X(x1) - 5.2 * k, ty = Z(z1) + 1.7 * k;
  g.lineWidth = 2; g.strokeStyle = graphite; g.strokeRect(tx, ty, 5.2 * k, 1.5 * k);
  g.beginPath(); g.moveTo(tx, ty + 0.8 * k); g.lineTo(tx + 5.2 * k, ty + 0.8 * k); g.stroke();
  g.fillStyle = graphite; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.font = `600 ${0.36 * k}px ${serif}`; g.fillText('Royal ATELIER', tx + 0.2 * k, ty + 0.4 * k);
  g.font = `400 ${0.24 * k}px ${sans}`; g.fillText('GROUND FLOOR PLAN  ·  1:50  ·  A-101  ·  REV C', tx + 0.2 * k, ty + 1.15 * k);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* ------------------------------------------------------------------ *
 * 3. Paper: one unlit plane. Draws procedural drafting paper, the plan
 *    ink and annotations with a plotter-style reveal, then dissolves in a
 *    radial hole so the real site shows through.
 * ------------------------------------------------------------------ */
const PAPER_VERT = /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const PAPER_FRAG = /* glsl */ `
varying vec3 vW;
uniform sampler2D tPlan, tAnn;
uniform vec2 uCenter;
uniform float uDraw, uPlanFade, uHole, uSize;
uniform vec3 uPaper, uInk;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float gridLine(vec2 q, float step_, float fw){
  vec2 f = abs(fract(q / step_ + 0.5) - 0.5) * step_;
  float w = fw * 1.1;
  return 1.0 - smoothstep(0.0, w, min(f.x, f.y));
}
void main(){
  vec2 q = vW.xz;
  float d = distance(q, uCenter);
  float n = vn(q * 0.35);
  float a = max(smoothstep(uHole, uHole + 1.5, d + (n - 0.5) * 5.0 * smoothstep(0.0, 6.0, uHole)), step(uHole, 0.001));
  if (a < 0.01) discard;

  float fib = vn(q * 37.0) * 0.5 + vn(q * 91.0 + 7.0) * 0.5;
  vec3 col = uPaper * (0.955 + 0.07 * fib);
  col *= 1.0 - smoothstep(10.0, 70.0, d) * 0.14;

  float fw = fwidth(q.x) + 1e-5;
  float calm = clamp(0.18 / fw, 0.0, 1.0);
  float g1 = gridLine(q, 1.0, fw) * 0.055 * calm;
  float g5 = gridLine(q, 5.0, fw) * 0.10 * clamp(0.6 / fw, 0.0, 1.0);
  col = mix(col, vec3(0.30, 0.42, 0.55), clamp(g1 + g5, 0.0, 0.5));

  vec2 uv = vec2((q.x - uCenter.x) / uSize + 0.5, 0.5 - (q.y - uCenter.y) / uSize);
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float order = uv.x * 0.5 + (1.0 - uv.y) * 0.5 + (vn(uv * 18.0) - 0.5) * 0.05;
  float lim = uDraw * 1.25;
  float visP = smoothstep(order - 0.05, order, lim);
  float visA = smoothstep(order + 0.10 - 0.05, order + 0.10, lim);
  float planA = texture2D(tPlan, uv).a * inside * visP * uPlanFade;
  vec4 an = texture2D(tAnn, uv);
  float annA = an.a * inside * visA * uPlanFade;
  col = mix(col, uInk, clamp(planA, 0.0, 1.0));
  col = mix(col, an.rgb, clamp(annA, 0.0, 1.0));

  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Blueprint {
  constructor(planTex, annTex) {
    this.group = new THREE.Group();
    this.uniforms = {
      tPlan: { value: planTex }, tAnn: { value: annTex },
      uCenter: { value: new THREE.Vector2(CENTER.x, CENTER.y) },
      uDraw: { value: 0 }, uPlanFade: { value: 1 }, uHole: { value: 0 }, uSize: { value: PLAN_SIZE },
      uPaper: { value: new THREE.Color('#e9e4d8') }, uInk: { value: new THREE.Color('#25211d') },
    };
    this.paper = new THREE.Mesh(
      new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({ vertexShader: PAPER_VERT, fragmentShader: PAPER_FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false })
    );
    this.paper.position.set(CENTER.x, 0.03, CENTER.y);
    this.paper.renderOrder = -2;

    // receives soft tool shadows only
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.26 }));
    this.shadow.position.set(CENTER.x, 0.04, CENTER.y);
    this.shadow.receiveShadow = true;
    this.shadow.renderOrder = -1;
    this.group.add(this.paper, this.shadow);
  }

  update(S) {
    const u = this.uniforms;
    u.uDraw.value = S.draw;
    u.uPlanFade.value = S.planFade;
    u.uHole.value = S.hole;
    this.shadow.visible = S.tools < 0.999 && S.hole < 1;
  }

  dispose() {
    this.paper.geometry.dispose(); this.paper.material.dispose();
    this.shadow.geometry.dispose(); this.shadow.material.dispose();
    this.uniforms.tPlan.value.dispose(); this.uniforms.tAnn.value.dispose();
  }
}
