import {initCraters,craterVersion} from './craters.js';
import {createCollisionWorld,aircraftProbes,resolveObstacle,supportWreck} from './collision-world.js';
import * as THREE from 'three';
import { patchAerialPerspective, SUN_DIR, buildSkyEnvironment } from './atmosphere.js';
// Rewrites three's shared fog chunks for sun-aware aerial perspective. Runs
// here, at the top of the body, because every material in the project is built
// inside a factory called further down — a material compiled before this point
// would bake in the stock flat-colour fog and silently miss the effect.
patchAerialPerspective();
import { patchCloudShadow, attachCloudShadow, syncCloudShadow, setCloudShadowView } from './cloudshadow.js';
import {igniteJet,jetBalance} from './overspeed.js';
// Same deal, and it has to run AFTER the atmosphere patch: both wrap
// Material.prototype.onBeforeCompile, and this one chains what it finds.
patchCloudShadow();
import { patchShadowFade } from './shadowfade.js';
// ...and shadows that fade at the edge of the shadow box instead of snapping on and off.
patchShadowFade();
import { createWorld, heightAt, surfaceAt, SHADOW_LIGHT_DIST, SHADOW_FAR_CAP, SHADOW_DEPTH_USE } from './world.js';
import { createDayNight } from './daynight.js';
import { initGroundFX } from './groundfx.js';
import { RUNWAYS } from './runways.js';
import { createPulseFX } from './pulse.js';
import {createBailout} from './bailout.js';
import {syncNear} from './near-air.js';
import {Unpiloted} from './unpiloted.js';
const isMustang=document.documentElement.dataset.plane==='mustang';
const isB52=document.documentElement.dataset.plane==='b52';
const isHeavy=document.documentElement.dataset.plane==='b17';
const isHeli=document.documentElement.dataset.plane==='xe285';
const isU2=document.documentElement.dataset.plane==='u2';
const isHarrier=document.documentElement.dataset.plane==='harrier';
const isX15=document.documentElement.dataset.plane==='x15';
const rocket=isX15?await import('./x15.js'):null;
const isJet=isB52||isX15||isHarrier||isU2||document.documentElement.dataset.plane==='a10';
const isFlyer=document.documentElement.dataset.plane==='flyer';
const {loadPlane,updatePlaneVisual}=await (rocket??(isB52?import('./b52.js'):isHarrier?import('./harrier.js'):isHeli?import('./mosquito.js'):isU2?import('./dragon-lady.js'):isHeavy?import('./fortress.js'):isFlyer?import('./flyer.js'):isJet?import('./warthog.js'):import('./mustang-game.js')));
import { FlightModel, configureU2, startU2 } from './physics.js';
import {configureB52} from './physics.js';
import { measureContacts, measureParts, prepareAirframe } from './airframe.js';
import { crashContact } from './crash-contact.js';
import { createPlaneBlob } from './planeblob.js';
import { ChaseCam } from './camera.js';
import { trackingNear } from './flight-camera.js';
import { WingTrails } from './trails.js';
import { createFX } from './fx.js';
import { createWreckage } from './wreckage.js';
import { SoundFX } from './sound.js';
import { Input } from './input.js';
import { setupControls } from './controls.js';
import { HUD } from './hud.js';
import {localPoint} from './island-sites.js';
import { BASIN,setTerrainSeed, islandInfo } from './heightcore.js';
import { fbm1 } from './noise.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {attachLens} from './lens.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
// PIXEL RATIO CAPPED AT 1.5, NOT 2. Measured with GPU timer queries on the same frame: the
// whole scene renders in ~0.4 ms, and the post chain (cloud march, aerial perspective, god
// rays, bloom, tone) is the rest — and it scales with pixels: 2.1 ms at 1280x720, 3.1 ms at
// 1920x1080, 5.8 ms at 2560x1440. A 4K display at DPR 2 is 8.3 Mpx and lands near 12 ms for
// post alone. At 1.5 a 4K panel still renders 2880x1620, which is above what the cloud march
// (0.3x) or the bloom can resolve anyway. ?dpr=N overrides (e.g. ?dpr=2 for screenshots).
const DPR_CAP = Number(new URLSearchParams(location.search).get('dpr')) || 1.5;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, DPR_CAP));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.appendChild(renderer.domElement);
// bake the ground's splat detail before anything builds a material that wants it
initGroundFX(renderer);

const scene = new THREE.Scene();
// FAR PLANE 45 km, not 12. The ocean plane is already 80 km wide, so the hard
// line along the horizon was never the water running out — it was the far plane
// CLIPPING it, leaving bare sky dome above a sharp edge. Depth precision is
// governed almost entirely by NEAR (resolution at distance z goes as z²/near),
// so pushing far out nearly four times costs essentially nothing, while the sea
// now reaches the true horizon and fades into haze instead of stopping dead.
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 45000);

// a NEW island every launch: seed the terrain before anything samples it.
// ?seed=N pins a generated island; zero is an ordinary seed too.
const seedParam = new URLSearchParams(location.search).get('seed');
const terrainSeed = seedParam !== null ? (Number(seedParam) >>> 0) : (Date.now() >>> 0);
setTerrainSeed(terrainSeed);
const isle = islandInfo();
console.log(`[flighfeel] island seed ${terrainSeed} (${isle.archetype}, ${isle.strips} strips) — revisit with ?seed=${terrainSeed}`);

if(isHeavy||isB52)initCraters();
const world = createWorld(scene, renderer);
// the sky becomes the ambient light source (see atmosphere.js) — after
// createWorld, because it needs the palette the dome was built with
buildSkyEnvironment(renderer, scene);
scene.environmentIntensity = 0.62;
// TIME OF DAY. Built after the environment bake, which captures a fresh dome at the midday
// palette on purpose: the env map is scaled per frame rather than re-baked, so it has to be
// baked from the light it represents at full strength.
const dayNight = createDayNight({
  scene, skyMat: world.skyMat, sun: world.sun, hemi: world.hemi,
  sunSpr: world.sunSpr, flare: world.flare, water: world.water,
});
dayNight.update(0);   // so frame one is already at the right time rather than at midday
window.__dn = dayNight;
// ?tod=0..1 pins the time of day (0 = dawn, 0.33 = noon, 0.67 = dusk, 0.85 = deep night)
const aircraftStatus = document.getElementById('prep-status');
if (aircraftStatus) aircraftStatus.textContent = isB52?'Preparing Stratofortress':isX15?'Preparing X-15 and NB-52':isHarrier?'Preparing Harrier II':isHeli?'Preparing Mosquito XE285':isHeavy?'Preparing Flying Fortress':isFlyer?'Preparing Wright Flyer':isU2?'Preparing Dragon Lady':isJet ? 'Preparing Warthog' : 'Loading Mustang';
let plane;
try {
  plane = await loadPlane(undefined, (event) => {
    if (!aircraftStatus) return;
    aircraftStatus.textContent = event.lengthComputable
      ? `Loading Mustang ${Math.round(event.loaded / event.total * 100)}%`
      : `Loading Mustang ${(event.loaded / 1048576).toFixed(1)} MB`;
  });
} catch (error) {
  if (aircraftStatus) {
    aircraftStatus.textContent = 'Aircraft could not load. Refresh to retry.';
    aircraftStatus.style.maxWidth = '36em';
    aircraftStatus.style.textAlign = 'center';
  }
  throw error;
}
// Do NOT run the old procedural static-mesh merger here: animation clips target
// named nodes and wing/hoses use morph attributes, both of which must survive.
console.log(`[flighfeel] loaded ${plane.manifest.revision}; ${plane.flexMeshes.length} flexible meshes`);
// SHADOW-CASTER CULL. The hero airframes are 200-300 meshes each and ship with nearly
// every one flagged castShadow — so the shadow map redraws all of them every frame, when
// the plane's ground shadow is a single soft PCF silhouette that only the big masses
// (fuselage, wings, tail, canopy, prop disc, gear legs) contribute to. Rivets, panel
// lines, exhaust stains and gear-bay internals sit inside or on that silhouette and widen
// it by nothing. Keep casting only on meshes whose own geometry spans >1.2 m; measured on
// the P-51D that is 285 casters -> ~70, i.e. ~215 fewer draws per frame in the shadow
// pass, with a shadow silhouette the eye cannot tell apart. Model-agnostic: it reads the
// geometry, so it right-sizes whatever aircraft is mounted.
const planeShadowCasters = [];
{
  const _s = new THREE.Vector3();
  let dropped = 0;
  plane.group.traverse((o) => {
    if (!o.isMesh || !o.castShadow) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    o.geometry.boundingBox.getSize(_s);
    if (Math.max(_s.x, _s.y, _s.z) < 1.2) { o.castShadow = false; dropped++; } else planeShadowCasters.push(o);
  });
  console.log(`[flighfeel] shadow casters: kept ${planeShadowCasters.length}, dropped ${dropped}`);
}
scene.add(plane.group);
if(isX15)plane.mission=rocket.mission(scene,plane);
// the soft ground shadow that takes over above the shadow box — see planeblob.js
const planeBlob = createPlaneBlob(scene, heightAt,isJet,isFlyer,isHeavy,isU2,isHeli,isHarrier,isX15,isB52);

// ...AND SKIP THE PLANE'S SHADOW PASS WHEN IT CANNOT LAND ON THE GROUND. The shadow camera's
// far plane follows the shadow's landing point up to SHADOW_FAR_CAP (world.js); past that the
// ground point is beyond the depth range and nothing is drawn from those casters anyway — yet
// the depth map would still render them every frame. The limit is the AGL at which the
// landing point reaches the cap: (cap - light distance - margin) * sunY, i.e. ~1500 m at noon
// and ~360 m at a 10 degree sun. Above it castShadow goes off and the blob shadow takes over.
// (This used to hand over at 185 m on a belief the shadow left the box laterally; it never
// did — plane and shadow share a light ray — so the real shadow now runs ~8x further.)
let _planeCasts = true;
let _maxVisAGL = 1500;   // the current limit, read by the blob shadow so it fades in exactly here
function updatePlaneShadowCulling() {
  const agl = phys.pos.y - Math.max(0, heightAt(phys.pos.x, phys.pos.z));
  // the AGL at which the landing point reaches the usable part of the capped depth range
  // (same constants and margin world.js sizes the far plane with)
  const maxVisAGL = (SHADOW_DEPTH_USE * SHADOW_FAR_CAP - SHADOW_LIGHT_DIST - 40) * Math.max(0.08, SUN_DIR.y);
  _maxVisAGL = maxVisAGL;
  const want = agl < maxVisAGL;
  if (want !== _planeCasts) {
    _planeCasts = want;
    for (const m of planeShadowCasters) m.castShadow = want;
  }
}

// Half-width of whatever is dragging on the ground, taken from the same contact points the
// wreck physics uses, so the dust burst and the collision are sized off one measurement
// rather than two guesses. Falls back to the belly if the contacts are not built yet.
const wreckRadius = (c) => (c ? Math.max(0.5, (c[3][0] - c[2][0]) / 2) : 0.68);

// The airframe, HUD, low pass effects and swept tests ask for the same
// terrain position many times per step. The world seed is fixed per flight.
// Copy the two values, since other users of surfaceAt overwrite its result.
let sampleX=NaN,sampleZ=NaN,sampleVersion=0;
const aircraftGround={h:0,type:'grass'};
function aircraftSurface(x,z){
  if(x!==sampleX||z!==sampleZ||sampleVersion!==craterVersion){
    sampleVersion=craterVersion;
    const s=surfaceAt(x,z);
    aircraftGround.h=s.h;aircraftGround.type=s.type;
    sampleX=x;sampleZ=z;
  }
  return aircraftGround;
}
const phys = isX15?new (await import('./x15-flight.js')).X15Flight(aircraftSurface):isHarrier?new (await import('./harrier-flight.js')).HarrierFlight(aircraftSurface):isHeli?new (await import('./rotor-flight.js')).RotorFlight(aircraftSurface):new FlightModel(aircraftSurface,isFlyer);
phys.isJet=isJet;
phys.isHeavy=isHeavy;
if(isHeavy){
  // Effective game values keep the same lift loading while slowing the response.
  Object.assign(phys,{mass:6200,wingArea:100,cd0:.023,maxThrust:22000,
    rollDamp:10800,pitchDamp:14900,yawDamp:16800,ailPower:5400,engineBias:0});
  phys.inertia.set(7800,11200,6900);
}
if(isB52)configureB52(phys);
else if(isU2)configureU2(phys);
else if(isJet&&!isX15&&!isHarrier){
  phys.inertia.set(4320,6240,2420);
  phys.rollDamp*=1.17;
  phys.maxThrust=4770;
}
phys.configureAirframe(plane.groundContact);
// Crashes go to a real rigid-body solver; ?physics=builtin keeps the hand-rolled one. The
// flight model is not touched either way — this only takes over once the airframe is broken.
// It is the default because the hand-rolled wreck CANNOT TOPPLE: give it perfectly correct
// contact points and it still comes to rest balanced on its nose in half of all steep dives,
// because nothing in it can turn an unstable pose into a stable one. Loaded in the background
// at startup, not at impact: it takes 665 ms, and a crash cannot wait for a download. If the
// load fails, wreckDriver is simply never attached and the built-in path carries on.
if (new URLSearchParams(location.search).get('physics') !== 'builtin') {
  import('./rapiercrash.js').then(async (m) => {
    await m.preloadRapier();
    phys.wreckDriver = m.createRapierCrash(plane);
    console.log('[ff] rapier crash solver armed');
  }).catch((e) => console.warn('[ff] rapier unavailable, keeping built-in wreck', e));
}
const input = new Input(document.documentElement.dataset.plane);
input.isHeli=isHeli;
input.isHarrier=isHarrier;
// The physics root and chase camera remain steady. Secondary movement affects
// only the child visual root. ?motion=off disables it without changing physics.
input.flightMotion = new URLSearchParams(location.search).get('motion') === 'off' ? 0 : 1;
const chase = new ChaseCam(camera, (x,z)=>Math.max(0,surfaceAt(x,z).h), renderer.domElement);
// THE OVERLAY SCENE. Additive in-air effects live here, not in the world, because
// the cloud composite multiplies them away — see the overlay note in volclouds.js.
// Same camera, drawn after the clouds.
const overlay = new THREE.Scene();
const trails = new WingTrails(overlay, plane.tipL, plane.tipR);
const beforeFX=new Set(scene.children);
const fx = createFX(scene,plane);
const effectWarmup=[];
for(const root of scene.children)if(!beforeFX.has(root))root.traverse(o=>{
  if(o.isMesh||o.isLine||o.isSprite){effectWarmup.push([o,o.visible]);o.visible=true;}
});
const collisionWorld=createCollisionWorld(scene);
function strikeTree(hit,velocity){
  if(!world.forest.fell(hit,velocity))return false;
  fx.woodBurst(hit.point,velocity);
  return true;
}
const wreckage = createWreckage(scene, surfaceAt, heightAt,collisionWorld,fx.groundFire.slide,strikeTree);
if(aircraftStatus)aircraftStatus.textContent='Preparing aircraft breakup';
await prepareAirframe(plane);
let flightProbes, intactProbes;
const sound = new SoundFX();
if(isHeavy)sound.engines=plane.engines;
sound.isJet=isJet;
sound.isX15=isX15;
sound.isB52=isB52;
sound.isHarrier=isHarrier;
sound.isFlyer=isFlyer;
sound.isHeli=isHeli;
if(isJet)sound.turbines=plane.sides;
sound.isMustang=isMustang;
const pulses=input.action==='fire'?createPulseFX(scene,fx,sound,surfaceAt,plane,isMustang):null;
const drops=isHeavy||isB52?(await import('./drops.js')).createDrops(scene,plane,fx,sound,surfaceAt,camera,world.forest,renderer):null;
// Include the instanced salvo and impact materials in the startup render.
drops?.root.traverse(o=>{
  if(o.isMesh){effectWarmup.push([o,false]);o.visible=true;}
});
const abandoned=new Unpiloted();
const jump=createBailout(scene,camera,plane,phys,input,sound,surfaceAt,collisionWorld,fx,chase,()=>abandoned.release(phys,input));
// Warm the loose pilot too. Hidden cockpit legs and the airborne suit
// otherwise compile for the first time on the impact frame.
scene.add(plane.pilot);
plane.pilot.traverse(o=>{
  effectWarmup.push([o,o.visible,o.frustumCulled,o.castShadow]);
  if(o.isMesh)o.castShadow=true;
  o.visible=true;o.frustumCulled=false;
});
const clearForestSamples=world.forest.prime();
try{await wreckage.prepare(plane,renderer,camera);}
finally{
  clearForestSamples();
  for(const [object,visible,cull,cast] of effectWarmup){
    object.visible=visible;if(cull!==undefined)object.frustumCulled=cull;
    if(cast!==undefined)object.castShadow=cast;
  }
  jump.occupant.reset();
}
chase.jumpView=jump;
chase.pilotEye=jump.occupant.eye;
// Keep the full flight model up to first contact. After bailout, distant
// wrecks can tumble on a small support hull without building a terrain mesh.
let remoteWreck=false,lastProbes=null,coarseProbes;
const distantPlane=()=>jump.active&&jump.pos.distanceToSquared(phys.pos)>280*280;
function prepareCrash(){
  if(!phys.crashed)remoteWreck=false;
  if(!remoteWreck&&!distantPlane()&&!phys.wreckSettled&&phys.altitude<160)phys.wreckDriver?.prepare?.(phys);
}
function supportHull(points){
  if(points.length<=16)return points;
  const hull=new Set();
  for(const x of [-1,0,1])for(const y of [-1,0,1])for(const z of [-1,0,1]){
    if(!(x||y||z))continue;
    let best=-Infinity,vertex;
    for(const p of points){
      const score=x*p[0]+y*p[1]+z*p[2];
      if(score>best){best=score;vertex=p;}
    }
    hull.add(vertex);
  }
  return [...hull];
}
function syncAssistThrottle(){
  // Don't overwrite the pilot's throttle during a brief brake input at speed.
  if(!jump.active&&(isHeli&&phys.hoverAssist||isHarrier&&input.brake&&(phys.grounded||phys.vectorMode==='hover')))
    input.throttle=phys.grounded?0:phys.throttle;
}
function updateControls(dt){
  input.update(dt,isHarrier&&!phys.grounded&&phys.nozzle<25&&phys.airspeed>75);
}
function flightControls(){
  return jump.active ? abandoned : {pitch:input.pitchSm,roll:input.rollSm,yaw:input.yawSm,
    vector:input.vector,lift:input.lift,throttle:input.throttle,brake:input.brake,overdrive:input.overdrive};
}
// Final optical offset only. Never feed vibration back into the camera tether,
// simulation, or free camera. Keep the visual burst when motion is reduced.
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
input.reduceMotion=reduceMotion.matches;
reduceMotion.addEventListener('change',()=>{input.reduceMotion=reduceMotion.matches;});
function updateFlightFX(dt){
  if(isHeli||isHarrier)world.forest.advanceWash(dt,collisionWorld);
  const shock=drops?.update(dt,phys,input.primary,jump.active,reduceMotion.matches||!input.flightMotion);
  if(shock>.05&&!jump.active)hud.msg('BLAST WAVE',1400);
  if(jump.active){
    jump.update(dt);
    pulses?.update(dt,phys,false);
    return;
  }
  drops?.follow(dt);
  if(isX15&&!phys.crashed){
    if(phys.justLit){phys.justLit=false;sound.cue('charge');}
    if(!phys.sonic&&phys.mach>=1){phys.sonic=true;sound.cue('boom',0,.54);}
  }
  if(isHarrier&&!phys.crashed&&chase.director==='off'&&!reduceMotion.matches&&input.flightMotion){
    const t=phys.time,k=.0018*phys.wash+.00068*phys.surge+.00028*phys.throttle;
    camera.rotateX(k*(Math.sin(t*89)*.57+fbm1(t*28,17)));
    camera.rotateY(k*(Math.sin(t*66)*.46+fbm1(t*31,22)));
  }
  if(!pulses)return;
  pulses.update(dt,phys,isMustang?input.primary:plane.firing);
  if(isMustang)return;
  if(phys.crashed||chase.director!=='off'||reduceMotion.matches||!input.flightMotion)return;
  const t=phys.time,k=plane.spin,hit=plane.kick;
  camera.rotateX(.00095*plane.buzz+.0047*hit+k*(.0029*Math.sin(86*t)+.0016*fbm1(t*28,31)));
  camera.rotateY(.00054*plane.buzz+k*(.00185*Math.sin(109*t)+.0012*fbm1(t*22,32)));
}
const hud = new HUD(()=>world.landmarks.sights?.sites);

function syncPlaneToPhysics() {
  plane.group.position.copy(phys.pos);
  plane.group.quaternion.copy(phys.quat);
  plane.group.updateMatrixWorld(true);
}

// Wings bend with lift load: 1 g rest, ~3.5 g = full +44 cm tip rise.
function updateWingFlex(dt) {
  const target = Math.max(-1, Math.min(1, (phys.gLoad - 1) / 2.5));
  input.wingFlexSm += (target - input.wingFlexSm) * Math.min(1, dt * 5);
  // pre-stall shudder: the wings visibly rattle as the margin closes, so the
  // warning is seen as well as heard — added AFTER the smoothing so it stays
  // fast and ragged instead of being averaged away
  const sm = phys.stallMargin || 0;
  if (sm > 0.02) input.wingFlexSm += fbm1(phys.time * 13.7, 17) * sm * sm * 0.5;
  // OVERDRIVE TREMBLE. Higher frequency and far smaller than the stall shudder, which is a
  // warning and should stay the louder of the two — this is the airframe buzzing under
  // power, not complaining. Also after the smoothing, or it averages into nothing.
  const od = phys.overdrive || 0;
  if (od > 0.02) input.wingFlexSm += Math.sin(phys.time * 71.3) * od * 0.035;
  if(jump.active)abandoned.wingFlexSm=input.wingFlexSm;
}

const startSite=new URLSearchParams(location.search).get('start');
const fieldStart=RUNWAYS.findIndex(r=>r.kind===startSite);
const damStart=startSite==='dam';
const portStart=startSite==='port'&&world.landmarks.sights?.port;
function reset(message) {
  world.forest.resetDamage();
  remoteWreck=false;
  jump.reset();
  drops?.reset();
  pulses?.reset();
  fx.resetCrash();
  sound.resetImpacts();
  wreckage.restore(plane); // reattach any sheared-off parts before flying again
  phys.reset();
  if(isX15)phys.align(RUNWAYS[0]);
  else if(isB52&&!portStart&&!damStart){
    const {x,z}=phys.pos;
    phys.resetTo({x,z,y:Math.max(1450,phys.pos.y+450),yaw:Math.atan2(x,z),speed:162,gearDown:false});
    phys.throttle=.41;
  }
  else if((isHeli||isHarrier)&&!portStart&&!damStart){
    const r=RUNWAYS[0];
    const yaw=r?.heading||0, back=(r?.length||0)*.32;
    const x=(r?.x||0)+Math.sin(yaw)*back,z=(r?.z||0)+Math.cos(yaw)*back;
    phys.resetTo({x,z,yaw,y:Math.max(0,heightAt(x,z))+28,speed:0,grounded:!!r&&(isHarrier?startSite!=='hover':startSite==='runway'),gearDown:true});
  }else if(isU2&&(!startSite||startSite==='high'))startU2(phys);
  else if(portStart){
    const p=localPoint(portStart,-55,610),yaw=Math.atan2(portStart.s,portStart.c)-.009;
    let y=84;
    for(let v=-240;v<=610;v+=40){
      const q=localPoint(portStart,-55+(610-v)*.09,v);
      y=Math.max(y,heightAt(q.x,q.z)+(v<0?48:76));
    }
    phys.resetTo({...p,y,yaw,speed:isHeli?0:isFlyer?13.8:isB52?148:98,grounded:false,gearDown:isHeli});
  }else if(damStart&&BASIN){
    const p=localPoint(BASIN,0,840);
    let y=Math.max(BASIN.h+102,heightAt(p.x,p.z)+92);
    for(let v=80;v<840;v+=40){
      const q=localPoint(BASIN,0,v);
      y=Math.max(y,heightAt(q.x,q.z)+72);
    }
    phys.resetTo({...p,y,yaw:Math.atan2(BASIN.s,BASIN.c),speed:isHeli?0:isFlyer?13.8:isB52?148:98,grounded:false,gearDown:isHeli});
  }
  input.resetFlight(phys.attached?1:phys.throttle);
  updatePlaneVisual(plane, input, phys, 0);
  syncPlaneToPhysics();
  // Keep the clean, gear-up airframe separate from wheel support and damage.
  flightProbes = intactProbes ??= aircraftProbes(measureParts(plane));
  chase.snap(phys);
  trails.reset();
  if(fieldStart>=0){
    runwayCycle=fieldStart-1;
    return runwayStart(isX15);
  }
  if (message) hud.msg(message);
}

input.onReset = () => reset('RESET');
input.onMute = () => hud.msg(sound.toggleMute() ? 'MUTED' : 'SOUND ON', 1200);
input.onGear = () => { if (!paused && !chase.free && !phys.crashed) (isFlyer||isHeli)?hud.msg('FIXED SKIDS'):phys.toggleGear(); };
input.onFlaps = () => { if (!paused && !chase.free && !phys.crashed) isHeli?hud.msg('FIXED SKIDS · NO FLAPS'):isFlyer?hud.msg('WING WARPING · NO FLAPS'):phys.setFlaps((phys.flapSetting + 1) % 3); };
const ui=document.getElementById('ui');
let display=0,hidden=false;
let returnDisplay=0;
function setDisplay(next,ground=false){
  if(display!==2)returnDisplay=display;
  display=next;
  hud.minimal=next===1;
  hud.clean=hidden||next===2;
  chase.hideJump=hud.clean;
  chase.direct(ground?'ground':next===2?'auto':'off');
  ui.classList.toggle('clean',hud.clean);
  ui.classList.toggle('minimal',hud.minimal);

  for(const button of ui.querySelectorAll('[data-display]'))button.setAttribute('aria-pressed',String(+button.dataset.display===next));
  if(!phys.crashed&&!hidden)hud.msg(ground?'Return from ground camera':['Simulator','Minimal','Exit cinema'][next],1400,ground?'K':next===2?'J':'');
}
input.onDisplay=()=>{hidden=false;setDisplay(jump.active?(display===2?returnDisplay:2):(display+1)%3);};
input.onCleanView=()=>{
  hidden=display!==2&&!hidden;
  setDisplay(display===2?returnDisplay:display);
};
input.onGroundCamera=()=>{
  hidden=false;
  setDisplay(chase.director==='ground'?returnDisplay:2,chase.director!=='ground');
};
for(const button of ui.querySelectorAll('[data-display]')){
  button.addEventListener('click',()=>{hidden=false;setDisplay(+button.dataset.display);button.blur();});
}
input.onCamera = () => hud.msg(`CHASE FEEL ${chase.cycleTightness()}`, 1200);
const syncCameraButtons = () => {
  ui.classList.toggle('free',chase.free);
  for (const button of document.querySelectorAll('[data-camera-view]')) {
    button.setAttribute('aria-pressed', String(!chase.free && Number(button.dataset.cameraView) === chase.view));
  }
  for (const id of ['camera-closer', 'camera-farther', 'camera-frame']) {
    const button = document.getElementById(id); if (button) button.disabled = chase.free;
  }
  const hint = document.querySelector('#camera-tools .camera-hint');
  if (hint) hint.textContent = chase.free ? 'Drag to look · Scroll for speed' :
    chase.view===3?'Drag to look around · Scroll to zoom':'Drag to orbit · Scroll to zoom';
};
const selectCamera = (index) => {
  if(display===2)setDisplay(returnDisplay);
  if(jump.active){ jump.setView(index);return; }
  if (chase.free) { chase.toggleFree(phys); input.freeCam = false; input.clearActions(); }
  const name = chase.setView(index, phys);
  syncCameraButtons();
  hud.msg(`${isHeli&&index===2?'SIDE':name} VIEW — ${index === 1 ? 'DRAG TO ORBIT' : 'SCROLL TO ZOOM'}`, 1700);
};
input.onView = () => selectCamera(((jump.active?jump.view:chase.view)+1)%chase.viewCount);
for (const button of document.querySelectorAll('[data-camera-view]')) {
  if(isHeli&&button.dataset.cameraView==='2')button.textContent='Side';
  button.addEventListener('click', () => { selectCamera(Number(button.dataset.cameraView)); button.blur(); });
}
document.getElementById('camera-closer')?.addEventListener('click', (event) => { chase.zoomBy(-140); event.currentTarget.blur(); });
document.getElementById('camera-farther')?.addEventListener('click', (event) => { chase.zoomBy(140); event.currentTarget.blur(); });
document.getElementById('camera-frame')?.addEventListener('click', (event) => { chase.resetFraming(phys); event.currentTarget.blur(); });
syncCameraButtons();
let runwayCycle = -1;
// PAUSE. Esc (or the Pause key) stops the simulation where it stands. The clouds keep
// evolving because they run off the render clock, not the sim — which is exactly what you
// want while tuning them: a still aeroplane and a live sky.
let paused = false;
let pausedByPanel = false;   // so closing the panel only un-pauses what it paused itself
const setPaused = (v) => {
  if(v!==paused)input.clearActions();
  paused = v;
  if(paused)sound.pulseTone(false);
  input.paused = v;
  document.querySelector('#paused').style.display = v ? 'block' : 'none';
};
setupControls({input,jump,chase,phys,setPaused,ready:()=>readyFired});
const inFlight=()=>readyFired&&!paused&&!chase.free&&!jump.active;
input.onJump=()=>{
  if(!inFlight())return;
  if(phys.crashed||phys.grounded)return hud.msg('JUMP AVAILABLE IN FLIGHT');
  if(phys.attached)return hud.msg('Release from B-52 first',2200,'Space');
  if(isX15){phys.ignition=false;phys.assist=false;}
  jump.exit();
};
input.onDeploy=()=>{if(!paused)jump.deploy();};
input.onCutaway=()=>{if(!paused)jump.cutaway();};
input.onPrimary=()=>{
  if(isX15&&inFlight()){
    if(phys.primary()){
      if(phys.releaseTime===0)sound.cue('release');
      hud.msg(phys.releaseTime===0?'RELEASE  ·  AUTO CLIMB  ·  STEER TO TAKE CONTROL':phys.ignition?'XLR-99 RESTART':'Reignite engine',2200,phys.ignition?'':'Space');
    }
    return;
  }
  if(isHarrier&&inFlight()&&!phys.crashed){
    if(input.brake&&!phys.grounded)return hud.msg('Release hover assist first',1600);
    phys.toggleVector();
    if(phys.vectorMode==='flight')hud.msg(phys.grounded?'Hold for rolling takeoff':'Hold through transition',2600,'X');
    else hud.msg('Hold to hover',2600,'Shift');
  }
  if(inFlight()&&!phys.grounded&&!phys.crashed)drops?.tap();
};
if(isX15)input.onWarp=()=>{
  if(!inFlight()||paused||chase.free)return;
  if(!phys.canWarp)return hud.msg('TIME WARP · AUTO COAST ABOVE 5 KM ONLY',1500);
  phys.warp=phys.warp===1?4:phys.warp===4?12:1;
  hud.msg('SIM TIME ×'+phys.warp,1300);
};
if(isB52)input.onSpecialDrop=()=>{
  if(!inFlight()||phys.crashed)return;
  if(phys.grounded)return hud.msg('Nuclear drop available in flight');
  if(!drops.special())return hud.msg('Nuclear bomb already released');
  hud.msg('Nuclear bomb released · Exit drop camera',3300,'O');
};
input.onFollowDrop=()=>{
  if(drops&&inFlight())hud.msg(drops.toggle()?'Drop camera on':'Drop camera off',1500);
};
input.onPause = () => { setPaused(!paused); pausedByPanel = false; };
// Returning to a backgrounded tab must not reveal an unattended crash.
// Resume remains explicit so switching back cannot surprise the pilot.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { setPaused(true); pausedByPanel = false; }
});

input.onTweak = () => {
  if (!tweak) { hud.msg('TUNING PANEL NEEDS THE CLOUDS — STILL LOADING', 1600); return; }
  const open = tweak.toggle();
  // opening the panel pauses for you, since the whole reason to open it is to stop
  // worrying about the aeroplane. Esc still toggles pause independently if you want to
  // watch it fly with the new numbers.
  if (open && !paused) { setPaused(true); pausedByPanel = true; }
  else if (!open && pausedByPanel) { setPaused(false); pausedByPanel = false; }
  hud.msg(open ? 'Tuning panel open' : 'TUNING PANEL CLOSED', 1400);
};
input.onFreeCam = () => {
  input.clearActions();
  const on = chase.toggleFree(phys);
  input.freeCam = on;
  syncCameraButtons();
  hud.msg(on?'Exit free camera':'Free camera off',2000,on?'B':'');
};
function runwayStart(approach) {
  world.forest.resetDamage();
  remoteWreck=false;
  if (!RUNWAYS.length) return hud.msg('NO RUNWAY ON THIS ISLAND', 2000);
  fx.resetCrash();
  jump.reset();
  drops?.reset();
  pulses?.reset();
  sound.resetImpacts();
  wreckage.restore(plane);
  flightProbes = intactProbes;
  runwayCycle = (runwayCycle + 1) % RUNWAYS.length;
  const r = RUNWAYS[runwayCycle];
  // threshold at the +Z end, facing down the strip (yaw 0 faces -Z)
  const fx0 = -Math.sin(r.heading), fz0 = -Math.cos(r.heading);
  const back = r.length / 2 + (approach ? (isHeli||isHarrier?-60:1100) : -30);
  const x = r.x - fx0 * back, z = r.z - fz0 * back;
  phys.resetTo({ x, z, y: isHeli||isHarrier?r.elev+16:Math.max(r.elev + 82, heightAt(x,z) + 40), yaw: r.heading,
    speed: approach&&!isHeli&&!isHarrier ? (isFlyer?13.8:44) : 0, grounded: !approach, gearDown: true });
  if(isX15){
    // No runway takeoff. T cycles landing sites, L selects the main final.
    phys.resetTo({x,z,y:Math.max(r.elev+151,heightAt(x,z)+65),yaw:r.heading,speed:107,gearDown:true});
    phys.vel.y=-13;
    phys.trimAlpha=.115;
    phys.quat.setFromEuler(new THREE.Euler(-.01,r.heading,0,'YXZ'));
  }
  if((isHeavy||isB52)&&!approach){
    phys.flapSetting=isB52?2:1;
    phys.flapTransit=phys.flapSetting*.5;
  }
  if (approach&&!isX15&&!isHeli&&!isHarrier) {
    // Repeat the same gust sequence on every practice attempt.
    phys.time = 44.5; // calm entry in the procedural turbulence cycle
    phys.sampleWind(phys.altitude);
    // Keep a consistent entry airspeed in both headwinds and tailwinds.
    // Crab into the crosswind while tracking the extended centerline.
    const along = phys.wind.x * fx0 + phys.wind.z * fz0;
    const cross = phys.wind.x * r._c - phys.wind.z * r._s;
    const finalSpeed=isB52?79:isFlyer?13.8:isHeavy?55:isU2?46:49;
    const trackSpeed = along + Math.sqrt(finalSpeed * finalSpeed - cross * cross);
    phys.vel.set(fx0 * trackSpeed, -.068 * trackSpeed, fz0 * trackSpeed);
    const yaw = Math.atan2(phys.wind.x - phys.vel.x, phys.wind.z - phys.vel.z);
    const angle=isB52?.045:isU2 ? .076 : isFlyer?phys.cruisePitch(finalSpeed):.035;
    phys.quat.setFromEuler(new THREE.Euler(angle + Math.atan2(phys.vel.y, finalSpeed), yaw, 0, 'YXZ'));
    phys.flapSetting = isFlyer?0:1;
    phys.flapTransit = isFlyer?0:.5;
    phys.throttle = isB52?.23:isU2 ? .058 : .47;
    phys.speed = phys.vel.length();
    phys.airspeed = phys.vel.distanceTo(phys.wind);
  }
  input.resetFlight(phys.attached?1:phys.throttle);
  updatePlaneVisual(plane, input, phys, 0);
  syncPlaneToPhysics();
  chase.snap(phys);
  trails.reset();
  const name = (r.name+' · '+r.kind+' · '+r.length+' M').toUpperCase();
  if(approach){
    if(isHarrier)return hud.msg(name+' · Hold to descend',3500,'Shift + Z');
    if(isHeli)return hud.msg(name+' · Lower collective',3500,'Z');
    if(isX15)return hud.msg(name+' · Flare',3500,input.invertY?'W':'S');
    return hud.msg(name+' · Final approach',3500);
  }
  if(isHarrier||isHeli)return hud.msg(name+' · Hold to lift off',3500,'X');
  const speed=isB52?185:isHeavy?120:isU2?145:isFlyer?43:0;
  hud.msg(name+' · Hold for takeoff power'+(speed?' · Rotate at '+speed+' km/h':''),3800,'X');
}
input.onRunwaySpawn = () => runwayStart(isX15);
input.onApproach = () => {if(isX15)runwayCycle=-1;runwayStart(true);};

function landingReport(aircraft, sink) {
  const grade = sink < 1.8 ? 'SMOOTH' : sink < 3.5 ? 'TOUCHDOWN' : 'FIRM';
  const report = grade + ' · ' + sink.toFixed(1) + ' M/S';
  if (!aircraft.onRunwaySurface) return report + ' · OFF FIELD';
  for (const r of RUNWAYS) {
    const dx = aircraft.pos.x - r.x, dz = aircraft.pos.z - r.z;
    const offset = Math.abs(dx * r._c - dz * r._s);
    if (offset <= r.width / 2 && Math.abs(dx * r._s + dz * r._c) <= r.length / 2)
      return report + ' · ' + offset.toFixed(1) + ' M FROM CENTER';
  }
  return report;
}

// audio needs a user gesture
const startAudio = () => { sound.init(); };
window.addEventListener('keydown', startAudio, { once: true });
window.addEventListener('pointerdown', startAudio, { once: true });

// SOFT PASS: bloom over the whole frame. Antialiasing, soft shadow filtering
// and ACES tone mapping were already on, so the remaining softness three.js can
// give is post-processing — a light bleed off the brightest surfaces (snow,
// cloud tops, sun glints on water) that takes the hard digital edge off.
// Kept subtle and threshold-gated so midtones stay crisp. ?bloom=0 disables it.
let composer = null;
if (new URLSearchParams(location.search).get('bloom') !== '0') {
  // Threshold above 1: a bright daylit sky and sunlit snow sit near 1.0 in the
  // linear buffer, so anything lower blooms the entire frame into haze and
  // washes the greens and the sea out. Only genuine highlights should glow.
  // At this threshold the only thing hot enough to bloom is sun glint on the
  // water and the sun sprite itself — measured: grass, sky and snow pixels come
  // out identical to a direct render, so the pass costs nothing in contrast.
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight), 0.22, 0.52, 1.19);
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  // tone mapping and colour space move here: rendering into the composer's
  // float target skips them in the material shaders by design
  // Neither RenderPass nor UnrealBloomPass swaps the read target.
  const buffer=composer.readBuffer;
  buffer.depthTexture=new THREE.DepthTexture(buffer.width,buffer.height,THREE.UnsignedIntType);
  composer.addPass(attachLens(new OutputPass(),camera,SUN_DIR));
}
// CLOUDS. Raymarched volumetrics (volclouds.js) took over from the old sprite
// cumulus. They come from packages on a CDN, so they arrive a couple of seconds
// after the world does and take over rendering when they land; until then, and
// if the fetch fails outright, the bloom composer above keeps drawing a normal
// (cloudless) sky rather than leaving a broken frame. ?vclouds=0 skips them.
//
// Takram computes atmospheric light and integrates the cloud layer.
// volclouds.js uses local island coordinates for weather and shadow lookup.
// ?cloudmode=legacy reproduces the global UV precision fault for comparison.
let volClouds = null;
let tweak = null;   // live tuning panel (P), built once the clouds land

// PREP SCREEN dismissal. The overlay in index.html covers the ~2 s synchronous world bake
// (JS is blocked, so it can only animate via CSS) and the async tail after it — the takram
// atmosphere LUTs and the first cloud raymarch, which is what actually made "game starts"
// feel laggy. Wait for steady frame times after the first live materials compile.
let cloudsUp = false, readyFired = false, readyFrames = 0;
let stableFrames=0,lastPrograms=-1,prepOverdue=false;
const prepStatus = (t) => { const el = document.getElementById('prep-status'); if (el) el.textContent = t; };
const markReady = () => {
  if (readyFired) return; readyFired = true;
  input.clearActions();
  if(!hud.clean&&fieldStart<0){
    if(isX15)hud.msg('Release from B-52',3200,'Space');
    else if(phys.grounded)hud.msg('Hold to lift off',3200,'X');
    else if(isHarrier)hud.msg(phys.vectorMode==='hover'?'Switch to forward flight':'Switch to hover',3000,'Space');
    else if(isHeli)hud.msg('Hold to hover',3000,'Space');
    else if(isB52)hud.msg('Nuclear bomb · One per flight',3400,'U');
    else if(drops)hud.msg('Drop bombs · Hold for salvo',3000,'Space');
    else if(pulses)hud.msg('Hold to fire',3000,'Space');
    else hud.msg('Next runway',2800,'T');
  }
  const el = document.getElementById('prep');
  if (!el) return;
  el.classList.add('gone');
  setTimeout(() => el.remove(), 800);
};
// hard backstop: never let the curtain hang, whatever happens to the async loads
setTimeout(()=>{prepOverdue=true;},9000);
setTimeout(markReady,12000);

if (new URLSearchParams(location.search).get('vclouds') !== '0') {
  import('./volclouds.js')
    .then(m => m.createVolumetricClouds({ renderer, scene, camera, sunDir: SUN_DIR, overlayScene: overlay }))
    .then(v => {
      volClouds = v;
      // Prime the depth-aware B-52 smoke pass before the first impact.
      if(isB52){
        syncNear(overlay,v.sceneDepth);
        renderer.compile(overlay,camera);
        primeDrop=true;
      }
      // The cloud composer takes over permanently. Release the fallback bloom
      // chain's full-resolution buffers instead of retaining/resizing both.
      if (composer) {
        for (const pass of composer.passes) pass.dispose?.();
        composer.dispose();
        composer = null;
      }
      // one console handle for the cloud system, whatever it is
      window.__clouds = v;
      // The ground has been unshadowed until now — the weather map only exists once
      // the cloud system does.
      if (!attachCloudShadow(v)) console.log('[flighfeel] no weather map: cloud shadows off');
      v.setSize(window.innerWidth, window.innerHeight);
      // The clouds copy the sun at construction rather than sharing the live vector, so
      // daynight has to push to them.
      dayNight.attachClouds(v);
      dayNight.update(0);
      console.log('[flighfeel] volumetric clouds active');
      cloudsUp = true;
      // The tuning panel (P) shares its shell with the HUD panel in panel.js. The game's own
      // resize path is passed in so the panel never computes sizes itself.
      const applyResize = () => v.setSize(window.innerWidth, window.innerHeight);
      return import('./tweakvol.js').then(t => { tweak = t.initVolTweakPanel({ vc: v, applyResize }); });
    })
    .catch(e => { console.error('[flighfeel] clouds failed:', e); cloudsUp = true; });
} else {
  cloudsUp = true;   // ?vclouds=0 — nothing async to wait on, lift after first frames
}
prepStatus('Loading atmosphere');
let lastDrawTime=0,primeDrop=false;
const draw = () => {
  // Cloud shadows recover world position from vViewPosition, so they need the view
  // matrix of the frame ABOUT TO BE DRAWN — hence here, past every camera update,
  // rather than back with the rest of the per-frame bookkeeping.
  camera.updateMatrixWorld();
  const capture=camera.userData;
  capture.wave=drops?.wave;
  capture.dimFlash=paused||chase.free||reduceMotion.matches||!input.flightMotion;
  const view=jump.active?jump.view:chase.view;
  const dropView=!jump.active&&drops?.following;
  capture.focus=jump.active?jump.focus:dropView?drops.focus:phys.pos;
  capture.radius=jump.active?jump.radius:isB52?32:isHeli?3.7:phys.isHeavy||isU2?17:phys.isJet?9.8:6.5;
  capture.helmet=!dropView&&view===3&&chase.director==='off'&&!chase.free;
  const inside=capture.helmet&&!jump.active&&!phys.crashed;
  // At 21 km the normal 50 cm near plane can quantize sea and bed
  // to the same depth. Use the empty space behind the aircraft in chase.
  const distance=camera.position.distanceTo(capture.focus);
  const tracking=chase.director!=='off'&&!chase.free&&(jump.active||!phys.crashed);
  const near=dropView ? .5 : tracking ? trackingNear(distance,capture.radius)
    : inside ? .16 : jump.active||chase.free||phys.crashed ? .5
    : .5+THREE.MathUtils.clamp(distance-19,0,12)*THREE.MathUtils.smoothstep(camera.position.y,3000,12000);
  const far=tracking?Math.max(45000,distance+1500):45000;
  if(isX15){
    const sky=world.sunSpr.parent;
    sky.position.copy(camera.position);
    sky.scale.setScalar(Math.max(1,(near+far)/(2*8500)));
  }
  if(camera.near!==near||camera.far!==far){camera.near=near;camera.far=far;camera.updateProjectionMatrix();}
  jump.occupant.draw(inside,camera.position.distanceToSquared(phys.pos),jump.active);
  capture.moving=!paused&&!reduceMotion.matches&&!!input.flightMotion&&!chase.free;
  capture.shot=100*(jump.active?1:0)+view+10*(chase.director==='off'?0:chase.director==='auto'?1:2)
    +(chase.free?30:0)+(phys.crashed?60:0);
  if(isHarrier||isX15)capture.heat=!jump.active&&!inside&&!phys.crashed&&capture.moving?plane.projectHeat?.(camera,phys):null;
  world.forest.cull(camera,world.sun);
  setCloudShadowView(camera);
  if (volClouds) {
    const restore=primeDrop?drops.prime():null;
    primeDrop=false;
    syncNear(overlay,volClouds.sceneDepth);
    volClouds.render(Math.min(.05,Math.max(0,simTime-lastDrawTime)));
    restore?.();
    lastDrawTime=simTime;
  }
  else if (composer) composer.render();
  else renderer.render(scene, camera);
  // Only the volumetric path composites the overlay itself. Every other path — the
  // plain bloom composer before the clouds finish loading, or no composer at all —
  // draws it here instead, or the ribbons would not exist on those paths at all now
  // that they no longer live in the world scene.
  if (!(volClouds && volClouds.handlesOverlay)) {
    const prev = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(overlay, camera);
    renderer.autoClear = prev;
  }
};

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (composer) composer.setSize(window.innerWidth, window.innerHeight);
  if (volClouds) volClouds.setSize(window.innerWidth, window.innerHeight);
});

// debug / test hook — enough surface to step & render headlessly in tests
const collisionPrevious=new THREE.Vector3(),collisionRotation=new THREE.Quaternion();
const sweepEnd=new THREE.Vector3(),sweepQ=new THREE.Quaternion();
const probeStart=new THREE.Vector3(),probeEnd=new THREE.Vector3(),terrainProbe=new THREE.Vector3();
const probeRotation=new THREE.Quaternion();
// Adjacent sweeps share endpoints. Only skip the first sample when the
// entire previous sweep cleared the same hull at this exact pose.
const clearPos=new THREE.Vector3(),clearQuat=new THREE.Quaternion();
let clearHull=null;
function collisionStep(dt,controls,wreck=false){
 collisionWorld.refresh(dt,phys.pos,jump.active?jump.pos:null);collisionPrevious.copy(phys.pos);collisionRotation.copy(phys.quat);
 const previousHeight=aircraftSurface(collisionPrevious.x,collisionPrevious.z).h;
 if(wreck)phys.wreckUpdate(dt);else phys.update(dt,controls);
 if(!wreck&&lastProbes!==flightProbes){
   lastProbes=flightProbes;coarseProbes=supportHull(flightProbes);
 }
 const probes=wreck?(phys.wreckContacts||flightProbes):distantPlane()?coarseProbes:flightProbes;
 let first=null;
 // Ground obstacles are local. Traffic also occupies three high-altitude lanes.
 const currentHeight=aircraftSurface(phys.pos.x,phys.pos.z).h;
 const nearGround=Math.min(collisionPrevious.y-previousHeight,phys.pos.y-currentHeight)<170;
 const candidates=nearGround||(phys.pos.y>1290&&phys.pos.y<1640)?collisionWorld.near(collisionPrevious,phys.pos,isB52?32:isHeavy||isU2?19:12):[];
 if(candidates.length)for(const c of probes){
  probeStart.fromArray(c).applyQuaternion(collisionRotation).add(collisionPrevious);
  probeEnd.fromArray(c).applyQuaternion(phys.quat).add(phys.pos);
  const hit=collisionWorld.sweep(probeStart,probeEnd,wreck?.025:.08,candidates);if(hit&&(!first||hit.fraction<first.fraction))first=hit;
 }
 if(first?.tree){
  first.yielded=strikeTree(first,phys.vel);
  if(first.yielded&&!wreck&&!phys.crashed&&first.label==='tree canopy'){
   const reach=first.tree.bounds,top=reach.max.y;
   const brush=(top-first.point.y)/Math.max(1,top-reach.min.y);
   const side=probeStart.copy(first.point).sub(phys.pos).applyQuaternion(probeRotation.copy(phys.quat).invert()).x;
   const outer=Math.abs(side)>(isB52?14:isHeavy||isU2?8:isJet&&!isX15&&!isHarrier?4.8:3.1);
   if(!isHeli&&!isFlyer&&(brush<.22||outer&&brush<.49)){
    // Let the wing comb through a crown. Keep the integrated motion so a
    // glance cannot pin the aircraft against a disappearing collider.
    phys.vel.multiplyScalar(1-.018-.065*brush);
    phys.angVel.y-=Math.sign(side)*(.06+.36*brush);
    phys.angVel.z-=Math.sign(side)*(.08+.45*brush);
    if(outer&&brush>.1&&phys.speed>25){
     const label=wreckage.shedSurface(plane,phys,side);
     if(label)onPartLost(label);
    }
    first=null;
   }
  }
 }
 if(first){
  const impact=resolveObstacle(phys,first,collisionPrevious,collisionRotation);
  if(!phys.crashed)phys.crashed='hit '+first.label;
  if(wreck&&impact.normalSpeed>2)phys.justWreckHit=Math.min(8,impact.normalSpeed);
 }
 if(wreck){const touching=supportWreck(phys,collisionWorld,candidates,probes);if(first||touching)phys.wreckDriver?.sync(phys);}
 // Body/wing contact uses each probe's terrain, not just the centre height.
 let nearTerrain=false;
 if(!wreck&&!phys.crashed&&nearGround&&!phys.grounded){
  // The generated terrain has broad features. Probe a neighbourhood larger than
  // the aircraft and retain a 25m guard before doing the detailed swept checks.
  let ceiling=Math.max(previousHeight,currentHeight,0);
  const reach=isB52?30:16;
  for(const dx of [-reach,reach])for(const dz of [-reach,reach])ceiling=Math.max(ceiling,surfaceAt(phys.pos.x+dx,phys.pos.z+dz).h);
  nearTerrain=Math.min(collisionPrevious.y,phys.pos.y)<ceiling+25;
 }
 if(!wreck&&!phys.crashed&&nearTerrain&&!phys.grounded){
  let firstFraction=Infinity,firstType='grass';
  const firstSample=clearHull===probes&&clearPos.equals(collisionPrevious)&&clearQuat.equals(collisionRotation)?1:0;
  clearHull=null;
  for(const c of probes){
   probeStart.fromArray(c).applyQuaternion(collisionRotation).add(collisionPrevious);
   probeEnd.fromArray(c).applyQuaternion(phys.quat).add(phys.pos);
   const steps=Math.max(1,Math.ceil(probeStart.distanceTo(probeEnd)/.6));
   for(let i=firstSample;i<=steps;i++){
    const fraction=i/steps;if(fraction>firstFraction)break;
    const p=terrainProbe.copy(probeStart).lerp(probeEnd,fraction),surface=surfaceAt(p.x,p.z),ground=Math.max(0,surface.h);
    if(p.y<ground-.025){
     let lo=Math.max(0,(i-1)/steps),hi=fraction;const type=surface.type;
     for(let j=0;j<7;j++){const mid=(lo+hi)/2,p=terrainProbe.copy(probeStart).lerp(probeEnd,mid);if(p.y<Math.max(0,surfaceAt(p.x,p.z).h))hi=mid;else lo=mid;}
     if(hi<firstFraction){firstFraction=hi;firstType=type;}break;
    }
   }
  }
  if(firstFraction===Infinity){
   clearPos.copy(phys.pos);clearQuat.copy(phys.quat);clearHull=probes;
  }else{
   sweepEnd.copy(phys.pos);sweepQ.copy(phys.quat);
   phys.pos.copy(collisionPrevious).lerp(sweepEnd,Math.max(0,firstFraction-.001));
   phys.quat.copy(collisionRotation).slerp(sweepQ,firstFraction);
   // A rectangular wing probe can touch before the actual tapered tip.
   // Confirm the hit against the current mesh before ending the flight.
   const hull=measureContacts(plane);
   const actual=crashContact(phys,hull);
   if(actual.gap>.08){
     phys.pos.copy(sweepEnd);phys.quat.copy(sweepQ);
     const next=crashContact(phys,hull);
     if(next.gap>.025)return;
     const fraction=firstFraction+(1-firstFraction)*actual.gap/Math.max(actual.gap,actual.gap-next.gap);
     phys.pos.copy(collisionPrevious).lerp(sweepEnd,fraction);
     phys.quat.copy(collisionRotation).slerp(sweepQ,fraction);
     firstType=next.type;
   }else firstType=actual.type;
   phys.crashed=firstType==='water'?'hit the water':'airframe struck the terrain';
  }
 }
}
function flightStep(dt,controls){
 if(isX15&&!jump.active){
   // A repeatable release-to-runway trajectory, independent of render FPS.
   const warp=phys.canWarp&&!controls.brake&&Math.max(Math.abs(controls.pitch),Math.abs(controls.roll),Math.abs(controls.yaw))<.045?phys.warp:1;
   phys.remainder+=Math.min(.1,dt)*warp;
   while(phys.remainder+1e-10>=1/120&&!phys.crashed){
     phys.remainder-=1/120;
     if(phys.pos.y>5000)phys.update(1/120,controls);
     else collisionStep(1/120,controls);
     if(warp>1&&!phys.canWarp){phys.remainder=0;break;}
   }
   return;
 }
 if(isJet&&!isX15&&!isU2&&!isHarrier)jetBalance(phys,plane);
 if(isHeavy){
   phys.engineBias=0;
   for(const e of plane.engines)if(e.engine.parent===e.wing&&e.wing.parent===plane.group)
     phys.engineBias+=e.s*(e.inner?1:2);
 }
 const count=Math.max(1,Math.ceil(Math.min(.1,dt)*120));
 const step=Math.min(.1,dt)/count;
 for(let i=0;i<count&&!phys.crashed;i++){
   if(controls===abandoned)abandoned.step(step);
   collisionStep(step,controls);
 }
}
function airDamage(){
 const speed=phys.speedFailureDue;
 if(!phys.pendingAirDamage&&!speed)return;
 phys.pendingAirDamage=false;
 phys.speedFailureDue=false;
 if(phys.crashed||phys.grounded||phys.damageCooldown)return;
 if(speed&&igniteJet(phys,plane)){
  phys.speedStress=0;phys.speedFailures++;
  phys.damageCooldown=1.6;
  sound.debrisImpacts([{pos:phys.pos,type:'metal',mag:4,mass:16}],camera);
  hud.msg('THRUST REDUCED · '+Math.round(100*phys.jetThrust)+'%',2900);
  return;
 }
 const label=wreckage.shedPart(plane,phys,speed);
 if(!label){
  phys.airDamageExhausted=wreckage.remainingAirParts(plane)===0;
  phys.damageCooldown=.25;
  return;
 }
 if(speed){phys.speedStress=0;phys.speedFailures++;}
 onPartLost(label);
 if(speed&&isFlyer)phys.damageCooldown=.18;
}
function onPartLost(label){
 phys.recordAirframeLoss();
 phys.airDamageExhausted=wreckage.remainingAirParts(plane)===0;
 flightProbes=aircraftProbes(measureParts(plane));
 sound.debrisImpacts([{pos:phys.pos,type:'metal',mag:3,mass:12}],camera);
 hud.msg(label+' LOST — STRENGTH '+Math.round(phys.structuralStrength*100)+'%',2600);
}
let stillTime=0;
function wreckStep(dt){
  if(remoteWreck){
    // Keep nearby jumper obstacle queries current even after the wreck sleeps.
    collisionWorld.refresh(dt,jump.pos,phys.pos);
    if(phys.wreckSettled)return;
    const count=Math.max(1,Math.ceil(dt*45));
    for(let i=0;i<count;i++)phys._wreckStep(dt/count);
    phys.wreckAge+=dt;
    return;
  }
  if(phys.wreckSettled&&stillTime>.5){
    if(jump.active)collisionWorld.refresh(dt,jump.pos,phys.pos);
    phys.wreckAge+=dt;
    return;
  }
  const count=Math.max(1,Math.ceil(Math.min(.1,dt)*120));
  for(let i=0;i<count;i++)collisionStep(Math.min(.1,dt)/count,null,true);
  stillTime=phys.wreckSettled&&!phys.justWreckHit?stillTime+dt:0;
  if(stillTime>.5){
    phys.vel.setScalar(0);phys.angVel.setScalar(0);phys.speed=phys.airspeed=0;
  }
}
function beginWreck() {
  stillTime=0;
  remoteWreck=distantPlane();
  phys.wreckContacts = remoteWreck?supportHull(flightProbes):measureContacts(plane);
  const speed = phys.vel.length();
  phys.startWreck(remoteWreck);
  const incoming=phys.vel.clone(),spin=phys.angVel.clone();
  // Transfer part of the strike before the impacted panel disappears.
  // The remaining contact is handled by the active solver on its first step.
  phys.resolveWreckContact(phys.crashImpact,.46);
  const hit=phys.crashImpact;
  if(wreckage.breakUp(plane,phys,speed,null,remoteWreck) && hit.gap<.15 && hit.type!=='water' && hit.source!=='obstacle'){
    // A snagged wing pulls aft until the spar tears. Limit the impulse by
    // both the incoming normal load and the available sliding speed.
    const arm=hit.lever.clone().applyQuaternion(phys.quat.clone().invert());
    const nose=arm.z<-1.2&&Math.abs(arm.x)<2;
    if((Math.abs(arm.x)>2||nose) && hit.normalSpeed>3){
      const slip=hit.velocity.clone().addScaledVector(hit.normal,hit.normalSpeed);
      const drag=Math.min(slip.length()*(nose&&hit.type!=='runway'?.19:.10),(hit.normalSpeed-3)*.95);
      slip.setLength(-drag);
      phys.vel.add(slip);
      // Bound the lever of the remaining wing root as the outer panel folds.
      arm.clampLength(0,4.7).cross(slip.applyQuaternion(phys.quat.clone().invert()));
      phys.angVel.addScaledVector(arm,isB52?.06:isHeavy?.105:.23).clampLength(0,isHeavy?4.8:8);
    }
  }
  if(plane.wreckCore&&!jump.active)jump.occupant.release(hit,incoming,spin);
  // Breakup removes parts without changing the remaining pose. Keep their
  // exact support points from the measurement immediately above.
  if(!remoteWreck)phys.wreckContacts = measureContacts(plane,phys.wreckContacts);
  else if(plane.wreckCore){
    const core=plane.wreckCore;
    if(!core.geometry.boundingBox)core.geometry.computeBoundingBox();
    const box=core.geometry.boundingBox;
    phys.wreckContacts=[];
    for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z])
      phys.wreckContacts.push(terrainProbe.set(x,y,z).applyMatrix4(core.matrix).toArray());
  }else if(plane.breakawayParts){
    // After losing a wing the original span cannot support the wreck.
    phys.wreckContacts=supportHull(aircraftProbes(measureParts(plane)));
  }
  input.throttle = 0;
  if(!jump.active)sound.crash();
  else sound.cue('boom',jump.pos.distanceTo(phys.pos));
  fx.impact(phys.crashImpact,Math.max(phys.crashImpact.normalSpeed,speed*.15),remoteWreck);
}
function wreckImpact() {
  const thud = phys.justWreckHit;
  if (!thud) return;
  phys.justWreckHit = 0;
  if(remoteWreck){
    if(phys.crashImpact)fx.groundFire.impact(phys.crashImpact,thud*2,true);
    return;
  }
  if (wreckage.breakUp(plane,phys,phys.vel.length())) {
    if(plane.wreckCore&&!jump.active)jump.occupant.release(phys.crashImpact,phys.vel,phys.angVel);
    phys.wreckContacts = measureContacts(plane);
    phys.wreckDriver?.begin(phys); // rebuild colliders only when a part actually separates
  }
  sound.debrisImpacts([{pos:phys.crashImpact?.point||phys.pos,type:phys.crashImpact?.type||'grass',mag:Math.min(6,thud),mass:160}],camera);
  fx.impact(phys.crashImpact,thud*2);
}

function updateDebris(dt){
  if(!jump.active)jump.occupant.update(dt);
  if(!wreckage.active)return;
  wreckage.update(dt,jump.active?jump.pos:phys.pos,jump.occupant.contacts);
  debrisEffects();
}
function debrisEffects() {
  sound.debrisImpacts(wreckage.hits,camera);
  for(const h of wreckage.hits){
    fx.groundFire.debris(h);
    fx.touchdown(h.pos,h.type,h.mag,.9,true,true);
  }
}

// Keep the centre of the debris field in view when the shell is gone.
// Ignore parts lost in flight, and downweight single fast outliers.
const wreckFocus=new THREE.Vector3(),wreckMean=new THREE.Vector3();
let trackingDebris=false;
function updateChase(dt){
  if(jump.active||(paused&&drops?.following))return;
  if(!plane.wreckCore||!phys.crashed){
    trackingDebris=false;
    chase.update(dt,phys,input);
    return;
  }
  if(!trackingDebris){wreckFocus.copy(phys.pos);trackingDebris=true;}
  if(!paused&&!chase.free){
    wreckMean.set(0,0,0);
    let total=0;
    for(const part of wreckage.bodies){
      if(!part.pivot.visible||part.age>phys.wreckAge+.25)continue;
      const p=part.pivot.position;
      const weight=Math.min(1.5,part.half.length())/(1+p.distanceToSquared(wreckFocus)/625);
      wreckMean.addScaledVector(p,weight);total+=weight;
    }
    if(total>0){
      wreckMean.divideScalar(total);
      // Losing the last distant panel should never whip the camera around.
      const gain=Math.min(1-Math.exp(-9*dt),dt*Math.max(12,phys.speed+8)/Math.max(.01,wreckMean.distanceTo(wreckFocus)));
      wreckFocus.lerp(wreckMean,gain);
    }
  }
  chase.update(dt,phys,input,wreckFocus);
}

window.__ff = {
  get wreckLOD(){return remoteWreck?'remote':'full';},
  phys, input, chase, reset, fx, pulses, jump, drops, trails, hud, sound, scene, camera, renderer, plane, world, wreckage, collisionWorld,
  heightAt, surfaceAt, RUNWAYS, seed: terrainSeed, planeBlob,
  updatePlaneVisual, measureParts, measureContacts, setPaused,
  step(dt) {
    updateControls(dt);
    prepareCrash();
    const controls = flightControls();
    // free cam and pause freeze the sim, as in the real loop. This has to be its OWN
    // branch: folding it into the `if (!phys.crashed)` condition drops the healthy
    // aeroplane into the else, which starts a wreck and drops it out of the sky.
    if (chase.free || paused) { /* frozen */ }
    else if (!phys.crashed) { flightStep(dt, controls); airDamage(); }
    else {
      if (!phys._wreck) beginWreck();
      else { wreckStep(dt); wreckImpact(); }
    }
    syncAssistThrottle();
    syncPlaneToPhysics();
    if (!chase.free && !paused) {
      updateWingFlex(dt);
      updatePlaneVisual(plane, jump.active?abandoned:input, phys, dt);
      updateDebris(dt);
    }
    updateChase(dt);
    if (!chase.free && !paused) {
      world.forest.advanceDamage(dt);
      if(!isHeli)trails.update(dt,phys);
    }
    if (!chase.free && !paused) fx.update(dt, phys);
    if (!chase.free && !paused) updateFlightFX(dt);
    if(paused&&jump.active)jump.frame(dt);
    world.update(jump.active ? jump.pos : chase.free ? chase.camera.position : drops?.following ? drops.focus : phys.pos, simTime += (!chase.free && !paused ? dt : 0),phys.wind);
    if(!jump.active)hud.update(phys, input, dayNight.state);
  },
  render() { draw(); },
};

reset();
const layout=new URLSearchParams(location.search).get('view');
if(layout==='minimal'||layout==='cinema')setDisplay(layout==='minimal'?1:2);

const clock = new THREE.Clock();
let simTime = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta());
  updateControls(dt);
  prepareCrash();

  // The free camera FREEZES the simulation. An inspection camera you have to chase a
  // moving aeroplane with is not an inspection camera, and leaving the aircraft flying
  // itself while you look elsewhere just means finding it crashed when you come back.
  const frozen = !readyFired || chase.free || paused;
  if(frozen)sound.pulseTone(false);
  // world time only feeds animation — ground drift, scatter sway, water, runway lights —
  // and terrain streaming ignores it, so holding it still is safe and stops the sea too
  if (!frozen) simTime += dt;
  // the sky holds still with everything else when paused or in the free camera — a pause
  // you can watch the sun set through is not a pause
  if (!frozen) dayNight.update(dt);
  // Two multiplies. The cloud-width slider rewrites the tile size and the island pin
  // live, and shadows that lag those by a frame land in a different place from the
  // clouds casting them, which is the one failure mode that reads as a bug.
  if (volClouds) syncCloudShadow(volClouds);
  const controls = flightControls();
  // flightStep already subdivides to at most 1/120 s per collision sweep.
  if (!frozen && !phys.crashed) flightStep(dt, controls);

  if (!frozen) airDamage();
  syncAssistThrottle();

  if (phys.justGearMoved) {
    phys.justGearMoved = false;
    sound.gearMove();
    hud.msg(phys.gearDown ? 'GEAR DOWN' : 'GEAR UP', 1100);
  }
  if (phys.justFlapsMoved) {
    phys.justFlapsMoved = false;
    if (sound.flapMove) sound.flapMove();
    hud.msg(phys.flapSetting ? `FLAPS ${phys.flapSetting}` : 'FLAPS UP', 1100);
  }
  if (phys.justTouchedDown != null) {
    const sink = phys.justTouchedDown;
    phys.justTouchedDown = null;
    sound.touchdown(sink);
    fx.landing(phys,sink);
    hud.msg(landingReport(phys, sink), 3800);
  }
  if (frozen && phys.crashed) {
    // a pause that leaves the wreck tumbling is not a pause. The impact branch below is
    // skipped too, so pausing mid-crash does not spawn debris and a bang while stopped.
  } else if (phys.crashed && !phys._wreck) {
    // impact moment: the airframe becomes a tumbling wreck — no auto-reset,
    // the crash plays out where it happened (R / T to fly again)
    beginWreck();
    // no screen flash: a full-screen white wash is the one thing that reads as a rendering
    // fault rather than an impact, and it hides the crash you actually want to watch
    const reason = typeof phys.crashed === 'string' ? phys.crashed.toUpperCase() : '';
    hud.msg(reason ? `Restart · ${reason}` : 'Restart', 8000,'R');
  } else if (phys.crashed) {
    wreckStep(dt);
    wreckImpact();
  }

  sound.setBrake((!isX15||phys.grounded)&&!isHeli&&input.brake&&!jump.active);
  syncPlaneToPhysics();
  // FROZEN STOPS EVERYTHING THAT MOVES ON ITS OWN, and no more than that. The camera and
  // the terrain streamer keep running below, because you still want to look around while
  // stopped — and in free flight the streamer is the only thing loading ground under you.
  if (!frozen) {
    updateWingFlex(dt);
    updatePlaneVisual(plane, jump.active?abandoned:input, phys, dt);
    updateDebris(dt);
  }
  updateChase(dt);
  if (!frozen) {
    world.forest.advanceDamage(dt);
    if(!isHeli)trails.update(dt, phys);
    fx.update(dt, phys);
    updateFlightFX(dt);
  }
  // stream terrain around the CAMERA in free flight, or you fly a few km out and the
  // island stops loading under you
  if(paused&&jump.active)jump.frame(dt);
  world.update(jump.active ? jump.pos : chase.free ? chase.camera.position : drops?.following ? drops.focus : phys.pos, simTime,phys.wind);
  if(!readyFired){
    // Prime the collision cache and draw live exhaust/trail materials behind
    // the curtain. Keep the aircraft and gameplay clock at the spawn point.
    collisionWorld.refresh(dt,phys.pos);
    if(cloudsUp&&readyFrames<6){
      updatePlaneVisual(plane,input,phys,1/60);
      if(!isHeli)trails.update(1/60,phys);
      fx.update(1/60,phys);
    }
  }
  updatePlaneShadowCulling();
  if(plane.wreckCore)planeBlob.mesh.visible=false;
  else planeBlob.update(phys.pos, _maxVisAGL, phys.quat, phys.surfaces);
  sound.update(dt, phys);
  if(!jump.active)hud.update(phys, input, dayNight.state);
  // the panel needs no per-frame tick: every control writes into the params object the
  // cloud pass already re-reads each frame

  if(cloudsUp&&!readyFired&&readyFrames<3){
    // The loading timeout can fire between any two frames. Never leave
    // the preview canopy in the scene while waiting for the next one.
    try{jump.prime(readyFrames);draw();}
    finally{jump.endPrime();}
  }else draw();

  if (cloudsUp && !readyFired) {
    const programs=renderer.info.programs.length;
    stableFrames=dt<.04&&programs===lastPrograms?stableFrames+1:0;
    lastPrograms=programs;
    const terrain=world.terrain.ownsCoast&&world.terrain.stats();
    const warm=++readyFrames>=6&&(stableFrames>=3||readyFrames>=16);
    if(warm&&(phys.attached||!terrain||terrain.nearReady||prepOverdue))markReady();
    else prepStatus('Refining nearby terrain');
  }
});
