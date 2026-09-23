# Terrain architecture

## Island generation

`src/heightcore.js` is the shared deterministic source for island height,
biome masks, generated runway layout and runway grading. Every unsigned 32-bit
seed uses this generator, including zero. `setTerrainSeed(seed)` must be called
before sampling a selected island in the main thread and in each worker.
The module also initializes a valid generated seed-zero world when imported.

`src/main.js` chooses a fresh time-based seed when the URL omits `seed`.
`?seed=N` pins an island for repeatable play and testing. Record
`window.__ff.seed` before refreshing if the island must be preserved.

The generator composes an irregular coastline, rolling relief, mountain ranges,
desert and forest regions, shallow drainage and lakes. Runway sites are selected
from that terrain; strip count, names and positions are generated, not fixed.
Platforms, approach clearance and final strip flattening are part of the same
height field, so rendering and flight collision share the same ground truth.

## Rendering and water

- `src/terrain-owned.js` manages the default balanced quadtree and its workers.
  Visible leaves partition the ground; ready child groups replace parents
  atomically, shared edges are stitched, and height changes morph smoothly.
- `src/terrain-bake.js` reuses the shared height, colour and normal pipeline.
  Finest cells are 5 m; no second ground shell or outward skirt is drawn.
- `src/colorcore.js` supplies biome, slope, rock, snow, drainage and shore colour
  rules. `src/groundfx.js` adds surface detail without changing terrain ownership.
- `src/water.js` uses one sea-level datum, disjoint near/far water
  meshes and a terrain-aligned signed depth field. Coastal geometry stays flat
  within a conservative wave guard; offshore motion fades in once data is ready.

See [TERRAIN-RELIABILITY.md](TERRAIN-RELIABILITY.md) for topology, streaming and
failure contracts, and [COAST-FOUNDATION.md](COAST-FOUNDATION.md) for depth-field,
wave-support, loading and memory details.

Retired terrain/water renderers and their shoreline overlays have been removed.
`src/water-material.js` owns the single water shading model.

## Consumer contracts

- `heightAt(x,z)` is allocation-free and independent of streamed mesh readiness.
  Physics, cameras, terrain, water, minimap and placement use it.
- `surfaceAt(x,z)` returns a reused object. Copy its values before another call.
- `RUNWAYS` and biome anchor objects keep stable identities across reseeding;
  consumers read their current contents after `setTerrainSeed`.
- Height and colour modules use relative imports with no Three.js dependency,
  so module workers can import them directly.
- Scratch outputs are non-reentrant within one module instance. Each worker has
  its own instance and must receive the selected seed before doing work.

## Regression checks

Run with Node.js from the game directory:

```text
node qa/island-generator-regression.mjs
node qa/terrain-quadtree-regression.mjs
node qa/terrain-bake-regression.mjs
node qa/terrain-owned-runtime-regression.mjs
node qa/coastcore-regression.mjs
```

Also verify the actual game in the browser: seeded startup, runway cycling,
terrain streaming, coastline contact and a console-error sweep. Use identical
seeds, camera poses and lighting when comparing renderers. Terrain shape or art
changes are separate from renderer reliability changes and require their own
visual review.
