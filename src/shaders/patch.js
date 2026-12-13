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
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 grade(vec3 c){
  float e = mix(0.95, 1.5, uLights);
#ifdef Royal_FURNITURE
  e = mix(0.9, 1.08, uLights);   // furniture is already lit by real lights
#endif
  vec3 tint = mix(vec3(0.86, 0.94, 1.06), vec3(1.0), uLights);
  // the stair hall has almost no baked light: lift it so the climb reads (east strip, south of the bath)
#ifdef Royal_FURNITURE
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
    gl_FragColor.rgb = mix(col, uBrass * 2.2, rim);
  }
}
`;

export function patchMaterial(mat, opts = {}) {
  if (opts.furniture) mat.defines = { ...(mat.defines || {}), Royal_FURNITURE: '' }; // furniture is lit by real lights: no baked-hall lift
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
    );
    shader.fragmentShader = HEAD + shader.fragmentShader.replace(
      '#include <tonemapping_fragment>',
      BODY + '\n#include <tonemapping_fragment>'
    );
  };
  mat.customProgramCacheKey = () => (opts.furniture ? 'Royal-patch-v1-f' : 'Royal-patch-v1');
  mat.needsUpdate = true;
  return mat;
}
