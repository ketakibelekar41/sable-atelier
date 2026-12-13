// Furniture: weld, simplify heavy scans, textures -> WebP 1024, Meshopt.
// Usage: npm run optimize:furniture
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplify, dedup, prune, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
// ratio = fraction of triangles kept (null = leave as is)
const JOBS = { sofa: 0.07, armchair: 0.07, plant: 0.05, Rest_Chairs: 0.08, shelf: null, floorLamp: null, pendants: null };
for (const [name, ratio] of Object.entries(JOBS)) {
  const doc = await io.read(`assets-src/furniture/${name}.glb`);
  const fns = [dedup(), prune()];
  if (ratio) fns.splice(1, 0, weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02 }));
  fns.push(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 82, resize: [1024, 1024] }),
           meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  await doc.transform(...fns);
  await io.write(`public/models/furniture/${name}.glb`, doc);
  console.log('wrote', name);
}
