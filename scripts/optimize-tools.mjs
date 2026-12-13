// Drafting-desk props: dedup/prune, textures -> WebP (max 512), Meshopt geometry.
// Usage: npm run optimize:tools
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
for (const name of ['compass', 'eraser', 'pencil', 'ruler']) {
  const doc = await io.read(`assets-src/tools/${name}.glb`);
  await doc.transform(
    dedup(), prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 85, resize: [512, 512] }),
    meshopt({ encoder: MeshoptEncoder, level: 'high' }),
  );
  await io.write(`public/models/tools/${name}.glb`, doc);
  console.log('wrote', name);
}
