# Terrain reliability pass

## Scope

This replaces terrain **rendering/streaming**, not the island generator. The
height, biome/colour, ground texture, water shader, camera and flight-physics
implementations are unchanged. Terrain art improvements are deliberately deferred
until this renderer has been reviewed in flight.

The old renderer drew overlapping detail rings and a permanent coarse island
shell. Its outward edge skirts could also cross above adjacent ground: one
reproduced overlap example protruded about 12 m. Lowering sampled vertices could
not guarantee that entire triangles stayed below the finer terrain.

## Rendering contract

- Four aligned root squares cover world X/Z `[-15360,15360]`.
- Visible quadtree leaves partition that footprint. Cached meshes are not
  automatically visible: a parent and its descendants never draw together.
- All four replacement children must be resident and uploaded before a split.
  A valid resident parent remains on screen through delayed or failed requests.
- Adjacent leaf depths differ by at most one. Sixteen index patterns join their
  actual edges; no outward skirts, vertical height biases, minimum envelopes or
  underlying island shell are used.
- The reliable renderer owns the coast too. The independent legacy shore ribbon
  is not created in this mode; there is no ribbon/base-terrain overlap.
- Refinement starts on the old parent's actual triangles, then morphs over
  0.32 seconds. Shared edges use matching weights. Merges reverse this process;
  changing direction during a merge cancels and restores it smoothly.
- Each geometry owns its GPU index buffer. Evicting a cached tile cannot dispose
  the index buffer of another visible tile.
- Finest cells are 5 m. Intermediate cells are 10/20/40/80/160 m. The default
  88-leaf budget bounds visible geometry; cache retention is normally at most
  176 tiles, while required visible/ancestor/frontier data is protected.
- Worker failure preserves coverage. If all workers fail, slower synchronous
  construction resumes; this fallback can cause noticeable frame hitches.
- The loading curtain waits for the 480 m neighborhood around the plane to reach
  full near detail and finish morphing. The existing nine-second timeout still
  prevents an unavailable worker or atmosphere load from trapping the player.

Collision and placement continue to sample the original analytic `heightAt`.
The rendered height field remains an approximation between samples, especially
far away or while detail is still streaming; this pass does not replace the
collision model.

## Selection and diagnostics

The single-owner hierarchy is the only renderer. Diagnostic URL options:

- `?terrain=reliable&seed=1`: reliable renderer, reproducible generated island.
- `terrainBudget=88`: visible-leaf budget, clamped to 28–148.
- `workers=1`: deliberately reduce worker concurrency for streaming checks.

Every seed uses the same generator, including zero. Keep the seed and camera
position identical for a meaningful comparison.
`window.__ff.world.terrain.stats()` exposes coverage, leaf/cache/queue counts,
active morphs, splits, merges, evictions and worker failures. `debugLeaves()`
exposes the visible tile metadata and mesh for geometry-based diagnostics.

## Verification

Pure tests (Node, no dependencies):

```text
node qa/terrain-quadtree-regression.mjs
node qa/terrain-bake-regression.mjs
node qa/terrain-owned-runtime-regression.mjs
```

The hierarchy suite checks complete ownership, 2:1 balance, partial/stalled
readiness, atomic replacement, eviction and teleports. The topology suite checks
all 16 edge/corner patterns for positive winding, nondegenerate triangles,
complete projected area and paired interior edges. The bake suite checks finite
buffers, unchanged analytic heights and near-field paint/normals, shared edges,
and exact parent-triangle morph sources across seeds 0, 1 and 1234. The runtime
handshake test uses synthetic heights and worker/scene stubs to exercise actual
renderer ownership, morph cancellation and cache logic; it does not emulate GPU
rendering.

Browser QA additionally compares the reproduced overlap location and multiple
seed-1 views, casts local/global terrain rays, measures indexed edge agreement,
exercises moving/teleporting focus, and blocks all terrain workers. Review the
renderer in ordinary flight before beginning new terrain shapes or materials.

## Deferred work

Water contact and wave damping are covered by [COAST-FOUNDATION.md](COAST-FOUNDATION.md).
Shoreline visual refinement, distant paint continuity, erosion, biome detail
and new textures remain separate future work. Do not
reintroduce independent overlapping ground meshes to implement those effects.
