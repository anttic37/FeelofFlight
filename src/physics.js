import { crashContact } from './crash-contact.js';
import {resetSpeedDamage,speedLoad,speedLimits} from './overspeed.js';
import * as THREE from 'three';
import { fbm1 } from './noise.js';

// Arcade-sim rigid body: thrust, drag, lift(AoA), gravity + torques from control
// surfaces, aerodynamic stability and damping. Body axes: forward -Z, up +Y, right +X.
// Ground mode: wheels snap to the surface, tires grip laterally, rudder steers,
// elevator keeps q-scaled authority so the plane rotates off naturally.

const G = 9.81;
const RHO = 1.225;

// Continuous ISA approximation in metres MSL, not height over local terrain.
// Kept opt-in so the four existing aircraft keep their original handling.
export function densityRatio(y){
  const h=Math.max(0,y);
  return h<11000 ? (1-.0065*h/288.15)**4.256 : .29708*Math.exp((11000-h)/6342);
}
function updateU2AirData(p,sigma=densityRatio(p.pos.y)){
  const temperature=Math.max(216.65,288.15-.0065*Math.max(0,p.pos.y));
  p.mach=p.airspeed/Math.sqrt(401.87*temperature);
  p.equivalentSpeed=p.airspeed*Math.sqrt(sigma);
}
// Light game load for the short island strips. Moments use the same
// reference dynamic pressure as the rest of the fixed-wing fleet.
export function configureB52(p){
  Object.assign(p,{isJet:true,isB52:true,mass:109000,wingArea:372,clSlope:5.25,clBias:.21,
    stallAoA:.244,cd0:.018,inducedK:.049,maxThrust:446000,trim:.073,
    rollDamp:38200,ailPower:13400,pitchStab:56000,pitchDamp:46200,elevPower:16800,
    yawDamp:54600,yawStab:57000,rudPower:9900,stallBreak:91500});
  p.inertia.set(41200,68300,49800);
}
export function configureU2(p){
  Object.assign(p,{isJet:true,isU2:true,mass:9400,wingArea:93,clSlope:5.45,clBias:.105,
    stallAoA:.235,cd0:.0155,inducedK:.035,maxThrust:76000,trim:.078,
    rollDamp:20800,ailPower:9900,pitchStab:36000,pitchDamp:23500,elevPower:12000,
    yawDamp:26600,yawStab:31000,rudPower:6600,stallBreak:64500});
  p.inertia.set(11200,18700,13100);
}
export function startU2(p){
  // Let the player test the thin-air envelope immediately. T still starts on wheels.
  const y=21360,speed=210;
  p.resetTo({x:0,z:8100,y,yaw:0,speed,grounded:false,gearDown:false});
  p.sampleWind(p.altitude);
  p.vel.add(p.wind);p.speed=p.vel.length();p.airspeed=speed;
  const sigma=densityRatio(y);
  updateU2AirData(p,sigma);
  const q=.5*RHO*sigma*speed*speed,cl=p.mass*G/(q*p.wingArea);
  p.throttle=q*p.wingArea*(p.cd0+p.inducedK*cl*cl)/(p.maxThrust*sigma**.85);
}

// air spawn speed. The spawn POSITION is a random bearing off the coast (see reset), so this
// is a cruise entry rather than a final-approach speed.
const SPAWN_SPEED = 106;
export const {caution:SPEED_CAUTION,red:SPEED_LIMIT}=speedLimits('mustang');

// The first detent uses half of the total available boost.
export const OD_GAIN = 0.50;
export const BOOST_GRACE = 5;

const GEAR_TIME = 1.6;      // s to extend/retract
const STANCE_PITCH = 0.10;  // taildragger nose-up at rest
const FLAP_TIME = 1.2;      // s full travel up <-> full

// steady wind: velocity of the AIR MASS in world frame — 4.2 m/s FROM the
// southwest, i.e. the air moves toward the northeast (+x, -z)
const WIND_X = 3.0, WIND_Z = -2.9;
const WINGSPAN = 11;        // ground-effect fade height

// Where a WRECK actually touches, in body axes (fwd -Z, up +Y, right +X). The airframe is
// ~11 m across and ~8 m long, and treating it as a point meant a wing could be buried in a
// hillside while the centre sat politely 0.9 m above the ground under it. These are also the
// lever arms the contact response torques about, which is what lets a tip dig in and throw
// the thing over rather than everything pivoting about the centre of mass.
const WRECK_CONTACTS = [
  [0, -0.2, -4.2],   // nose
  [0, 0.35, 3.6],    // tail
  [-5.5, 0.1, 0.2],  // left tip
  [5.5, 0.1, 0.2],   // right tip
  [0, -0.9, 0],      // belly
];

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

function lowestSupport(points, ux, uy, uz) {
  let lowest = Infinity;
  for (const point of points) {
    lowest = Math.min(lowest, point[0] * ux + point[1] * uy + point[2] * uz);
  }
  return lowest;
}

export class FlightModel {
  constructor(surfaceAt,flyer=false) {
    this.isFlyer=flyer;
    this.surfaceAt = surfaceAt;

    // airframe
    this.mass = 1000;
    this.wingArea = 16;
    this.clSlope = 4.2;        // per radian
    this.stallAoA = 0.32;      // ~18 deg
    this.cd0 = 0.0105;
    this.inducedK = 0.07;
    this.maxThrust = 5200;
    this.overdrive = 0;   // 0..1 spooled, 1 = the extra OD_GAIN is fully in
    this.inertia = new THREE.Vector3(3200, 4800, 1600); // pitch, yaw, roll

    // control effectiveness / stability (torques at reference q)
    this.elevPower = 6500;
    this.ailPower = 7800;
    this.rudPower = 2600;
    this.pitchStab = 9000;
    this.stallBreak = 38000;   // extra nose-down past the stall
    this.yawStab = 15000;
    this.dihedral = 1200; // sideslip rolls the plane into the turn (kept at the regression-tested value)
    this.pitchDamp = 9000;
    this.yawDamp = 12000;
    this.rollDamp = 5200;
    this.trim = 0.10;          // built-in elevator trim → hands-off ~level at cruise
    this.gustDepth = 0.35;     // slow wind magnitude modulation (fraction of steady)
    this.oroBoost = 0.9;       // extra turbulence approaching terrain (fraction, at 15 m AGL)

    // state
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.angVel = new THREE.Vector3(); // body frame, rad/s
    this.throttle = 0.65;              // actual (spooled)
    this.time = 0;

    // flaps
    this.flapSetting = 0;              // 0 up | 1 half | 2 full
    this.flapTransit = 0;              // 0..1 eased actual position
    this.justFlapsMoved = false;       // integrator clears
    this.flapBuffet = 0;               // 0..1 shake: flaps out past blowback speed

    // wind (steady + slow gusts), exposed for the HUD
    this.wind = new THREE.Vector3(WIND_X, 0, WIND_Z);
    this.airspeed = 0;

    // structural
    this.overG = 0;                    // 0..1 instantaneous past 4.5 g
    this.damageCooldown = 0; this.pendingAirDamage = false;
    this.structuralStrength = 1; this.airbornePartsLost = 0; this.airDamageExhausted = false;
    this.resetAeroSurfaces();
    this.stress = 0;                   // 0..1 accumulated — 1 sheds an eligible part
    this.overspeed = 0;                // 0..1 past ~Vne

    // gear / ground
    this.gearDown = false;
    this.gearTransit = 0;              // 0 up .. 1 down
    this.grounded = false;
    this.onRunwaySurface = false;
    this.justTouchedDown = null;       // sink m/s on touchdown frame; integrator clears
    this.justGearMoved = false;        // integrator clears
    this._groundContact = null;        // optional model-measured geometry; old aircraft keep their tuning
    this._stancePitch = STANCE_PITCH;
    // grounded attitude is authoritative in yaw/pitch/bank, rebuilt into quat
    this._gYaw = 0; this._gPitch = 0; this._gBank = 0;

    // readouts
    this.speed = 0;
    this.aoa = 0;
    this.gLoad = 1;
    this.stalled = false;
    this.stallMargin = 0;              // 0..1 approaching the break — pre-stall warning
    this.crashed = false;              // false | reason string

    this._tmp = {
      v: new THREE.Vector3(), v2: new THREE.Vector3(), v3: new THREE.Vector3(),
      va: new THREE.Vector3(), // air-relative velocity, world frame
      q: new THREE.Quaternion(), force: new THREE.Vector3(), torque: new THREE.Vector3(),
      e: new THREE.Euler(0, 0, 0, 'YXZ'),
    };

    if(flyer){
      // Playable low-speed envelope for the fabric biplane and fixed skids.
      // 1903 dimensions and loaded mass. Incidence and camber contribute
      // lift even with level skids. Power limits thrust as speed builds.
      this.mass=347.45;this.wingArea=47.38;this.cd0=.032;this.maxThrust=785;
      this.clBias=.27;this.stallAoA=.226;this.stallBreak=17600;
      this.trim=.134;this.ailPower=3050;this.rudPower=2060;
      this.inertia.set(2300,3800,1720);
    }
    this.reset();
  }

  // Contact points in plane.group coordinates, measured with gear DOWN and controls neutral.
  // main is one main tire's bottom point; its x coordinate is mirrored for the other wheel.
  // Optional supportPoints {mainPort,mainStarboard,tail} are compact arrays of actual tire
  // hull vertices. They capture rounded tire support as the attitude changes, rather than
  // rotating a fixed bottom point that no longer lies at the bottom after pitching.
  // This only configures ground placement: masses, forces and aerodynamic tuning stay intact.
  configureAirframe(contact) {
    if (contact == null) {
      this._groundContact = null;
      this._stancePitch = STANCE_PITCH;
      return this;
    }
    const point = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
    if (!point(contact.main) || !point(contact.tail) ||
        !Number.isFinite(contact.bellyHeight) || contact.bellyHeight <= 0 ||
        (contact.tail[2] - contact.main[2]) * (contact.tricycle ? -1 : 1) <= 1e-4) {
      throw new TypeError('groundContact requires finite main/third wheel points in gear order and positive bellyHeight');
    }
    let supportPoints = null;
    if (contact.supportPoints != null) {
      supportPoints = {};
      for (const name of ['mainPort', 'mainStarboard', 'tail']) {
        const points = contact.supportPoints[name];
        if (!Array.isArray(points) || !points.length || !points.every(point)) {
          throw new TypeError(`groundContact.supportPoints.${name} requires finite [x,y,z] points`);
        }
        supportPoints[name] = points.map(value => [...value]);
      }
    }
    this._groundContact = {
      main: [...contact.main], tail: [...contact.tail], bellyHeight: contact.bellyHeight,
      supportPoints,
    };
    // Rotating around +X sends body +Z downward: equal world tire heights solve this angle.
    const direction=contact.tricycle ? -1 : 1;
    this._stancePitch = Math.atan2(direction*(contact.tail[1] - contact.main[1]), direction*(contact.tail[2] - contact.main[2]));
    if (supportPoints) {
      const difference = pitch => {
        const uy = Math.cos(pitch), uz = -Math.sin(pitch);
        const mainY = Math.min(lowestSupport(supportPoints.mainPort, 0, uy, uz),
          lowestSupport(supportPoints.mainStarboard, 0, uy, uz));
        return mainY - lowestSupport(supportPoints.tail, 0, uy, uz);
      };
      // Solve once at model configuration, not each simulation step. The prior point
      // estimate brackets ordinary taildraggers; a wider interval supports other layouts.
      let lo = Math.max(-1.2, this._stancePitch - .25);
      let hi = Math.min(1.2, this._stancePitch + .25);
      if (difference(lo) > 0 || difference(hi) < 0) { lo = -1.2; hi = 1.2; }
      if (difference(lo) <= 0 && difference(hi) >= 0) {
        for (let i = 0; i < 48; i++) {
          const middle = (lo + hi) * .5;
          if (difference(middle) < 0) lo = middle;
          else hi = middle;
        }
        this._stancePitch = (lo + hi) * .5;
      }
    }
    return this;
  }

  get stancePitch() { return this._stancePitch; }

  groundHeight(quat = this.quat, gearTransit = this.gearTransit) {
    const contact = this._groundContact;
    if (!contact) return gearTransit > 0.5 ? 1.55 : 0.9;
    const { x, y, z, w } = quat;
    // World-up projection of each body axis. This includes bank and is yaw independent.
    const ux = 2 * (x * y + w * z);
    const uy = 1 - 2 * (x * x + z * z);
    const uz = 2 * (y * z - w * x);
    let mainY, tailY;
    if (contact.supportPoints) {
      const supports = contact.supportPoints;
      mainY = Math.min(this.surfaces.wingPort ? lowestSupport(supports.mainPort, ux, uy, uz) : Infinity,
        this.surfaces.wingStarboard ? lowestSupport(supports.mainStarboard, ux, uy, uz) : Infinity);
      tailY = lowestSupport(supports.tail, ux, uy, uz);
    } else {
      const main = contact.main, tail = contact.tail;
      mainY = uy * main[1] + uz * main[2] - Math.abs(ux * main[0]);
      tailY = ux * tail[0] + uy * tail[1] + uz * tail[2];
      if(this.isFlyer)tailY-=Math.abs(ux*main[0]); // both skid heels touch
    }
    const belly = Math.max(0, contact.bellyHeight * uy);
    const wheels = Math.max(belly, -mainY, -tailY);
    // The gear cannot change the body's contact clearance discontinuously at half travel.
    return belly + (wheels - belly) * clamp(gearTransit, 0, 1);
  }

  reset() {
    // SOMEWHERE ELSE EVERY TIME. This used to put you 1.55 km out on final for RUNWAYS[0],
    // squared up with the strip, so every flight opened with the landing you had not made yet
    // already framed in the windscreen — and the island only ever seen from one bearing. Now
    // it is a random bearing at a random distance off the coast, nose pointed at the land but
    // deliberately not down anybody's runway: finding a strip is part of the flight. T still
    // spawns you on a threshold when you want to practise the landing itself.
    const a = Math.random() * Math.PI * 2;
    const dist = 3400 + Math.random() * 2400;          // 3.4-5.8 km out, so the island is a
    const x = Math.cos(a) * dist, z = Math.sin(a) * dist; // shape on the horizon, not a wall
    // high enough that the bearing can cross a peak without the spawn being inside it
    const ground = Math.max(0, this.surfaceAt(x, z).h);
    this.pos.set(x, ground + 320 + Math.random() * 160, z);
    // yaw 0 faces -Z, so forward is (-sin y, -cos y) and atan2(x, z) points back at the
    // origin. Offset by up to +-35 degrees so you arrive at an angle rather than dead-on.
    const yaw = Math.atan2(x, z) + (Math.random() - 0.5) * 1.2;
    const entry=this.isFlyer?13.8:SPAWN_SPEED;
    this.quat.setFromEuler(new THREE.Euler(this.cruisePitch(entry), yaw, 0, 'YXZ'));
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    // spawn at SPAWN_SPEED of AIRSPEED — drift with the air mass so the tuned
    // cruise feel is identical whatever the wind is doing right now
    this.vel.set(this.wind.x + fx * entry, 0, this.wind.z + fz * entry);
    this.angVel.set(0, 0, 0);
    this.throttle = 0.65;
    this.speed = this.vel.length();
    this.airspeed = this.vel.distanceTo(this.wind);
    if(this.isU2)updateU2AirData(this);
    this.aoa = 0;
    this.overdrive = 0;
    this.crashed = false;
    this.stalled = false;
    this.stallMargin = 0;
    this.flyerGust=this.flyerShear=0;
    this.gLoad = 1;
    this.gearDown = this.isFlyer;
    this.gearTransit = this.isFlyer?1:0;
    this.grounded = false;
    this.onRunwaySurface = false;
    this.justTouchedDown = null;
    this.justGearMoved = false;
    this._gYaw = 0; this._gPitch = 0; this._gBank = 0;
    this.flapSetting = 0;
    this.flapTransit = 0;
    this.justFlapsMoved = false;
    this.flapBuffet = 0;
    this.overG = 0; this.stress = 0; this.overspeed = 0;
    this.damageCooldown = 0; this.pendingAirDamage = false;
    this.structuralStrength = 1; this.airbornePartsLost = 0; this.airDamageExhausted = false;
    this.resetAeroSurfaces();
    this._wreck = false; this.justWreckHit = 0; this.wreckSettled = false;
    this.crashImpact = null; this.wreckAge = 0; this._wreckHitCd = 0;
    this.wreckContacts = null;   // the aeroplane is whole again
    if (this.wreckDriver) this.wreckDriver.end();
  }

  sampleWind(agl,out=this.wind,time=this.time) {
    // wind: steady SW breeze + slow gusts (magnitude ±35%, heading wander ±10°),
    // eased down through the boundary layer — ~57% strength at the surface, full
    // by 60 m AGL. Keeps every strip landable and the low phugoid dip gentle.
    const bl = clamp(agl / 60, 0, 1);
    const gustM = (1 + this.gustDepth * fbm1(time * 0.11, 7)) * (0.55 + 0.45 * bl * bl * (3 - 2 * bl));
    const gustA = 0.175 * fbm1(time * 0.08, 8);
    const cga = Math.cos(gustA), sga = Math.sin(gustA);
    out.set((WIND_X * cga + WIND_Z * sga) * gustM, 0, (WIND_Z * cga - WIND_X * sga) * gustM);
  }

  get flyerRPM(){
    return this.crashed || !this.surfaces.propeller ? 0 : (295+725*Math.sqrt(this.throttle*(1+OD_GAIN*this.overdrive)))*Math.sqrt(this.engineHealth);
  }
  get powerFactor(){
    return (1+OD_GAIN*this.overdrive)*this.engineHealth;
  }
  get enginePower(){
    return this.crashed?0:this.throttle*this.powerFactor;
  }
  updateBoost(dt,request=0){
    const target=this.surfaces.propeller&&this.engineHealth>0?clamp(request,0,1):0;
    // Both detents have a finite spool-up. A release shuts the bypass
    // immediately so the last fraction of a safe burst stays safe.
    this.overdrive=Math.min(target,this.overdrive+dt);
    if(this.overdrive<=.5||this.throttle*(1+OD_GAIN*this.overdrive)<=1.25){
      this.boostTime=0;
      return;
    }
    this.boostTime+=dt;
    const excess=Math.min(dt,this.boostTime-BOOST_GRACE);
    if(excess<=1e-9)return;
    const wear=this.isFlyer?.32:this.isHeli?.21:this.isHeavy?.11:this.isJet?.13:.16;
    this.engineHealth=Math.max(0,this.engineHealth-excess*wear*(2*this.overdrive-1));
    if(!this.engineHealth)this.overdrive=0;
  }
  cruisePitch(speed,y=this.pos.y){
    if(this.isU2||this.isB52)speed*=Math.sqrt(densityRatio(y));
    return (this.mass*G/(.5*RHO*speed*speed*this.wingArea)-(this.clBias||0))/this.clSlope;
  }

  resetTo({ x, z, y, yaw, speed, grounded, gearDown }) {
    const t = this._tmp;
    this.resetAeroSurfaces();
    this.gearDown = this.isFlyer||!!gearDown;
    this.gearTransit = this.gearDown ? 1 : 0;
    this.grounded = !!grounded;
    const surf = this.surfaceAt(x, z);
    const contact = Math.max(0, surf.h);
    this._gYaw = yaw || 0;
    this._gPitch = this.grounded ? this.stancePitch : 0; // sit on the tailwheel from frame one
    this._gBank = 0;
    const cruisePitch = !grounded && speed>(this.isFlyer?12:75) ? this.cruisePitch(speed,y) : 0;
    this.quat.setFromEuler(t.e.set(this._gPitch+cruisePitch, this._gYaw, 0,'YXZ'));
    const gearH = this.groundHeight();
    this.pos.set(x, this.grounded ? contact + gearH : (y != null ? y : contact + 170), z);
    const fwd = t.v.set(0, 0, -1).applyQuaternion(this.quat);
    if(cruisePitch)fwd.set(-Math.sin(this._gYaw),0,-Math.cos(this._gYaw));
    this.vel.copy(fwd).multiplyScalar(speed || 0);
    if(this.isFlyer&&!grounded){this.sampleWind(this.altitude);this.vel.add(this.wind);}
    this.angVel.set(0, 0, 0);
    this.throttle = this.grounded ? 0 : 0.65;
    this.speed = this.vel.length();
    this.airspeed = this.vel.distanceTo(this.wind);
    if(this.isU2)updateU2AirData(this);
    this.aoa = 0;
    this.overdrive = 0;
    this.crashed = false;
    this.stalled = false;
    this.stallMargin = 0;
    this.flyerGust=this.flyerShear=0;
    this.gLoad = 1;
    this.justTouchedDown = null;
    this.justGearMoved = false;
    this.onRunwaySurface = surf.type === 'runway';
    this.flapSetting = 0;
    this.flapTransit = 0;
    this.justFlapsMoved = false;
    this.flapBuffet = 0;
    this.overG = 0; this.stress = 0; this.overspeed = 0;
    this.damageCooldown = 0; this.pendingAirDamage = false;
    this.structuralStrength = 1; this.airbornePartsLost = 0; this.airDamageExhausted = false;
    this._wreck = false; this.justWreckHit = 0; this.wreckSettled = false;
    this.crashImpact = null; this.wreckAge = 0; this._wreckHitCd = 0;
    this.wreckContacts = null;   // the aeroplane is whole again
    if (this.wreckDriver) this.wreckDriver.end();
  }

  // ---- wreck: after a crash the airframe becomes a tumbling rigid body ----
  // It bounces, skids and settles where it fell instead of freezing/teleporting.
  // R / T reset as usual. Incoming momentum and actual contact drive the motion.
  resetAeroSurfaces() {
    resetSpeedDamage(this);
    this.engineHealth=1;
    this.wingLoad=this.speedBrake=0;
    this.boostTime=this.overdrive=0;
    this.surfaces = {wingPort:1,wingStarboard:1,stabilizerPort:1,stabilizerStarboard:1,
      fin:1,aileronPort:1,aileronStarboard:1,elevatorPort:1,elevatorStarboard:1,
      flapPort:1,flapStarboard:1,rudder:1,propeller:1};
  }

  recordAirframeLoss() {
    this.airbornePartsLost++;
    this.structuralStrength *= .9;
    // One successful physical detachment per event. Short randomized pauses
    // shrink with remaining strength; never spend strength on a failed spawn.
    this.damageCooldown = Math.random() * 2 * this.structuralStrength;
  }

  startWreck(simple=false) {
    if (this._wreck) return;
    this._wreck = true;
    this.crashImpact = this.crashImpact?.source === "obstacle" ? this.crashImpact : crashContact(this);
    this.wreckAge = 0; this._wreckHitCd = .15;
    this.throttle = 0; this.overdrive = 0;
    // Carry linear and angular momentum into the solver. Contact supplies torque.
    this.justWreckHit = 0;
    if (!simple && this.wreckDriver) this.wreckDriver.begin(this);
  }

  wreckUpdate(dt) {
    if (this.wreckDriver && this.wreckDriver.step(this, dt)) return;
    this.wreckAge += dt;
    const steps = Math.max(1, Math.ceil(Math.min(dt,.1) * 120));
    for (let i=0;i<steps;i++) this._wreckStep(Math.min(dt,.1)/steps);
  }

  // Unit-mass impulse at the actual contact. Velocity is world-space,
  // angular velocity and the diagonal inverse inertia are body-space.
  resolveWreckContact(hit, fraction=1) {
    if (hit.source==='obstacle' || hit.gap>.08 || hit.normalSpeed<=0) return;
    const water=hit.type==='water';
    const t=this._tmp, w=this.angVel, n=hit.normal, r=hit.lever;
    const wings=this.surfaces.wingPort+this.surfaces.wingStarboard;
    const inv=t.va.set(.21,.12,.19+.22*(2-wings)**2);
    const inverse=t.q.copy(this.quat).invert();
    const impulse=(dir,speed,limit)=>{
      const arm=t.v.crossVectors(r,dir).applyQuaternion(inverse);
      const turn=t.torque.copy(arm).multiply(inv);
      const j=Math.min(limit,speed/(1+arm.dot(turn)));
      this.vel.addScaledVector(dir,j);
      w.addScaledVector(turn,j);
      return j;
    };
    const runway=hit.type==='runway';
    const bounce=Math.min(1,Math.max(0,(hit.normalSpeed-1)/5))*(water?0:runway?.16:.09);
    const push=impulse(n,hit.normalSpeed*(1+bounce)*fraction,Infinity);
    // Slip includes the rotational velocity of the nose or wing that caught.
    const slip=t.force.crossVectors(t.v2.copy(w).applyQuaternion(this.quat),r).add(this.vel);
    slip.addScaledVector(n,-slip.dot(n));
    const speed=slip.length();
    if(speed>1e-5)impulse(slip.multiplyScalar(-1/speed),speed,push*(water?.54:runway?.36:.78));
    w.clampLength(0,9);
  }

  _wreckStep(dt) {
    this._wreckHitCd = Math.max(0,(this._wreckHitCd || 0)-dt);
    const t = this._tmp;
    this.vel.y -= G * dt;
    this.vel.multiplyScalar(Math.max(0, 1 - dt * 0.2)); // battered-airframe drag
    this.pos.addScaledVector(this.vel, dt);
    const w = this.angVel;
    const wMag = w.length();
    if (wMag > 1e-6) {
      const axis = t.v.copy(w).divideScalar(wMag);
      this.quat.multiply(t.q.setFromAxisAngle(axis, Math.min(wMag, 9) * dt)).normalize();
    }
    // Re-measured after every fracture. A missing wing cannot prop up the wreck.
    const hit=crashContact(this,this.wreckContacts||WRECK_CONTACTS);
    const water=hit.type==='water', deepest=-hit.gap-(water?.5:0);
    this.grounded=deepest>=0&&!water;
    if(deepest>=0){
      if(this._wreckHitCd===0 && hit.normalSpeed>2){
        this.crashImpact=hit;
        this.justWreckHit=Math.min(8,hit.normalSpeed*.7);
        this._wreckHitCd=.18;
      }
      this.pos.y+=deepest;
      this.onRunwaySurface=hit.type==='runway';
      if(water){
        // Water progressively arrests the lowest moving point, then damps the body.
        this.resolveWreckContact(hit,.32);
        this.vel.y=Math.max(0,this.vel.y);
        this.vel.multiplyScalar(Math.exp(-dt*2.6));
        w.multiplyScalar(Math.exp(-dt*3));
      }else{
        this.resolveWreckContact(hit);
        const quiet=this.vel.lengthSq()<2 && w.lengthSq()<1;
        w.multiplyScalar(Math.exp(-dt*(quiet?8:1.15)));
        if(quiet)this.vel.multiplyScalar(Math.exp(-dt*4));
      }
    }else w.multiplyScalar(Math.exp(-dt*.32));
    this.speed = this.vel.length();
    this.airspeed = this.speed;
    this.gLoad = 1;
    this.stalled = false;
    this.stallMargin = 0;
    this.flyerGust=this.flyerShear=0;
    this.overspeed = 0;
    // "resting on the ground" is now a contact test rather than a height test: deepest is the
    // penetration of whichever part is lowest, so >= -0.05 means something is actually
    // touching. w is re-read because the tumble above may have changed it since wMag.
    this.wreckSettled = deepest >= -0.05 && this.speed < 0.7 && w.length() < 0.4;
  }

  toggleGear() {
    if (this.grounded || this.isFlyer) return;
    this.gearDown = !this.gearDown;
    this.justGearMoved = true;
  }

  setFlaps(n) {
    if(this.isFlyer)return;
    n = clamp(Math.round(n), 0, 2);
    if (n === this.flapSetting) return;
    this.flapSetting = n;
    this.justFlapsMoved = true;
  }

  update(dt, controls) {
    const t = this._tmp;
    this.time += dt;

    this.gearTransit = this.gearDown
      ? Math.min(1, this.gearTransit + dt / GEAR_TIME)
      : Math.max(0, this.gearTransit - dt / GEAR_TIME);

    // flaps ease toward the selected detent
    const dft = dt / FLAP_TIME;
    this.flapTransit += clamp(this.flapSetting / 2 - this.flapTransit, -dft, dft);
    const s = this.surfaces;
    const wings = (s.wingPort + s.wingStarboard) * .5;
    const tail = (s.stabilizerPort + s.stabilizerStarboard) * .5;
    const elevator = (s.stabilizerPort*s.elevatorPort + s.stabilizerStarboard*s.elevatorStarboard) * .5;
    const aileron = (s.wingPort*s.aileronPort + s.wingStarboard*s.aileronStarboard) * .5;
    const rudder = this.isJet ? Math.min(s.fin,s.rudder) : s.fin*s.rudder;
    // A single cradle drives both the twist and twin rudder. Keep Q/E
    // available as a gentler way to command the same linkage in flight.
    const warp=this.isFlyer ? clamp(controls.roll+.55*controls.yaw,-1,1) : controls.roll;
    const steer=this.isFlyer ? warp : controls.yaw;
    const leftArea = s.wingPort*(.84 + .06*s.aileronPort + .10*s.flapPort);
    const rightArea = s.wingStarboard*(.84 + .06*s.aileronStarboard + .10*s.flapStarboard);
    const ft = this.flapTransit * (s.wingPort*s.flapPort + s.wingStarboard*s.flapStarboard) / Math.max(1,s.wingPort+s.wingStarboard);

    // throttle spool lag
    this.throttle += (controls.throttle - this.throttle) * Math.min(1, dt * (this.isB52?.64:1.4));

    // Limit ground runs to the first boost detent. A long takeoff roll
    // should not destroy the engines before the pilot reaches rotation.
    this.updateBoost(dt,this.isB52&&this.grounded?Math.min(.5,controls.overdrive||0):controls.overdrive);

    const agl = this.altitude;

    this.sampleWind(agl);
    const speed = this.vel.length(); // GROUND speed: friction, steering, landing checks
    this.speed = speed;
    const vAir = t.va.copy(this.vel).sub(this.wind); // AIR-relative: all aerodynamics
    const airSpeed = vAir.length();
    this.airspeed = airSpeed;

    // air-relative velocity in body frame (grounded slow-taxi keeps aoa/beta quiet
    // so a parked tailwind can't wrap atan2 into a giant fake stability torque)
    const invQ = t.q.copy(this.quat).invert();
    const vBody = t.v.copy(vAir).applyQuaternion(invQ);
    const aero = airSpeed > 4 && (!this.grounded || -vBody.z > 2);
    this.aoa = aero ? Math.atan2(-vBody.y, -vBody.z) : 0;
    const beta = aero ? Math.atan2(vBody.x, Math.max(1, -vBody.z)) : 0;
    const sigma=this.isU2||this.isB52?densityRatio(this.pos.y):1;
    const q = 0.5 * RHO * airSpeed * airSpeed * sigma;
    if(this.isU2)updateU2AirData(this,sigma);

    // ground effect: within a wingspan of the surface, induced drag fades to 45%
    // and lift firms up +8% — floaty flare
    const gh = clamp(1 - agl / (this.isB52 ? 56.4 : this.isU2 ? 32 : this.isHeavy ? 31.65 : WINGSPAN), 0, 1);
    const ge = gh * gh * (3 - 2 * gh); // 1 at the surface -> 0 by one wingspan up

    // lift coefficient with flaps and stall break (flaps lower the stall AoA)
    const stallEff = this.stallAoA - 0.03 * ft;
    let cl = (this.clBias||0) + this.clSlope * this.aoa + 0.55 * ft;
    const clMax = this.clSlope * stallEff;
    this.stalled = wings > 0 && aero && Math.abs(this.aoa) > stallEff && airSpeed > 8;
    // Distinct drag rise at high speeds without a hard velocity cap.
    const fast = this.isU2 ? clamp((this.mach-.718)/.054,0,3) : clamp((airSpeed - (this.isB52 ? 224 : this.isJet ? 161 : 166))/30,0,1.8);
    let cd = this.cd0 + (this.isJet&&!this.isU2 ? .003 : 0) + fast*fast*(this.isJet ? .0068 : .0037)
           + this.inducedK * cl * cl * (1 - 0.55 * ge)
           + (0.035 + 0.06 * ft) * ft; // flap drag
    if (Math.abs(this.aoa) > stallEff) {
      const over = Math.abs(this.aoa) - stallEff;
      cl = (this.clBias||0) + Math.sign(this.aoa) * Math.max(0.25, clMax - over * 2.4) + 0.55 * ft;
      const sa = Math.sin(this.aoa);
      cd += 0.05 + 0.9 * sa * sa; // flat-plate drag when the wing lets go
    }
    if(this.isB52){
      this.speedBrake+=((controls.brake?1:0)-this.speedBrake)*(1-Math.exp(-dt*5));
      cd+=.056*this.speedBrake;
      cl*=1-.32*this.speedBrake;
    }
    cd += 0.022 * this.gearTransit; // gear hanging in the wind

    // flap blowback buffet past 62 m/s (shake flag only — no auto-retract)
    this.flapBuffet = ft > 0.05 ? clamp(((this.isU2?this.equivalentSpeed:airSpeed) - (this.isB52?105:62)) / 8, 0, 1) * ft : 0;
    speedLoad(this,dt);

    // PRE-STALL MARGIN: how far into the last ~4 deg before the break we are,
    // 0 well clear -> 1 at the break itself. A real wing warns for seconds
    // before it lets go — separated air off the root thumps the tail — and that
    // warning is most of the seat-of-the-pants feel in slow flight and the
    // flare. Camera, sound and the wing flex all read this, so the airplane
    // starts talking BEFORE `stalled` flips.
    this.stallMargin = wings > 0 && aero && airSpeed > (this.isFlyer?8:12)
      ? clamp((Math.abs(this.aoa) - (stallEff - 0.075)) / 0.075, 0, 1) : 0;

    // Sample one pocket of moving air for both dynamics and fabric flex.
    // Fade out over the skids so gusts don't roll a wing into the runway.
    if(this.isFlyer){
      const flow=this.grounded?0:clamp((agl-1.6)/6,0,1)*clamp(airSpeed/13,0,1)*wings;
      this.flyerGust=flow*(fbm1(this.time*1.14,41)+.42*fbm1(this.time*3.35,42));
      this.flyerShear=flow*(fbm1(this.time*1.46,43)+.34*fbm1(this.time*4.3,44));
      this.stallMargin=Math.max(this.stallMargin,flow*clamp((13.1-airSpeed)/3.7,0,.8));
    }
    // --- forces (world frame) ---
    const force = t.force.set(0, -G * this.mass, 0);

    const fwd = t.v2.set(0, 0, -1).applyQuaternion(this.quat);
    const propEff = this.isB52 ? .94*sigma**.78 : this.isU2 ? sigma**.85*(1-.45*clamp((sigma-.12)/.65,0,1)*clamp((airSpeed-45)/65,0,1)) : this.isFlyer ? Math.min(1,8950*.77/(this.maxThrust*Math.max(1,airSpeed))) : this.isJet ? .92 : Math.max(.38, 1 - airSpeed / 586);
    // Extra low-speed thrust for the bombers on the short island strips.
    const staticBoost=this.isB52 ? 1+.43*clamp((89-airSpeed)/41,0,1) : this.isHeavy ? 1+.57*clamp((72-airSpeed)/36,0,1) : 1;
    const powerFraction=this.isJet?Math.min(s.propeller,this.jetThrust):s.propeller;
    force.addScaledVector(fwd, this.maxThrust * staticBoost * this.enginePower * propEff * powerFraction);

    let liftN = 0, liftRollMoment = 0;
    if (aero) {
      this.gLoad = 0;
      const velDir = t.v3.copy(vAir).divideScalar(airSpeed);
      // Keep body drag when wings disappear; missing surfaces expose torn edges.
      const drag = cd*(.3+.7*wings) + .015*(1-wings) + .015*(1-tail) + .01*(1-s.fin);
      force.addScaledVector(velDir, -q * this.wingArea * drag);

      // lift: body-up projected perpendicular to the air-relative velocity
      const bodyUp = t.v2.set(0, 1, 0).applyQuaternion(this.quat);
      const liftDir = bodyUp.addScaledVector(velDir, -bodyUp.dot(velDir));
      if (liftDir.lengthSq() > 1e-6) {
        liftDir.normalize();
        const perSide = q * this.wingArea * .5 * (1 + 0.08 * ge);
        const leftLift = perSide * leftArea * (cl + .55*(this.flapTransit*s.flapPort-ft));
        const rightLift = perSide * rightArea * (cl + .55*(this.flapTransit*s.flapStarboard-ft));
        const lift = leftLift + rightLift;
        // Body +Z roll raises the right wing: losing the left wing rolls left.
        liftRollMoment = (rightLift-leftLift) * WINGSPAN * .22;
        force.addScaledVector(liftDir, lift);
        this.gLoad = lift / (this.mass * G);
        liftN = lift;
      }
      // fuselage side force from sideslip: this is what curves the flight path
      // under held rudder — without it the nose just crabs and the track stays
      // straight, so rudder "turns a bit but doesn't keep turning". Gated by
      // rudder input: ambient (wind-crab) sideslip adds NO side force, keeping
      // hands-off glides exactly on the regression-tested baseline.
      const bodyRight = t.v2.set(1, 0, 0).applyQuaternion(this.quat);
      force.addScaledVector(bodyRight, -beta * q * this.wingArea * 1.1 * Math.abs(steer) * rudder);

      // vertical turbulence gust (not while rolling on wheels)
      if (!this.grounded) force.y += this.isFlyer ? 780*this.flyerGust : fbm1(this.time * 0.45, 4)*2200 * (.12+.88*wings);
    } else {
      this.gLoad = this.grounded ? 1 : 0;
    }

    this.vel.addScaledVector(force, dt / this.mass);

    // Overload sheds one part, leaving surviving surfaces in the flight model.
    this.damageCooldown = Math.max(0, this.damageCooldown - dt);
    // Damage reduces the load margin above ordinary 1g flight, so the
    // cascade can be arrested by easing off even on a badly damaged aircraft.
    const loadLimit = 1 + (this.isU2||this.isFlyer?1.55:3.5) * this.structuralStrength;
    this.overG = this.grounded ? 0 : clamp((Math.abs(this.gLoad) - loadLimit) / (2.5 * this.structuralStrength), 0, 1);
    if (this.overG > 0) {
      let rate = this.overG / 0.6;
      if (this.overspeed > 0.6 && this.gLoad > 3) rate *= 2;
      this.stress = Math.min(1, this.stress + rate * dt);
      // Shedding a panel does not relieve the load on the rest of the airframe.
      // The cooldown spaces failures; only easing the overload drains stress.
      if (this.stress >= 1 && !this.damageCooldown && !this.pendingAirDamage && !this.airDamageExhausted) {
        this.pendingAirDamage = true;
        // The consumer schedules the next failure after a part actually leaves.
      }
    } else {
      this.stress = Math.max(0, this.stress - dt / 3);
    }

    if (this.grounded) {
      // tires grip: damp sideways velocity toward the wheel track
      const fx = -Math.sin(this._gYaw), fz = -Math.cos(this._gYaw);
      const along = this.vel.x * fx + this.vel.z * fz;
      const grip = Math.min(1, dt * 5);
      this.vel.x -= (this.vel.x - fx * along) * grip;
      this.vel.z -= (this.vel.z - fz * along) * grip;
      // rolling / brake friction as horizontal decel
      let mu = this.onRunwaySurface ? 0.025 : 0.09;
      if (controls.brake) mu += this.onRunwaySurface ? 0.40 : 0.30;
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (hs > 1e-6) {
        const k = Math.max(0, hs - mu * G * dt) / hs;
        this.vel.x *= k; this.vel.z *= k;
      }
      // wheels pinned: ground reaction cancels ALL vertical velocity until the
      // liftoff check fires — otherwise lift tilts the velocity vector up,
      // which bleeds AoA and lift self-caps just below the liftoff threshold
      this.vel.y = 0;
    }

    this.pos.addScaledVector(this.vel, dt);
    // Ground reactions mask aerodynamic lift in the cockpit G reading.
    if(this.isB52)this.wingLoad=liftN/(this.mass*G);

    const surf = this.surfaceAt(this.pos.x, this.pos.z);
    const contact = Math.max(0, surf.h);
    this.onRunwaySurface = surf.type === 'runway';

    const qn = Math.min(2.5, q / (this.isFlyer?138:1500));
    const qnD = Math.max(0.55, qn);              // damping keeps a floor → mushy at low speed
    const qnS = Math.max(0.35, qn);              // stability floor → nose still drops in a deep stall
    const w = this.angVel;

    if (this.grounded) {
      if (surf.type === 'water') this.crashed = contact>1?'rolled into the reservoir':'rolled into the sea';
      this.gLoad = 1;
      this.stalled = false;

      // rudder steering: strong at taxi speed, fades as the rudder takes over
      const steerRate = (1.4 + (0.15 - 1.4) * clamp((speed - 3) / 37, 0, 1)) * Math.min(1, speed / 3);
      this._gYaw -= controls.yaw * steerRate * dt;
      w.y = -controls.yaw * steerRate;

      // wind weathervane: nothing parked, mild while rolling (same sign as -beta*yawStab)
      this._gYaw -= beta * (this.isHeavy||this.isB52 ? .008 : .09) * clamp((speed - 2) / 18, 0, 1) * dt;
      // prop P-factor: gentle nose-left bias on the power, only once rolling
      if (!this.isJet&&!this.isHeavy&&!this.isFlyer) this._gYaw += (480 * this.enginePower * Math.max(0, 1 - airSpeed / 45) / this.inertia.y)
                  * Math.min(1, speed / 6) * dt;

      // wheels level the wings
      this._gBank += (0 - this._gBank) * Math.min(1, dt * 6);
      w.z += (0 - w.z) * Math.min(1, dt * 8);

      // pitch: elevator keeps flight authority; gear geometry pulls to stance when slow
      const tqx = (controls.pitch*(this.isFlyer ? .18:this.isHeavy ? .38:1) + this.trim) * this.elevPower * qn * elevator
                - this.aoa * this.pitchStab * qnS * tail
                - w.x * this.pitchDamp * qnD * (.15+.85*tail)
                - 900 * ft * qn; // flap balloon trim nudge
      w.x += (tqx / this.inertia.x) * dt;
      this._gPitch += w.x * dt;
      const slow = Math.max(0, 1 - (this.isFlyer ? airSpeed/12 : speed/18));
      this._gPitch += (this.stancePitch - this._gPitch) * Math.min(1, dt * 4 * slow);
      if (this._gPitch < -0.06) { this._gPitch = -0.06; if (w.x < 0) w.x = 0; } // prop guard
      const pitchLimit=this.isB52?.135:this.isU2?.162:this.isHeavy ? this.stancePitch : .32;
      if (this._gPitch > pitchLimit) { this._gPitch = pitchLimit; if (w.x > 0) w.x = 0; }   // tail strike guard
      // yaw-then-pitch: default XYZ order would corrupt pitch into roll on
      // runways whose heading isn't 0
      this.quat.setFromEuler(t.e.set(this._gPitch, this._gYaw, this._gBank, 'YXZ'));

      if (liftN > 1.02 * this.mass * G) {
        this.grounded = false; // rotation takeoff
      } else {
        this.pos.y = contact + this.groundHeight(); // wheels follow terrain at the current pitch/bank
        if (this.vel.y < 0) this.vel.y = 0;
      }
      return;
    }

    // --- torques (body frame) ---
    const tq = t.torque.set(0, 0, 0);

    // Reduce nose-up trim at speed while keeping full landing authority.
    const trimFactor = this.isFlyer ? Math.min(1,(112/Math.max(1,q))**.86)
      : Math.min(1,2100/Math.max(1,q));
    // Schedule neutral incidence by altitude. The pilot can still stall,
    // overspeed or dive. No altitude or velocity is forced in flight.
    const trimCL=this.isU2?this.mass*G/(.5*RHO*this.wingArea*(106*sigma**.26)**2):0;
    const incidence=this.isU2?clamp((trimCL-this.clBias)/this.clSlope
      +.09*clamp((78-this.equivalentSpeed)/38,0,1)*clamp((sigma-.1)/.42,0,1)
      -.00024*this.vel.y,-.03,.168):0;
    const pitchIn = this.isB52 ? controls.pitch*.73+
      clamp((this.mass*G/(this.wingArea*Math.max(2600,q))-.55*ft-this.clBias)/this.clSlope-.0012*this.vel.y,-.045,.14)*this.pitchStab/this.elevPower :
      this.isU2 ? controls.pitch*.48*Math.sqrt(trimFactor)+incidence*this.pitchStab/this.elevPower :
      controls.pitch * (this.isFlyer ? .32:1) * Math.pow(trimFactor,.40) + this.trim * trimFactor;
    tq.x = pitchIn * this.elevPower * qn * elevator
         - this.aoa * this.pitchStab * qnS * tail
         - w.x * this.pitchDamp * qnD * (.15+.85*tail)
         - (this.isB52?0:this.isHeavy ? 690 : 900) * ft * qn; // flap trim
    tq.y = -steer * this.rudPower * qn * rudder
         - beta * this.yawStab * qn * (.1+.9*s.fin) * (.7+.3*s.rudder)
         - w.y * this.yawDamp * qnD * (.2+.8*s.fin)
         + warp * 700 * qn * aileron; // adverse yaw: aileron drags the nose opposite
    tq.z = -warp * this.ailPower * qn * aileron
         + beta * this.dihedral * qn * wings
         - w.z * this.rollDamp * qnD * (.12+.88*wings);
    tq.z += liftRollMoment;
    if(this.isHeavy)tq.y+=this.enginePower*2050*this.engineBias;
    if(this.isJet)tq.y+=this.jetBias*(this.enginePower*2650+450*this.engineHealth)*qn;
    tq.y += q * this.wingArea * cd * .5 * (s.wingPort-s.wingStarboard) * WINGSPAN * .22;
    // rudder banks the plane toward ~29° into the turn (gated by rudder input):
    // the tilted lift vector turns the flight path far harder than the skid
    // alone, and a touch of automatic back pressure pulls the nose through the
    // turn instead of letting it dive
    if (steer !== 0 && rudder > 0 && wings > 0) {
      const ry = 2 * (this.quat.x * this.quat.y + this.quat.w * this.quat.z); // world-y of body-right
      const bank = Math.asin(clamp(ry, -1, 1)); // negative = banked right
      const ryd = Math.abs(steer);
      tq.z += ((this.isFlyer ? -.11 : -.5) * steer - bank) * 4500 * qn * ryd * rudder * wings;
      tq.x += ryd * Math.min(0.6, Math.abs(bank)) * 2600 * qn * rudder * elevator * wings;
    }
    if (Math.abs(this.aoa) > stallEff) {
      const over = Math.abs(this.aoa) - stallEff;
      tq.x -= Math.sign(this.aoa) * over * this.stallBreak * qnS * wings; // stall break
      // stall wing-drop: slowly-wandering asymmetry — a different wing each time
      tq.z += fbm1(this.time * 0.16, 5) * (600 + 1400 * over) * qnS * wings;
    }
    // pre-stall burble: fast, small, RANDOM shaking that grows as the margin
    // closes. Deliberately weaker than elevator authority — it is a warning you
    // feel through the airframe, never a loss of control on its own.
    if (this.stallMargin > 0) {
      const sm = this.stallMargin * this.stallMargin;
      tq.x += fbm1(this.time * 9.3, 12) * 1500 * sm;
      tq.z += fbm1(this.time * 11.7, 13) * 2100 * sm;
      tq.y += fbm1(this.time * 8.1, 14) * 700 * sm;
    }

    // prop torque / P-factor: high power at low airspeed rolls and yaws LEFT —
    // takeoff and climb-out want a touch of right rudder
    if (!this.isJet&&!this.isHeavy&&!this.isFlyer) {
      tq.z += 320 * this.enginePower * Math.max(0, 1 - airSpeed / 55);
      tq.y += 480 * this.enginePower * Math.max(0, 1 - airSpeed / 45);
    }

    // overspeed airframe buffet past ~Vne
    if (this.overspeed > 0) {
      tq.x += fbm1(this.time * 3.7, 9) * 4200 * this.overspeed;
      tq.z += fbm1(this.time * 4.3, 10) * 5200 * this.overspeed;
      tq.y += fbm1(this.time * 3.1, 11) * 1600 * this.overspeed;
    }

    // turbulence: slow noise nudging pitch/roll, a little yaw — orographic factor
    // makes the air bumpier near the terrain (kept below elevator authority on final)
    const oh = clamp((120 - agl) / 105, 0, 1);
    const turb = (0.4 + Math.min(1.2, q / 3000)) * (1 + this.oroBoost * (oh * oh * (3 - 2 * oh))) * Math.sqrt(trimFactor)*(this.isU2 ? .18 : this.isFlyer ? .38 : this.isB52 ? .23 : this.isHeavy ? .43 : 1);
    tq.x += fbm1(this.time * 0.55, 1) * 1500 * turb * Math.sqrt(trimFactor);
    tq.z += fbm1(this.time * 0.62, 2) * 2300 * turb;
    tq.y += fbm1(this.time * 0.4, 3) * 500 * turb;
    if(this.isFlyer){
      const bankSin=2*(this.quat.x*this.quat.y+this.quat.w*this.quat.z);
      tq.x+=this.flyerGust*520;
      tq.z+=this.flyerShear*1100-bankSin*1640*qn*wings*(1-Math.abs(warp));
      tq.y+=this.flyerShear*340;
    }

    w.x += (tq.x / this.inertia.x) * dt;
    w.y += (tq.y / this.inertia.y) * dt;
    w.z += (tq.z / this.inertia.z) * dt;
    w.multiplyScalar(Math.max(0, 1 - dt * 0.25)); // tiny universal damping
    let wMag = w.length();
    if (wMag > 4) { w.multiplyScalar(4 / wMag); wMag = 4; }

    // integrate orientation (body-frame angular velocity)
    if (wMag > 1e-6) {
      const axis = t.v.copy(w).divideScalar(wMag);
      this.quat.multiply(t.q.setFromAxisAngle(axis, wMag * dt)).normalize();
    }

    // ground / water contact: land if gentle + gear down + level, otherwise crash
    const gearHeight = this.groundHeight(); // measure AFTER integrating the landing attitude
    if (this.pos.y <= contact + gearHeight && (this.vel.y <= 0 || this.pos.y <= contact)) {
      const fwdG = t.v2.set(0, 0, -1).applyQuaternion(this.quat);
      const yawG = Math.atan2(-fwdG.x, -fwdG.z);
      const pitchG = Math.asin(clamp(fwdG.y, -1, 1));
      const rightG = t.v3.set(1, 0, 0).applyQuaternion(this.quat);
      const bankG = Math.atan2(rightG.y, Math.hypot(rightG.x, rightG.z));
      const sink = -this.vel.y;
      if (surf.type === 'water') this.crashed = contact>1?'splashed into the reservoir':'splashed into the sea';
      else if (this.pos.y < contact - 1.5) this.crashed = 'hit the ground'; // slammed a slope
      else if (this.gearTransit <= 0.9) this.crashed = 'belly landing';
      else if (!s.wingPort || !s.wingStarboard) this.crashed = 'missing main gear';
      else if (sink >= (this.isFlyer?2.45:6)) this.crashed = 'came in too hard';
      else if (1-2*(this.quat.x*this.quat.x+this.quat.z*this.quat.z) <= 0 || Math.abs(bankG) >= (this.isB52?.088:this.isU2?.097:0.25)) this.crashed = 'wingtip caught the ground';
      else if (speed >= (this.isB52?94:75)) this.crashed = 'too fast';
      else if (pitchG < -0.08 || pitchG > 0.35) this.crashed = 'nosed over';
      else {
        this.grounded = true;
        this.gearDown = true; // weight-on-wheels cancels any retraction in progress
        this.justTouchedDown = Math.max(0, sink);
        this.vel.y = 0;
        this.pos.y = contact + gearHeight;
        this._gYaw = yawG; this._gPitch = pitchG; this._gBank = bankG;
        this.stalled = false;
        this.gLoad = 1;
      }
    }
  }

  get altitude() {
    return this.pos.y - Math.max(0, this.surfaceAt(this.pos.x, this.pos.z).h);
  }
}
