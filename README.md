# SABLE Atelier — scroll-driven 3D architectural story

Sketch → structure → realistic interior, rendered in real time with Three.js (no pre-rendered video).
Everything is a pure function of scroll progress, so it scrubs forwards and backwards.

## Run

```bash
npm install
npm run dev          # http://127.0.0.1:5173
npm run build        # production build in dist/
npm run preview
```

Query flags: `?q=low|medium|high` locks a quality tier · `?debug` shows the active tier and exposes `window.__info` (fps, draw calls, triangles).

## Re-run the asset pipeline

```bash
npm run optimize     # assets-src/SABLE-atelier-original.glb -> public/models/SABLE-atelier.glb
```
9.7 MB source -> 1.8 MB (WebP textures capped at 2048 px, Meshopt-compressed geometry, dedup/prune).

## Story (scroll progress)

| p | Chapter | What happens |
|---|---|---|
| 0.00–0.13 | Plan | Floor plan plots itself on a drafting sheet; tools sit on the desk |
| 0.13–0.38 | Structure | Plan hands over to 3D line-art; walls rise (build front), camera tilts and orbits |
| 0.38–0.70 | Material | Ink dissolves into baked/PBR surfaces, paper opens into the site, trees grow, lights come on |
| 0.64–1.00 | Interior | Camera glides through the glazing, into the bathroom (tub, halo mirror, east window), back through the kitchen, up over the mezzanine, out to the garden |

Pointer: eased parallax on the camera (smaller indoors). Chapter rail on the right jumps between stages.

## Structure

```
src/main.js            bootstrap, loader, frame loop
src/engine/Engine.js   renderer, composer + bloom, adaptive quality
src/world/House.js     GLB load, material swap/patch, edge-line art, trees, lights
src/world/Blueprint.js plan bake (render target), annotations, paper shader
src/world/Tools.js     pencil, set-square, rule, compass (primitives)
src/shaders/patch.js   shared build-front / materialise / grade shader patch
src/story/story.js     progress -> state, camera spline, chapters
src/ui/Overlay.js      chapter copy, rail, loader
```

## Credits
3D model "SABLE Atelier – Baked" by Amirchyk, CC BY 4.0 — https://sketchfab.com/3d-models/SABLE-atelier-baked-d2022d1750a542d186a6518fb4624cdc
(attribution is shown in the page footer). Fonts: Cormorant Garamond, Inter (Google Fonts; system fallbacks are used offline).
