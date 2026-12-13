# SABLE Atelier — Technical Requirements Document

**Project:** SABLE Atelier — From first line to last light  
**Document type:** Technical Requirements Specification  
**Current repository:** `ketakibelekar41/sable-atelier`  
**Live site:** https://sable-atelier-khaki.vercel.app/  
**Primary branch:** `main`  
**Document date:** December 14, 2026

---

## 1. Purpose

This document defines the technical and functional requirements for SABLE Atelier, a scroll-driven, real-time 3D architectural experience. The experience must show an architectural sketch becoming a structure, materialising into a realistic house, and ending in an interior walkthrough.

The product is rendered in the browser with Three.js. It must not rely on pre-rendered video. Scroll position is the primary timeline, and every visual state must be reproducible from the same progress value so the story can move forwards, backwards, or jump to a chapter without desynchronisation.

## 2. Scope

### 2.1 In scope

- One full-screen WebGL canvas
- Scroll-controlled 3D architectural story
- Drafting-plan bake and annotation overlay
- Structure/build-front animation
- Clay-to-real-material transition
- Interior and exterior camera path
- Furniture and drafting-tool GLB loading
- Chapter copy, chapter rail, loader, and final CTA
- Adaptive quality tiers and debug instrumentation
- Responsive layouts for desktop and mobile
- Reduced-motion support
- Production build and static deployment

### 2.2 Out of scope

- A React application shell
- Server-side rendering
- User accounts or persistence
- CMS-driven story content
- Real-time collaborative editing
- A 3D editor or asset authoring interface
- Pre-rendered cinematics

## 3. Product Overview

SABLE Atelier is a single-page architectural film. A visitor scrolls through a 1500vh page while a fixed canvas updates. The story is divided into nine chapters:

| Chapter | Progress | Viewer experience |
|---|---:|---|
| 01 Plan | `0.00–0.13` | A floor plan plots itself on a drafting sheet; tools sit on the desk |
| 02 Structure | `0.13–0.38` | The plan lifts into 3D line-art; walls rise and the camera tilts and orbits |
| 03 Material | `0.38–0.70` | Ink dissolves into PBR/baked surfaces; trees grow and lights switch on |
| 04 Arrival | `0.62–0.745` | The camera approaches the house through the glazing |
| 05 Ascent | `0.745–0.815` | The camera climbs the staircase |
| 06 Mezzanine | `0.815–0.89` | The camera reaches the upper room and looks over the living area |
| 07 Interior | `0.89–0.912` | The camera descends into the living, hearth, and kitchen volume |
| 08 Retreat | `0.912–0.972` | The camera enters the bathroom and views the tub and mirror |
| 09 Sable Atelier | `0.972–1.00` | The final title appears and the project CTA becomes available |

The chapter boundaries are authored in `src/story/story.js`. Chapter labels and copy must remain aligned with the visual state.

## 4. System Architecture

### 4.1 Runtime topology

```text
Browser scroll
    |
    v
Lenis smooth scroll -> normalized progress p
    |
    v
stateAt(p) + cameraAt(p)  (pure functions)
    |
    +--> House.update(S)
    +--> Blueprint.update(S)
    +--> Tools.update(S)
    +--> Furniture.update(S)
    +--> camera + pointer parallax
    |
    v
Three.js Engine -> WebGL / composer -> fixed canvas
    |
    v
HTML overlay -> chapter copy, rail, loader, CTA
```

### 4.2 Module responsibilities

| Module | Responsibility |
|---|---|
| `src/main.js` | Bootstrap, asset loading, scroll listener, frame loop, lifecycle |
| `src/engine/Engine.js` | Renderer, scene, camera, post-processing, resize, quality tiers |
| `src/world/House.js` | Main GLB load, material patching, line-art, emissive fixtures, trees |
| `src/world/Blueprint.js` | Floor-plan render-target bake, annotations, paper shader |
| `src/world/Tools.js` | Drafting-tool GLBs, placement, hover, click motion |
| `src/world/Furniture.js` | Interior furniture GLBs, placement, soft shadows, interior lights |
| `src/story/story.js` | Pure story state, chapter metadata, camera spline |
| `src/ui/Overlay.js` | Chapter copy, rail, loader, CTA, tier display |
| `src/shaders/patch.js` | Shared build-front, dissolve, ink, grading uniforms |
| `src/constants.js` | House footprint, plan size, plan cut, centre |

### 4.3 Required separation

- Rendering, story state, UI, asset loading, and shader logic must remain separate modules.
- Story state must be a pure function of progress.
- The frame loop must not create React/Vue-style component renders.
- Shared shader uniforms must be updated centrally and read by all patched materials.
- Asset-specific placement and orientation must be expressed in data/specification structures rather than duplicated code.

## 5. Functional Requirements

### FR-01 — Full-screen real-time scene

- The application shall render one full-screen WebGL canvas.
- The scene shall use Three.js and shall render in real time.
- The canvas shall remain fixed while the document scrolls.
- The renderer shall support resize and device-pixel-ratio changes.

### FR-02 — Scroll-driven story

- The document shall provide a 1500vh scroll range.
- Scroll progress shall be normalized to `p` in the range `0–1`.
- Scroll input shall be smoothed by Lenis and damped again before it is applied to the scene.
- `stateAt(p)` and `cameraAt(p)` shall return deterministic values for the same `p`.
- Scrubbing forward, backward, refreshing, resizing, or jumping to a chapter shall not accumulate tween state.

### FR-03 — Chapter navigation

- The right-hand chapter rail shall expose all nine chapters.
- Clicking a chapter shall scroll to its authored progress position.
- The active chapter shall update as progress crosses chapter thresholds.
- The current chapter number, kicker, title, and body shall update with a transition.
- The rail shall be hidden on narrow screens.

### FR-04 — Drafting-plan reveal

- The application shall render the real house geometry from above at a cut height of 1.3 m.
- The plan bake shall create a drafting-style ink texture with outlines and solid wall poché.
- The plan shall include dimensions, axes, grid bubbles, room labels, north arrow, scale bar, and title block.
- The plan shall plot itself as scroll progress advances.
- The plan shall fade as the 3D structure takes over.

### FR-05 — Structure build

- The house shall reveal from the plan using architectural edge lines.
- The edge geometry shall be merged into a single line draw for performance.
- A noisy world-height build front shall make the structure rise.
- A brass rim/glow shall mark the advancing build front.
- The real house geometry shall remain the same geometry used for the finished result.

### FR-06 — Material transition

- The scene shall transition from ink/construction appearance to finished PBR/baked surfaces.
- The transition shall be a radial, height, and noise-driven dissolve.
- The transition shall be controlled by the shared `uSolid` uniform.
- Baked-light materials shall not receive double lighting from scene lights.
- Polished materials shall retain PBR shading.

### FR-07 — Site and vegetation

- The drafting paper shall open to reveal the real site.
- Ground fragments shall be cut using the shared radial site reveal.
- Billboard trees shall grow from their base with staggered delays.
- Trees in the arrival corridor shall remain hidden to keep the camera path clear.
- The far woodland/horizon shall fade in with story progress.

### FR-08 — Lighting

- Fixture emissive intensity shall ramp on with the lighting stage.
- Baked surfaces shall grade from cool dusk to warm interior lighting.
- Bloom shall pick up visible fixtures when the active quality tier enables it.
- Interior furniture lights shall use fixed point-light positions and controlled intensities.
- Lighting state shall be controlled by `stateAt(p)`, not accumulated animation state.

### FR-09 — Camera choreography

- The camera shall follow an authored centripetal Catmull-Rom position and target spline.
- Each keyframe shall define position, target, and field of view.
- The camera shall transition from plan view to exterior, arrival, stair ascent, mezzanine, interior, bathroom, and garden.
- The camera up-vector shall blend from plan orientation to world orientation.
- Narrow/aspect-ratio screens shall receive a wider framing for exterior shots.
- Pointer parallax shall be applied over the authored camera path.
- Pointer amplitude shall reduce indoors.
- Reduced-motion mode shall disable or strongly reduce pointer motion.

### FR-10 — Drafting-tool interaction

- Pencil, ruler, compass, and eraser shall load as GLB models.
- Each tool shall be normalised to scene scale and rest on the drafting sheet.
- A tool shall slide away from the plan as the structure begins.
- A tool under the pointer shall receive a springy hover motion.
- Clicking/tapping a hovered tool shall apply a short spring kick.
- Tool raycasting shall be active only while the tools are visible.

### FR-11 — Furniture

- Furniture shall load from GLB files and be normalised to authored dimensions.
- Furniture shall be placed on the correct floor and at authored coordinates.
- Ceiling-mounted pendants shall hang from a target ceiling height.
- Furniture shall appear only as the material/interior stage advances.
- A soft contact shadow shall be used for floor furniture.
- Lamp and pendant emissive materials shall switch on with the lighting stage.

### FR-12 — UI overlay

- The overlay shall display the current chapter copy.
- The chapter rail shall have accessible labels.
- The active chapter shall have a visible state.
- The overlay shall switch to a light foreground when the scene becomes dark.
- The final CTA shall become visible only on the final chapter.
- The final CTA shall be keyboard accessible.
- The scroll hint shall be visible only near the start.

### FR-13 — Loader

- The loader shall display initial progress and a percentage.
- The application shall wait for the main model, tools, and furniture before revealing the experience.
- Fonts shall be allowed to settle before the scene starts.
- The scene shall pre-compile programs behind the loader.
- The loader shall animate to 100% and remove itself after the scene is ready.
- A boot failure shall be logged and shall display an error state instead of hanging.

### FR-14 — Debug and quality controls

- `?q=low`, `?q=medium`, and `?q=high` shall lock a quality tier.
- `?debug` shall display the active tier and expose runtime information through `window.__info`.
- Debug mode shall allow `window.__p` and `window.__cam` to override progress/camera for inspection.
- Debug mode shall expose the house, tools, engine, and Three.js objects for local diagnostics.

## 6. Story State Contract

`stateAt(p)` shall return the following values:

| State value | Purpose |
|---|---|
| `draw` | Plan plotting reveal |
| `tools` | Tool exit motion |
| `sun` | Daylight/tool shadow strength |
| `planFade` | Plan texture visibility |
| `buildY` | Build-front height |
| `solid` | Ink-to-real-material transition |
| `hole` | Radial paper/site opening |
| `sky` | Background transition to daylight |
| `trees` | Vegetation growth |
| `horizon` | Far woodland visibility |
| `lights` | Interior fixture and grading state |
| `interior` | Camera/interaction amplitude state |

All values shall be clamped or eased as authored. The frame loop shall only assign shared uniforms and call module `update(S)` methods; it shall not store independent tween state.

## 7. Asset Requirements

### 7.1 Required assets

| Asset group | Required files |
|---|---|
| Main house | `public/models/sable-atelier.glb` |
| Drafting tools | `pencil.glb`, `ruler.glb`, `compass.glb`, `eraser.glb` |
| Furniture | `floorLamp.glb`, `pendants.glb`, `sofa.glb`, `armchair.glb`, `shelf.glb`, `plant.glb`, `Rest_Chairs.glb` |

The source assets shall remain in `assets-src/` for regeneration.

### 7.2 GLB loading

- GLBs shall be loaded with `GLTFLoader`.
- Meshopt decoding shall be enabled.
- GLB paths shall be exact and case-sensitive.
- Missing or invalid assets shall cause a visible boot error rather than silently proceeding.
- Asset loading shall report progress to the loader.

### 7.3 Asset optimisation

- The main asset pipeline shall run through `npm run optimize`.
- The tool pipeline shall run through `npm run optimize:tools`.
- The furniture pipeline shall run through `npm run optimize:furniture`.
- Optimisation shall perform deduplication and pruning.
- Textures shall be converted to WebP.
- Main-house textures shall be capped at 2048 px.
- Tool textures shall be capped at 512 px.
- Furniture textures shall be capped at 1024 px.
- Geometry shall use Meshopt compression.
- Heavy furniture meshes may be simplified only by the authored ratios.

### 7.4 Model preparation

- Main-house meshes shall be frustum culled.
- Baked-light materials shall become `MeshBasicMaterial`.
- All other house materials shall receive the shared shader patch.
- Billboard trees shall be re-parented under ground pivots.
- Furniture and tools shall be scaled to authored real-world dimensions.
- Furniture shall be placed by floor height, coordinate, and yaw.
- Tools shall be placed relative to the plan centre.

## 8. Rendering and Performance Requirements

### 8.1 Quality tiers

| Tier | DPR cap | Bloom |
|---|---:|---|
| Low | 1.0 | Off |
| Medium | 1.5 | On, half-resolution |
| High | 2.0 | On, ¾-resolution |

- The initial tier shall be selected from mobile/pointer/coarse-device and CPU core hints.
- The engine shall step down one tier after a rolling frame time above approximately 24 ms for 2.5 seconds.
- Automatic stepping shall not occur when `?q=` locks a tier.
- A locked tier shall remain selected for the session.

### 8.2 Rendering constraints

- The renderer shall use ACES filmic tone mapping and sRGB output.
- Shadow maps shall use PCF soft shadows.
- A procedural `RoomEnvironment` shall provide PMREM environment lighting.
- The plan bake shall be a one-time operation.
- Temporary render targets and materials shall be disposed after baking.
- Programs shall be pre-compiled behind the loader.
- The composer shall be rebuilt only when quality tier changes.
- `pagehide` shall dispose geometry, textures, materials, lights, and composer resources.

### 8.3 Performance targets

- The main scene shall target approximately 100–170 draw calls.
- Edge lines shall be one merged draw call.
- The plan bake shall not run every frame.
- The frame loop shall avoid per-frame allocation where practical.
- The experience shall remain usable on mobile hardware at the medium tier.
- Final performance shall be profiled on real GPUs; software-GL test results are not representative.

## 9. Responsive and Accessibility Requirements

- The layout shall support desktop and portrait/mobile screens.
- The canvas shall use `100vw`/`100vh` and `100dvh`.
- The chapter rail shall be hidden at 720 px and below.
- Chapter text shall remain readable without covering the scene excessively.
- The chapter region shall use `aria-live="polite"`.
- Chapter rail buttons shall have accessible labels.
- The rail shall have a visible keyboard focus state.
- The CTA shall be keyboard accessible.
- The canvas shall be marked `aria-hidden`.
- Reduced-motion mode shall reduce Lenis smoothing and GSAP intro motion.
- The hint animation shall be disabled in reduced-motion mode.
- The page shall not depend on hover for required navigation.

## 10. Error Handling and Lifecycle

- Boot errors shall be written to the console.
- The loader percentage shall change to an error state if boot fails.
- The application shall not proceed to the frame loop until required assets are loaded.
- The application shall clean up resources on `pagehide`.
- The application shall not silently substitute missing assets.
- The chapter rail shall remain usable if the scene is not yet visible.
- The application shall avoid a permanently blocking loader on an invalid asset.

## 11. Build and Deployment Requirements

### 11.1 Development

```bash
npm install
npm run dev
```

- Development server shall bind to `127.0.0.1:5173`.
- Vite shall provide hot reload.

### 11.2 Production

```bash
npm run build
npm run preview
```

- Production output shall be written to `dist/`.
- Vite base shall be relative for static hosting.
- The production build target shall be ES2022.
- The build shall complete without errors.

### 11.3 Deployment

- The project shall be deployable as static files to Vercel or another static host.
- The live deployment shall serve the current `main` branch or an explicitly documented release commit.
- The deployed page title shall be “SABLE Atelier — From first line to last light”.
- The deployed document shall include the SABLE Atelier metadata description.

## 12. Configuration and Runtime Flags

| Flag | Required behavior |
|---|---|
| `?q=low` | Lock low quality tier |
| `?q=medium` | Lock medium quality tier |
| `?q=high` | Lock high quality tier |
| `?debug` | Show tier and runtime debug information |

The query parser shall only accept the three documented quality values.

## 13. Acceptance Criteria

The release is accepted when all of the following are true:

1. `npm install` completes and `npm run dev` serves the app at `127.0.0.1:5173`.
2. `npm run build` completes and writes a valid `dist/` directory.
3. The loader reaches 100% and removes itself after the main model, tools, and furniture are ready.
4. The plan plots, the structure rises, the materials resolve, and the camera completes the authored route.
5. Scrolling backward reproduces the prior visual states without jumps or accumulated tween state.
6. Clicking each chapter rail item lands at the correct chapter state.
7. Pointer hover and click motion work on all four drafting tools.
8. The furniture and interior light effects appear during the intended story stage.
9. Low, medium, and high quality modes render correctly; `?q=` locks the requested tier.
10. `?debug` exposes the documented runtime values and no debug UI appears in normal mode.
11. The layout is usable at desktop, tablet, and portrait-phone widths.
12. Reduced-motion mode removes or minimizes nonessential motion.
13. `pagehide` does not produce resource leaks or browser errors.
14. The production deployment loads all GLBs and shaders without 404s or console errors.
15. The deployed experience matches the current repository build.

## 14. Open Items and Risks

| Item | Required action |
|---|---|
| Final CTA target | Replace `studio@example.com` with the approved studio contact endpoint |
| Model attribution | Decide whether the CC BY 4.0 attribution should remain visible in the deployed UI |
| Real-GPU profiling | Profile frame time and draw calls on representative desktop and mobile GPUs |
| Portrait behavior | Validate the camera path and chapter copy on narrow devices |
| Browser support | Define the minimum supported browser/WebGL versions |
| Runtime asset errors | Add a user-facing non-blocking error state if a required asset fails |
| Quality tuning | Validate tier thresholds and DPR caps on real devices |

## 15. Source File Inventory

| Group | Files |
|---|---|
| Setup | `package.json`, `package-lock.json`, `index.html`, `vite.config.js` |
| Entry | `src/main.js` |
| Engine | `src/engine/Engine.js` |
| World | `src/world/House.js`, `Blueprint.js`, `Tools.js`, `Furniture.js` |
| Story | `src/story/story.js` |
| UI | `src/ui/Overlay.js` |
| Shaders | `src/shaders/patch.js` |
| Constants | `src/constants.js` |
| Styles | `src/style.css` |
| Asset scripts | `scripts/optimize.mjs`, `scripts/optimize-tools.mjs`, `scripts/optimize-furniture.mjs` |
| Documentation | `README.md`, `TECHNICAL.md`, `CHANGES.md` |

---

**Document status:** Current implementation requirements derived from the repository and live project scope.
