// Asset pipeline: Sketchfab GLB -> dedup/prune -> WebP textures (<=2048) -> Meshopt-compressed geometry.
// Usage: npm run optimize [input.glb] [output.glb]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, textureCompress, meshopt, quantize, weld, flatten } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2] || 'assets-src/Royal-atelier-original.glb');
await doc.transform(
  dedup(), prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 88, resize: [2048,2048] }),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
);
await io.write(process.argv[3] || 'public/models/Royal-atelier.glb', doc);
