# Technical notes

## Three.js architecture
One scene, one camera, one render loop (GSAP ticker). Modules own one concern each: `Engine` (renderer/composer/quality), `House` (GLB + line-art), `Blueprint` (paper + plan bake), `Tools`, `story` (pure state), `Overlay`. Scroll is smoothed by Lenis, then damped again into `progress`; `stateAt(p)` and `cameraAt(p)` are pure, so there is no tween state to desync on reverse scroll, resize or chapter jumps.

## Animation approach
- **Plan:** the real model is rendered top-down, cut at 1.3 m, into a half-float render target (height + facing). A second pass runs a dilated Sobel and writes drafting ink (outlines + solid poché on cut walls). The paper shader reveals it with a plotter-style sweep. Dimensions, grid bubbles, labels and title block come from a Canvas2D layer.
- **Structure:** edge geometry (`EdgesGeometry`, 32° threshold) of the building is merged into one `LineSegments`. A noisy world-Y "build front" (brass glow) lets the walls rise from the plan; the plan fades as the 3D lines take over.
- **Materialise:** one shader patch (`onBeforeCompile`) is injected into every house material. A radial + height + noise sweep dissolves lines into the baked/PBR surface with a brass rim, so the sketch and the finished house are the same geometry.
- **Site:** ground fragments are cut by a radial hole shared with the paper shader, so the paper opens onto the real grass. Billboard trees are re-parented under ground pivots and grow with a stagger; a corridor in front of the glazing is kept clear.
- **Lights:** fixture emissive ramps up, baked surfaces are graded from cool dusk to warm; bloom picks up the fixtures.
- **Camera:** centripetal Catmull-Rom position/target splines with per-key FOV, up-vector blend from plan to world, aspect-aware framing, pointer parallax.

## Asset pipeline
Sketchfab GLB (9.7 MB, 98k tris, 15 textures) -> gltf-transform (dedup, prune) -> WebP textures (max 2048) -> Meshopt (`EXT_meshopt_compression`) = 1.8 MB. Decoded with `MeshoptDecoder`; WebP is native in browsers. Baked-light materials become `MeshBasicMaterial` (light is already in the texture, so scene lights never double-light them); polished materials stay PBR with a procedural `RoomEnvironment` PMREM.

## Optimisation
- ~100–170 draw calls, one merged line draw, materials shared, no duplicated geometry.
- Plan bake is a one-off; the render targets and temp materials are disposed afterwards.
- Programs are pre-compiled behind the loader.
- Adaptive quality: tiers low/medium/high set DPR cap (1/1.5/2) and bloom (off/half/¾ res). Start tier is heuristic (mobile / core count); if the rolling frame time exceeds ~24 ms for 2.5 s the engine steps down a tier. `?q=` locks a tier.
- Tool shadows exist only while the drafting desk is visible; the light and shadow pass switch off afterwards.
- `pagehide` disposes geometry, textures, materials and the composer.

## Custom shader techniques
Render-target plan bake + Sobel ink; paper shader (procedural fibres, grid, plotter reveal, radial dissolve); injected build-front / noisy dissolve / grading patch; merged line shader with the same dissolve; ground-cut by world position and footprint.

## Known limits
Tested in headless Chromium with software GL (so frame rates were not representative) — profile on real GPUs before shipping. Portrait phones get a wider framing but the experience is desktop-first. Baked lighting means lights cannot be moved in real time; the "lights on" beat is emissive + grading + bloom.
