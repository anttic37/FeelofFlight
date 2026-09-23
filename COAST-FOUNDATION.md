# Coast foundation

Water and terrain have one owner at each position. The continuous coast profile
fixes the generator boundary as well as the rendering contact.

## Continuous terrain profile

The island-mask boundary previously jumped from approximately -1.3 m on its
inland side to -6 m offshore. Grid triangles spanned that jump and produced a
serrated underwater ledge. Removing water overlays could not fix that geometry.

The coastal height now blends onto the offshore profile (-6 + 44 * mask),
matching its height and slope at mask zero. Smoothstep over mask 0 to 0.04
returns to the original inland relief. The artificial berm and swash step are
removed. Terrain, collision, shadow bake and water depth all use this same height
function. Coast positions may shift; sampled runway layouts and biome weights
remain unchanged. Lakes also no longer inherit the old swash height subtraction.

Visible terrain evaluates wet/dry sand and underwater colour per fragment from
rendered world height. Vertex colours carry inland paint, with a separate scalar
coast AO attribute. This avoids a narrow vertex-painted sand band tracing the
terrain grid. It is part of the existing ground material, not an overlay mesh.
The CPU palette still paints maps; colour values are shared with the shader.

Run `node qa/coast-continuity-regression.mjs` to check public height continuity
at 720 outer-shelf crossings on five seeds. The generator regression's updated
height/paint/surface digests intentionally reflect this coastal change; its
runway-layout and biome digests remain frozen.

## One datum, one owner

Sea level is world Y=0. The near water sheet covers a 16,400 m square. The far
water is a square frame around it, extending to a 60,000 m outer square. There is
no far sheet under the island and no camera-distance-dependent ownership discard.
The far frame copies every near-border vertex, and both sides of that border are
flat at sea level. This removes the old 100 m overlap band and -0.9 m far-water
offset.

## Terrain-aligned signed depth

`coastcore.js` samples signed depth (`0 - heightAt`) on 3,281 x 3,281 nodes,
exactly five metres apart and aligned with the terrain's finest world grid.
Negative land values are retained in a half-float texture. The shader fetches
nodes with nearest filtering and explicitly interpolates the same triangle
diagonal as the terrain; it does not clamp land before filtering or bilinearly
blur the coast.

The five-metre field matches **settled finest terrain**, subject to half-float
quantization. Coarse or actively morphing terrain can have a different rendered
profile. This is not a screen-space depth capture and does not claim to match
every intermediate LOD's colour boundary exactly.

## Conservative wave contact

Accurate depth only at a water vertex is insufficient: the 68.33 m water
triangles can carry offshore motion across a beach between their vertices.
The worker therefore suppresses vertex waves over the whole possible contact
footprint, including the largest terrain triangle and its parent morph:

```text
guard = water cell + maximum terrain cell + margin
      = 68.333 m + 160 m + 5 m
      = 233.333 m
```

A temporary summed-area table identifies shallow/land nodes (depth <=2 m).
Every water vertex whose guard includes one stays flat. Amplitude ramps back
outside that support zone and fades to zero at the ocean-sheet perimeter.
Animated surface-normal detail still runs over the flat coastal band.

The 160 m limit follows the reliable terrain's 15,360 m root / 96 quads.
If that geometry contract changes, update this limit and rerun the guard tests.
The proof relies on bounded triangle footprints and nonnegative morph weights,
not a guessed beach slope.

Surf phase remains cosmetic; it does not simulate tides or move the sea datum.
Contact opacity and foam are gated by signed depth, so cosmetic surf cannot
paint an opaque white edge over dry land.

## Loading, failures and costs

A worker first supplies a 40 m signed colour field, then the full five-metre
field. Vertex waves stay disabled until full support data is available. Failed
or disabled workers leave a flat, continuous ocean and the available colour
fallback; normal-map animation remains active. No visible geometry is removed
while waiting. Once certified support arrives, offshore vertex waves ease in over
1.2 seconds rather than jumping to their current phase; contact vertices stay flat.

The full depth texture is 21,529,922 bytes (about 20.5 MiB), replacing the old
4 MiB depth texture. The roughly 41 MiB integral table is temporary worker memory
and is never uploaded or retained by the page. Building the full field can take
tens of seconds on this machine while the game remains usable.

## Comparison and diagnostics

- Default: new coast foundation.
- `?shorefield=0`: deliberate safe-flat fallback.
- Keep seed, camera, sun and wave time fixed for a useful A/B comparison.

Every seed, including zero, uses the same island generator. Water and renderer
diagnostics never select a different island layout.

`window.__water.stats()` reports readiness/progress, field resolution, memory
and the guard. `sampleSurface(x,z,time)` reports the interpolated water height,
signed depth and wave attenuation. `sheet` and `far` expose the actual meshes.

Run the dependency-free pure tests with:

```text
node qa/coastcore-regression.mjs
```

These cover half-float signs/rounding, terrain-triangle interpolation, cliffs,
beaches, narrow islands, terrain LOD/morph footprints and flat ocean borders.
Browser QA separately samples the actual GPU vertex and fragment shader paths,
casts terrain profiles, checks water ownership and examines grazing/aerial views.

Further surf styling, erosion, beach material detail and terrain art are separate
work. Do not add a second overlapping ground or water surface to implement them.
