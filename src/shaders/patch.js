/**
 * One shared patch injected into every house material (MeshBasic for baked
 * surfaces, MeshStandard for polished ones). It adds, in a single fragment block:
 *
 *   1. a rising "build front" (height clip with a noisy edge + brass glow)
 *   2. screen-space ink line-art derived from face-normal creases and depth steps
 *   3. a noisy radial "materialise" sweep that cross-fades ink -> real PBR / baked colour
 *   4. a radial site reveal for ground fragments (paper -> grass)
 *   5. grading: dusk exposure + cool tint that warms up as the lights come on
 *
 * All materials share the SAME uniform objects, so the whole house updates with a
 * handful of assignments per frame.
 */
import { Color, Vector2, Vector3 } from 'three';
import { CENTER, FOOT } from '../constants.js';

export const U = {
  uBuildY: { value: -1 },
  uSolid: { value: 0 },
  uHole: { value: 0 },
  uLights: { value: 0 },
  uA2C: { value: 1 },
  uOrigin: { value: new Vector3(2, 0, -6) },
  uCenter: { value: new Vector2(CENTER.x, CENTER.y) },
  uInk: { value: new Color('#27231f') },
  uBrass: { value: new Color('#d3a35c') },
};

const HEAD = /* glsl */ `
varying vec3 vWPos;
uniform float uBuildY, uSolid, uHole, uLights, uA2C;
uniform vec3 uOrigin, uInk, uBrass;
uniform vec2 uCenter;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float n = mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
  // anti-alias: once a noise cell shrinks below ~2 pixels (distance, glancing angles) fade it to its mean, so fine grain never shimmers or reads as film grain
  float cell = max(fwidth(p.x), fwidth(p.y));
  return mix(0.5, n, 1.0 - smoothstep(0.85, 2.2, cell));
}
vec3 grade(vec3 c){
  float e = mix(0.95, 1.5, uLights);
#ifdef SABLE_FURNITURE
  e = mix(0.9, 1.08, uLights);   // furniture is already lit by real lights
#endif
  vec3 tint = mix(vec3(0.86, 0.94, 1.06), vec3(1.0), uLights);
  // the stair hall has almost no baked light: lift it so the climb reads (east strip, south of the bath)
#ifdef SABLE_FURNITURE
  float hall = 0.0;
  float room = 0.0;
#else
  float hall = step(4.3, vWPos.x) * step(vWPos.z, 0.4) * step(-7.4, vWPos.z) * uLights;
  // the upstairs room at the top of the stairs has no baked light at all (pure black): paint warm lamp pools into it
  float room = step(4.0, vWPos.x) * step(vWPos.x, 8.05) * step(-12.0, vWPos.z) * step(vWPos.z, -6.85) * step(3.55, vWPos.y) * uLights;
#endif
  vec3 d1 = vWPos - vec3(7.3, 4.6, -10.4);
  vec3 d2 = vWPos - vec3(6.3, 5.4, -9.6);
  float pool = 1.0 / (1.0 + 0.60 * dot(d1, d1)) + 1.2 / (1.0 + 0.40 * dot(d2, d2));
  float hh = clamp((vWPos.y - 3.6) / 3.0, 0.0, 1.0);
  float floorM = 1.0 - smoothstep(3.62, 3.8, vWPos.y);          // floor: deep red-walnut like the bedroom
  vec3 wallAmb = vec3(0.0105, 0.0072, 0.0043) * (1.0 - 0.7 * hh);  // walls: same dark walnut as the bedroom
  vec3 floorAmb = vec3(0.011, 0.0058, 0.0035);
  vec3 amb = mix(wallAmb, floorAmb, floorM);
  // soft corner occlusion on floor and ceiling (walls meet them in shadow, like the baked bedroom)
  float wx = min(vWPos.x - 4.1, 7.95 - vWPos.x);
  float wz = min(vWPos.z + 11.9, -6.9 - vWPos.z);
  float flatM = clamp(floorM + smoothstep(6.3, 6.5, vWPos.y), 0.0, 1.0);
  float ao = mix(1.0, mix(0.25, 1.0, smoothstep(0.0, 1.5, min(wx, wz))), flatM);
  vec3 roomAdd = (amb + vec3(0.085, 0.052, 0.027) * pool * (1.0 - 0.55 * hh)) * ao * room;
  return c * e * tint * (1.0 + 1.4 * hall) + vec3(0.030, 0.021, 0.014) * hall + roomAdd;
}
`;

const LIVING = /* glsl */ `
#ifndef SABLE_FURNITURE
// Living-room sofa, armchair and stone coffee table are baked into the atlas (soft, low-res). Give them back some realism:
// contact occlusion on the floor around them, fine leather / stone grain, a view-dependent sheen on the rounded edges, a window glint on
// the polished table top and a little extra contrast. All procedural, only inside their footprints.
float sdRect(vec2 p, vec2 lo, vec2 hi){ vec2 c = (lo + hi) * 0.5, h = (hi - lo) * 0.5; vec2 q = abs(p - c) - h; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
vec3 livingFx(vec3 c, vec3 n){
  vec2 p = vWPos.xz;
  float dSofa = min(sdRect(p, vec2(-3.15, -6.2), vec2(-1.95, -1.8)), sdRect(p, vec2(-3.15, -6.2), vec2(0.15, -4.9)));
  float dTab  = sdRect(p, vec2(-1.55, -4.55), vec2(0.95, -3.3));
  float d = min(dSofa, dTab);
  float lit = uLights;
  // contact occlusion on the floor next to the furniture
  float floorM = 1.0 - smoothstep(0.03, 0.09, vWPos.y);
  float ao = 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.5, d)) * floorM;
  // on the pieces themselves
  float onObj = (1.0 - smoothstep(0.0, 0.12, d)) * step(0.06, vWPos.y) * step(vWPos.y, 1.2);
  float tab = (1.0 - smoothstep(0.0, 0.12, dTab)) * step(0.06, vWPos.y) * step(vWPos.y, 0.6);
  // the old book's baked shadow is still printed on the stone: lift it so the new books sit on clean stone
  float scar = (1.0 - smoothstep(0.0, 0.10, sdRect(p, vec2(-0.03, -3.92), vec2(0.47, -3.50)))) * step(0.3, vWPos.y) * step(vWPos.y, 0.42);
  vec3 stone = vec3(0.105, 0.088, 0.078) * (0.55 + 0.9 * vn(p * 16.0) + 0.35 * vn(p * 45.0));
  c = mix(c, stone * (0.5 + 0.5 * uLights + 0.25), scar);
  float g1 = vn(vWPos.xz * 60.0 + vWPos.y * 45.0), g2 = vn(vWPos.xz * 150.0 + vWPos.y * 110.0);
  float grain = (g1 - 0.5) * 0.16 + (g2 - 0.5) * 0.10;
  vec3 V = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - abs(dot(n, V)), 2.4);
  vec3 o = c;
  o += o * grain * onObj;                                            // leather / stone grain (multiplicative: stays dark where dark)
  o = mix(o, o * o * (3.0 - 2.0 * o), 0.35 * onObj);                 // deeper blacks, cleaner highlights
  o += vec3(0.060, 0.042, 0.027) * fres * onObj * (0.45 + 0.55 * lit);   // warm sheen on edges
  vec3 R = reflect(-V, n);
  float glint = pow(max(dot(R, normalize(vec3(-0.3, 0.55, 0.8))), 0.0), 18.0);
  o += vec3(0.20, 0.22, 0.24) * glint * tab * step(0.7, n.y) * (0.5 + 0.5 * lit);   // window reflection on the polished top
  return o * ao;
}

// Kitchen: marble island and counter, brass-legged stools, dark timber cabinets, LED-lit shelves. Same idea as the living room:
// contact occlusion on the floor, veined-marble contrast and pendant reflections, timber grain and sheen, warm LED spill on the wall.
vec3 kitchenFx(vec3 c, vec3 n){
  vec2 p = vWPos.xz;
  float y = vWPos.y;
  float lit = uLights;
  float dIsl = sdRect(p, vec2(-2.55, -10.50), vec2(1.55, -9.65));
  float dCtr = sdRect(p, vec2(-3.30, -11.75), vec2(2.60, -11.15));
  float dObj = min(dIsl, dCtr);
  float inK = 1.0 - smoothstep(0.0, 0.5, sdRect(p, vec2(-3.6, -12.0), vec2(3.0, -8.6)));
  float floorM = (1.0 - smoothstep(0.03, 0.09, y)) * inK;
  vec3 V = normalize(cameraPosition - vWPos);
  vec3 R = reflect(-V, n);
  float fres = pow(1.0 - abs(dot(n, V)), 2.6);

  // --- floor: contact occlusion under island / counter / stools, soft reflection of the pendants and LED shelves
  float ao = 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.6, dObj)) * floorM;
  vec2 s1 = vec2(-1.74, -9.33), s2 = vec2(-0.48, -9.33), s3 = vec2(0.78, -9.33);
  float sb = min(length(p - s1), min(length(p - s2), length(p - s3)));
  ao *= 1.0 - 0.55 * (1.0 - smoothstep(0.06, 0.34, sb)) * floorM;
  vec3 pe1 = vec3(-1.56, 2.04, -10.18), pe2 = vec3(0.60, 2.04, -10.18);
  float fr = pow(max(dot(R, normalize(pe1 - vWPos)), 0.0), 26.0) + pow(max(dot(R, normalize(pe2 - vWPos)), 0.0), 26.0);
  c += vec3(0.26, 0.17, 0.09) * fr * floorM * fres * (0.3 + 0.7 * lit);

  // --- marble tops (island + counter, y~1.0, facing up)
  float top = (1.0 - smoothstep(0.0, 0.05, dObj)) * step(0.93, y) * step(y, 1.07) * step(0.85, n.y);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.5 * top);                         // stronger veining, cleaner whites
  c *= 1.0 + (vn(p * 95.0) - 0.5) * 0.07 * top;                           // micro grain in the polish
  float s = pow(max(dot(R, normalize(pe1 - vWPos)), 0.0), 60.0) + pow(max(dot(R, normalize(pe2 - vWPos)), 0.0), 60.0);
  vec3 q1 = vWPos - pe1, q2 = vWPos - pe2;
  float pool = 1.0 / (1.0 + 7.0 * dot(q1.xz, q1.xz)) + 1.0 / (1.0 + 7.0 * dot(q2.xz, q2.xz));
  c += (vec3(1.0, 0.82, 0.56) * s * 0.55 + vec3(0.075, 0.048, 0.02) * pool) * top * (0.35 + 0.65 * lit);   // pendant glints + warm pools
  float edge = (1.0 - smoothstep(0.0, 0.03, dObj)) * step(0.93, y) * step(y, 1.07);
  c += vec3(0.05, 0.045, 0.04) * fres * edge;                              // bright polished arris
  float wf = (1.0 - smoothstep(0.0, 0.04, dObj)) * step(0.05, y) * step(y, 0.93) * (1.0 - step(0.85, n.y)); // marble waterfall ends handled below with timber
  float marbleSide = wf * step(c.r + c.g + c.b, 9.0) * step(0.55, (c.r + c.g + c.b) / 3.0);               // only the light (marble) faces
  c += vec3(0.03, 0.026, 0.02) * fres * marbleSide;

  // --- timber cabinets: vertical grain, soft sheen, ground-level shadow
  float wood = (1.0 - smoothstep(0.0, 0.08, dObj)) * step(0.06, y) * step(y, 0.93) * (1.0 - step(0.85, n.y)) * (1.0 - marbleSide);
  float along = abs(n.z) > abs(n.x) ? p.x : p.y;
  float g = vn(vec2(along * 7.0 + 3.0 * vn(vec2(along * 1.5, y * 3.0)), y * 55.0));
  c *= 1.0 + (g - 0.5) * 0.45 * wood;
  c += vec3(0.05, 0.030, 0.016) * fres * wood * (0.4 + 0.6 * lit);
  c *= 1.0 - 0.25 * wood * (1.0 - smoothstep(0.06, 0.25, y));              // darker toe-kick

  // --- LED strips on the back wall shelves: warm spill above and below each board
  float onWall = step(vWPos.z, -11.4) * step(0.15, vWPos.x) * step(vWPos.x, 2.9) * step(1.05, y) * step(y, 2.2);
  float spill = exp(-abs(y - 1.40) * 9.0) + exp(-abs(y - 1.80) * 9.0);
  c += vec3(0.20, 0.115, 0.045) * spill * onWall * (0.3 + 0.7 * lit) * 0.55;
  return c * ao;
}

// Bedroom (upstairs, west): bed, bench, nightstands and lamps are baked (smooth, low-res). Add contact shadows, woven-fabric grain,
// soft blanket folds, a cool sheen on rounded edges and warm lamp spill on the bedding. Only inside the bedroom box.
vec3 bedFx(vec3 c, vec3 n){
  vec2 p = vWPos.xz;
  float y = vWPos.y;
  float inRoom = step(-3.4, p.x) * step(p.x, 2.7) * step(-11.95, p.y) * step(p.y, -7.9) * step(3.5, y);
  if (inRoom < 0.5) return c;
  float lit = uLights;
  float dBed   = sdRect(p, vec2(-1.35, -11.45), vec2(1.35, -9.2));
  float dBench = sdRect(p, vec2(-1.0, -8.6), vec2(0.55, -8.2));
  float dNs1   = sdRect(p, vec2(-1.95, -11.45), vec2(-1.35, -10.7));
  float dNs2   = sdRect(p, vec2(1.35, -11.45), vec2(1.95, -10.7));
  float d = min(min(dBed, dBench), min(dNs1, dNs2));
  float floorM = 1.0 - smoothstep(3.56, 3.64, y);
  float ao = 1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.45, d)) * floorM;      // contact shadow on the rug / floor
  ao *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.9, d)) * floorM;            // wide soft bounce shadow
  float onObj = (1.0 - smoothstep(0.0, 0.10, d)) * step(3.62, y) * step(y, 5.1);
  vec3 V = normalize(cameraPosition - vWPos);
  float fres = pow(1.0 - abs(dot(n, V)), 2.2);
  // woven fabric: two crossing fine weaves + broad soft folds
  float weave = vn(vec2(p.x * 220.0, p.y * 38.0)) * 0.5 + vn(vec2(p.x * 38.0, p.y * 220.0)) * 0.5;
  float fold = vn(vec2(p.x * 3.2 + y * 1.7, p.y * 4.1)) * 0.6 + vn(vec2(p.x * 9.0, p.y * 8.0 + y * 6.0)) * 0.4;
  vec3 o = c;
  o *= 1.0 + ((weave - 0.5) * 0.20 + (fold - 0.5) * 0.30) * onObj;
  o = mix(o, o * o * (3.0 - 2.0 * o), 0.30 * onObj);                      // deeper creases, cleaner highlights
  o += vec3(0.040, 0.036, 0.030) * fres * onObj * (0.4 + 0.6 * lit);      // velvet / linen sheen on rounded edges
  // warm light from the two bedside lamps
  vec3 l1 = vWPos - vec3(-1.72, 4.56, -10.96);
  vec3 l2 = vWPos - vec3(1.22, 4.56, -10.96);
  float pool = 1.0 / (1.0 + 2.2 * dot(l1, l1)) + 1.0 / (1.0 + 2.2 * dot(l2, l2));
  o += vec3(0.11, 0.065, 0.030) * pool * onObj * step(0.2, n.y) * lit;
  // bounce under the bed frame and bench: darker toe-kick
  o *= 1.0 - 0.35 * onObj * (1.0 - smoothstep(3.62, 3.95, y));
  // lamp shades are baked as flat white: give them a warm translucent-linen glow, brighter toward the bulb, darker at the rim
  float lampD = min(length(p - vec2(-1.72, -10.96)), length(p - vec2(1.22, -10.96)));
  float shade = smoothstep(0.55, 0.8, (o.r + o.g + o.b) / 3.0) * step(lampD, 0.22) * step(4.42, y) * step(y, 4.72);
  vec3 glow = vec3(1.0, 0.80, 0.52) * (0.62 + 0.38 * (1.0 - smoothstep(4.44, 4.70, y)));
  o = mix(o, glow * (0.9 + 0.1 * weave), shade * lit);
  return o * ao;
}


// Whole-house surface realism on top of the baked atlas: marble tv wall with a glossy screen, glossy floors, fine plaster on walls.
vec3 envFx(vec3 c, vec3 n){
  vec3 P = vWPos;
  float y = P.y;
  float inside = step(-3.7, P.x) * step(P.x, 8.05) * step(-12.0, P.z) * step(P.z, 0.3);
  vec3 V = normalize(cameraPosition - P);
  vec3 R = reflect(-V, n);
  float lum = (c.r + c.g + c.b) / 3.0;
  float lit = uLights;
  // ---- tv wall (east wall of the living room): marble panel x>3.7, z -5.45..-2.0, y 1.05..3.4
  float panel = step(3.7, P.x) * step(P.x, 3.86) * step(-5.7, P.z) * step(P.z, -1.7) * step(0.3, y) * step(y, 6.0) * step(0.6, abs(n.x));
  float screen = panel * step(-4.95, P.z) * step(P.z, -2.55) * step(1.2, y) * step(y, 2.6) * (1.0 - smoothstep(0.075, 0.115, lum)) * step(c.r, c.b + 0.01);
  float marble = panel * (1.0 - screen);
  // marble: fine veins + crystalline detail over the blurry bake
  vec2 q = vec2(P.z, y);
  float w = vn(q * 5.0) * 0.55 + vn(q * 11.0) * 0.3 + vn(q * 23.0) * 0.15;
  float vein = pow(1.0 - abs(2.0 * vn(q * 3.0 + 6.0 * w) - 1.0), 5.0);
  float vein2 = pow(1.0 - abs(2.0 * vn(q * 9.0 + 3.0 * w + 17.0) - 1.0), 10.0);
  float fine = vn(q * 90.0) * 0.5 + vn(q * 210.0) * 0.5;
  vec3 m = c * (0.88 + 0.30 * (fine - 0.5) * 2.0 * 0.5 + 0.0);
  m = mix(m, m * 0.85, vein * 0.18);                                  // dark veins
  m += vec3(0.10, 0.082, 0.062) * vein2 * 0.0;                       // thin pale veins
  float polish = pow(max(dot(R, normalize(vec3(-0.9, 0.35, 0.35))), 0.0), 10.0);
  m += vec3(0.10, 0.09, 0.08) * polish * (0.4 + 0.6 * lit);           // polished stone catches the window light
  c = mix(c, m, marble);
  // screen: deep glossy black glass, faint diagonal window reflection, bright thin bezel
  vec2 sp = vec2(P.z + 3.5, y - 1.85);
  // switched-off OLED/LCD: near-neutral black glass; what you see is reflection only (window bands + lit room + dust), view dependent
  float rw = dot(R, normalize(vec3(-0.80, 0.30, 0.45)));
  float band1 = smoothstep(0.10, 0.0, abs(sp.x * 0.62 + sp.y * 0.78 - 0.10));
  float band2 = smoothstep(0.035, 0.0, abs(sp.x * 0.62 + sp.y * 0.78 + 0.36));
  float roomGlow = smoothstep(0.55, -0.55, sp.y);                       // lit floor / room reflected in the lower half
  vec3 glass = vec3(0.0055, 0.0060, 0.0070);
  glass += vec3(0.150, 0.158, 0.168) * band1 * 0.30 * (0.5 + 0.5 * smoothstep(-0.2, 0.9, rw));
  glass += vec3(0.140, 0.145, 0.150) * band2 * 0.22;
  glass += vec3(0.034, 0.028, 0.022) * roomGlow * (0.4 + 0.6 * lit);
  glass += vec3(0.030, 0.032, 0.034) * pow(1.0 - abs(dot(n, V)), 3.0);
  glass += vec3(0.0045) * (vn(sp * 520.0) * 0.6 + vn(sp * 130.0) * 0.4);   // fingerprints / dust
  float edge = max(smoothstep(0.0, 0.02, 1.0 - abs(sp.y) * 0.0), 0.0);
  c = mix(c, glass, screen);

  // ---- floors: micro grain + glossy reflection of the ceiling light strips and windows
  float floorM = inside * step(0.9, n.y) * (step(y, 0.06) + step(abs(y - 3.55), 0.06));
  float g = vn(P.xz * 120.0) * 0.5 + vn(P.xz * 320.0) * 0.5;
  float stripe = vn(vec2(P.x * 6.0, P.z * 90.0));
  c *= 1.0 + ((g - 0.5) * 0.14 + (stripe - 0.5) * 0.10) * floorM;
  float fr = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  float fglint = pow(max(dot(R, normalize(vec3(-0.3, 0.6, 0.75))), 0.0), 14.0);
  c += vec3(0.060, 0.052, 0.044) * (fr * 0.9 + fglint) * floorM * (0.4 + 0.6 * lit);

  // ---- walls: fine plaster / lime-wash grain
  float wallM = inside * (1.0 - step(0.5, abs(n.y))) * step(0.1, y) * step(y, 6.4) * (1.0 - panel);
  float u = P.x * abs(n.z) + P.z * abs(n.x);                       // horizontal coordinate along the wall
  vec2 wq = vec2(u, y);
  float fiber = vn(vec2(u * 420.0, y * 14.0)) * 0.5 + vn(vec2(u * 900.0, y * 30.0)) * 0.5;   // fine vertical veneer / suede fibre
  float pore  = vn(wq * 380.0) * 0.5 + vn(wq * 760.0) * 0.5;                                   // pores / leather grain
  float mott  = vn(wq * 7.0 + 3.0) * 0.6 + vn(wq * 19.0) * 0.4;                                // soft mottling so flat colour breaks up
  float k = 1.0 + ((fiber - 0.5) * 0.34 + (pore - 0.5) * 0.26 + (mott - 0.5) * 0.22) * wallM;
  c *= k;
  float wfr = pow(1.0 - abs(dot(n, V)), 2.5);
  float wglint = pow(max(dot(R, normalize(vec3(0.2, 0.3, 0.9))), 0.0), 12.0);
  c += vec3(0.050, 0.040, 0.030) * (wfr * 0.7 + wglint * 0.8) * wallM * (0.35 + 0.65 * lit) * (0.6 + 0.8 * fiber);   // satin sheen
  return c;
}


// Stair-hall vanity (east wall, by the stairs): the baked bake leaves the counter and vase blown-out white and the wall flat.
// Add a warm wall-wash light from above the counter, soft N.L shading, contact shadows on the floor and tame the white.
vec3 vanityFx(vec3 c, vec3 n){
  vec3 P = vWPos;
  float zone = step(5.9, P.x) * step(P.x, 8.05) * step(-5.4, P.z) * step(P.z, -1.4) * step(-0.05, P.y) * step(P.y, 2.9);
  if (zone < 0.5) return c;
  float lit = uLights;
  float lum = (c.r + c.g + c.b) / 3.0;
  vec2 p = P.xz;
  float dCtr = sdRect(p, vec2(7.38, -4.35), vec2(8.05, -2.62));                      // vanity cabinet footprint
  float dVase = length(p - vec2(7.34, -4.52));                                        // floor vase beside it
  // floor contact shadow (the cabinet floats on a plinth, the vase sits on the floor)
  float floorM = 1.0 - smoothstep(0.03, 0.08, P.y);
  float sh = (1.0 - smoothstep(0.0, 0.55, dCtr)) * 0.55 + (1.0 - smoothstep(0.0, 0.32, dVase)) * 0.6;
  float ao = 1.0 - min(sh, 0.75) * floorM;
  // wall-wash light above the counter, shining down the wall and across the top
  vec3 Lp = vec3(7.2, 2.4, -3.7);
  vec3 Ld = Lp - P; float d2 = dot(Ld, Ld);
  float ndl = max(dot(n, normalize(Ld)), 0.0);
  float wash = ndl / (1.0 + 0.55 * d2);
  // shade the vase and counter: lit from above-front, darker on the far side and low on the body
  float objM = step(0.04, P.y) * step(P.y, 1.15) * smoothstep(0.58, 0.8, lum);       // bright white things only
  float side = 0.72 + 0.28 * clamp(dot(n, normalize(vec3(-0.35, 0.65, 0.55))) * 0.5 + 0.5, 0.0, 1.0) * 1.3;
  float low = mix(0.62, 1.0, smoothstep(0.04, 0.6, P.y));
  vec3 o = c;
  o = mix(o, o * 0.80 * side * low, objM);                                            // soften blown-out white, add form
  o += c * vec3(1.0, 0.72, 0.42) * wash * 2.1 * lit * (1.0 - objM * 0.5);             // warm wash on wall, counter top and floor
  // dark crevice under the counter top and against the wall
  float under = (1.0 - smoothstep(0.0, 0.5, dCtr)) * step(P.y, 0.85) * (1.0 - smoothstep(0.1, 0.8, P.y));
  o *= 1.0 - 0.45 * under;
  // --- basin on the counter top: the bake paints it the same white as the stone, so draw its depth: dark rim line, shaded inner wall, drain, faucet shadow
  float top = step(0.7, n.y) * step(0.78, P.y) * step(P.y, 0.97) * step(7.36, P.x) * step(P.x, 8.06) * step(-4.4, P.z) * step(P.z, -2.6);
  vec2 bq = (p - vec2(7.68, -3.66)) / vec2(0.19, 0.30);
  float bd = length(bq);
  float lipLine = smoothstep(0.80, 0.97, bd) * (1.0 - smoothstep(1.0, 1.10, bd));          // thin dark seam where bowl meets stone
  float outerSh = smoothstep(1.28, 1.0, bd) * smoothstep(0.92, 1.02, bd);                   // soft contact shadow just outside the lip
  float wall = (1.0 - smoothstep(0.0, 0.95, bd));                                           // inside the bowl
  float lightSide = clamp(0.5 - 0.5 * dot(normalize(bq + vec2(1e-4)), normalize(vec2(-0.6, 0.8))), 0.0, 1.0);   // basin wall facing away from the light is darker
  float bowl = top * (1.0 - smoothstep(0.96, 1.04, bd));
  vec3 stone = o * (0.90 - 0.10 * (1.0 - smoothstep(0.55, 1.0, lum)));
  o = mix(o, stone, top);                                                                    // calm the stone top
  o = mix(o, o * (0.78 - 0.20 * smoothstep(0.35, 0.95, bd) * lightSide - 0.12 * (1.0 - smoothstep(0.0, 0.5, bd))), bowl);   // dished bowl, darkest at the rim wall away from the light
  o *= 1.0 - top * (0.55 * lipLine + 0.30 * outerSh);
  o = mix(o, vec3(0.045, 0.040, 0.036), top * (1.0 - smoothstep(0.05, 0.10, length(p - vec2(7.68, -3.66)))) * 0.9);   // drain
  float fs = length((p - vec2(7.90, -3.72)) / vec2(0.13, 0.07));                              // faucet base + its short shadow on the stone
  o *= 1.0 - top * 0.35 * (1.0 - smoothstep(0.3, 1.2, fs));
  return o * ao;
}

#endif
`;

const BODY = /* glsl */ `
{
  float nz = vn(vWPos.xz * 1.7 + vWPos.y * 0.9);
  bool inFoot = vWPos.x > ${FOOT.minX.toFixed(2)} && vWPos.x < ${FOOT.maxX.toFixed(2)} && vWPos.z > ${FOOT.minZ.toFixed(2)} && vWPos.z < ${FOOT.maxZ.toFixed(2)};
  vec3 fnx = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
  bool terrain = abs(fnx.y) > 0.85 && vWPos.y < 0.15 && !inFoot;
  float dC = distance(vWPos.xz, uCenter) + (nz - 0.5) * 6.0;

  if (terrain) {
    if (dC > uHole + 2.0) discard;
    gl_FragColor.rgb = grade(gl_FragColor.rgb);
  } else {
    float clipY = uBuildY + (nz - 0.5) * 0.4;
    if (vWPos.y > clipY) discard;
    float dist = distance(vWPos.xz, uOrigin.xz) * 0.045 + vWPos.y * 0.03 + (nz - 0.5) * 0.25;
    float s = uSolid * 1.15 - dist;
    float solidM = smoothstep(0.0, 0.25, s);
    if (solidM < 0.3) discard;
    float rim = 1.0 - smoothstep(0.3, 0.55, solidM);
    vec3 col = grade(gl_FragColor.rgb);
#ifndef SABLE_FURNITURE
    col = livingFx(col, fnx);
    col = kitchenFx(col, fnx);
    col = bedFx(col, fnx);
    col = envFx(col, fnx);
    col = vanityFx(col, fnx);
#endif
    gl_FragColor.rgb = mix(col, uBrass * 2.2, rim);
  }
}
`;

export function patchMaterial(mat, opts = {}) {
  if (opts.furniture) mat.defines = { ...(mat.defines || {}), SABLE_FURNITURE: '' }; // furniture is lit by real lights: no baked-hall lift
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
    );
    shader.fragmentShader = HEAD + LIVING + shader.fragmentShader.replace(
      '#include <tonemapping_fragment>',
      BODY + '\n#include <tonemapping_fragment>'
    );
  };
  mat.customProgramCacheKey = () => (opts.furniture ? 'sable-patch-v1-f' : 'sable-patch-v1');
  mat.needsUpdate = true;
  return mat;
}
