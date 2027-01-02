# flighfeel

Third-person flight *feel* game in Three.js. No build step — plain ES modules,
Three.js from CDN. The whole point: see the plane move in the air and feel it fly.
Now with retractable gear, procedurally placed landing strips, full landing/takeoff physics,
shader water with shore foam, puffy cumulus, and a minimap.

## Run

Double-click `fly.bat` in this game folder. It starts the bundled local server
and opens the matching game. No sibling project or external launch configuration
is needed, and the folder can be moved without changing absolute paths.

The launcher prefers `http://localhost:4837/`. If that port belongs to a different
server, it chooses another and opens the correct address automatically. A running
server is reused only after its game-folder identity has been checked. Responses
are not cached, so a refresh loads current source and assets.

For diagnostics, `fly.bat -NoBrowser` prints the verified URL and folder without
opening a browser. `fly.bat -PreferredPort 18080` changes the preferred port.

## Controls

| Input | Action |
|---|---|
| `W`/`S` or `↑`/`↓` | pitch — `S`/`↓` pulls up, flight-sim style (press `I` to invert) |
| `A`/`D` or `←`/`→` | roll |
| `Q`/`E` | rudder (steers the tailwheel on the ground) |
| `X` / `Z` | throttle or collective up / down |
| Hold `X` or right trigger | Hold at full throttle for 1 s to latch 125%. Hold another 1.5 s for 150%. Release to return to 125%, or reduce throttle to cancel. Hover assist takes priority. |
| `G` | landing gear up/down |
| `F` | flaps (up / 1 / 2) — slower approaches, lower stall speed |
| `Space` | Primary action. Hold to fire the six Mustang wing guns or the A-10 cannon, tap or hold to drop bombs on the B-17 or B-52, or tap to switch Harrier hover / flight. Other aircraft use brake or hover assist. |
| `Shift` | Secondary action. Hold to brake, use hover assist on the XE285 or airborne Harrier, or flare under canopy. Use `X` / `Z` to climb / descend in Harrier hover assist. |
| `Y` then `Space` | Leave the aircraft, then press Space again to deploy. Under canopy use `A` / `D` to turn, `W` to dive and `S` or `Shift` to brake. |
| `U` | B-52 nuclear drop, once per flight. The camera follows automatically. Press `O` to return early. Stay clear of the expanding wave. A close hit can tear off parts of your aircraft. The flash is dimmed when reduced motion is enabled. On the X-15 this cycles coast speed. |
| `O` | B-17 / B-52 drop camera. Follows the impact sequence while you hold Space. |
| `,` / `.` | Harrier nozzles forward / down |
| `H` | Open or close controls for the current mode. Flight pauses while the guide is open. Esc also closes it. |
| `T` | spawn parked on a runway — press again to cycle the island's available strips |
| `L` / `N` | landing practice / return to hangar |
| `R` | reset to air spawn |
| `M` | mute |
| `V` | cycle camera views |
| `K` / `F2` / `J` | ground camera / clean view / change display mode |
| `C` | cycle chase-camera response |
| Mouse movement | Show camera buttons in Simulator mode |
| Mouse drag / wheel or `+`/`-` | orbit / zoom |
| `B` | toggle free camera; WASD moves, Q/E lowers/raises, Shift speeds up |
| `P` | tuning panel (pauses flight) |
| `Esc` | pause / resume |
| Gamepad | Left stick pitch / roll, triggers throttle, bumpers rudder, X primary / deploy, A brake / hover, B exit aircraft, Y gear |

Switching away from the game tab pauses flight. Press **Esc** to resume when
you return. Typing in tuning controls does not activate flight shortcuts.
Air and runway resets clear boost, brakes and held flight controls.
All aircraft can run above 125% for five continuous seconds before engine damage starts.
Releasing emergency power resets the countdown. Lost engine health stays lost until
reset. Prolonged overload can stop the engine. Airspeed and structural limits still apply.

## Flying it

- **Takeoff** (`T` first): full throttle, hold `S` — it rotates and lifts off around 100 km/h.
- **Landing**: gear down (`G`) below ~200 km/h, aim for a strip (check the minimap),
  touch down gently (< 6 m/s sink), wings level, then `Shift` to brake. Grass works
  too if you're gentle — expect drag. Belly landings, hard slams, high-speed or
  banked touchdowns and water all end the flight, with the reason on screen.
- Each launch generates an island with its own outline, mountains, biomes and
  landing strips. Strip names, positions and count depend on the terrain; `T`
  cycles the strips that are actually present.

## Island seeds

With no `seed` URL parameter, each launch uses a fresh seed. Use `?seed=N` to
revisit a particular generated island. All unsigned 32-bit seeds, including
`0`, use the same generator. The running seed is printed in the browser console
and available as `window.__ff.seed`.

Terrain and water each have one active implementation. Retired legacy renderer,
shore ribbon, coast-cut and foam accumulation switches no longer select code.
Keep the seed fixed when comparing visual changes.

The water material in `src/water-material.js` combines depth absorption, filtered
wave normals, Fresnel sky reflection and a rough sun reflection. It uses no
foam accumulation targets or shoreline overlays. Sky reflection is analytical;
it does not mirror scene geometry or individual volumetric clouds.

See [terrain architecture](DYNAMIC-TERRAIN-BRIEF.md),
[terrain reliability](TERRAIN-RELIABILITY.md) and
[coast foundation](COAST-FOUNDATION.md) for the current contracts and checks.

## What makes the "feel" (and where to tune it)

- **Spring chase camera** — [src/camera.js](src/camera.js). The lag between plane and camera
  is deliberate; stiffness `k`, roll-follow mix, and speed→FOV live here.
- **Arcade-sim physics** — [src/physics.js](src/physics.js). Four forces (thrust, drag,
  lift-from-AoA, gravity) + surface torques with stability and damping. Stall emerges from
  the lift curve; the stall break drops the nose. All the knobs are named fields at the top.
- **Stick → surface → airframe chain** — inputs are smoothed ([src/input.js](src/input.js)),
  drive visible aileron/elevator/rudder deflection ([src/plane.js](src/plane.js)), and the
  airframe's angular inertia does the rest.
- **Living air** — fbm turbulence torques + vertical gusts (physics.js), stall buffet
  camera shake, wind/engine synth audio ([src/sound.js](src/sound.js)).
- **Wingtip trails** — [src/trails.js](src/trails.js), driven by G-load / near-stall AoA.
- **Speed cues** — procedural island, trees, clouds to punch through, plane ground shadow
  ([src/world.js](src/world.js)).

## Flight numbers

Stall ≈ 100 km/h, cruise ≈ 200–230 km/h, max ≈ 360 km/h in level flight. Hands-off the
plane roughly trims itself (gentle phugoid). Max pull ≈ 3.3 g at cruise. Crashing resets.
