import { crashContact } from './crash-contact.js';
import * as THREE from 'three';
import { fbm1 } from './noise.js';

// Arcade-sim rigid body: thrust, drag, lift(AoA), gravity + torques from control
// surfaces, aerodynamic stability and damping. Body axes: forward -Z, up +Y, right +X.
// Ground mode: wheels snap to the surface, tires grip laterally, rudder steers,
// elevator keeps q-scaled authority so the plane rotates off naturally.

const G = 9.81;
const RHO = 1.225;

// air spawn speed. The spawn POSITION is a random bearing off the coast (see reset), so this
// is a cruise entry rather than a final-approach speed.
const SPAWN_SPEED = 55;

// Overdrive: the fraction of extra thrust on top of the normal 100% gate, so 0.50 is a
// 150% engine. Exported because the tachometer reads out the same number — the gauge saying
// 150% and the airframe getting 140% would be a lie told by two files that disagree.
export const OD_GAIN = 0.50;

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
  constructor(surfaceAt) {
    this.surfaceAt = surfaceAt;

    // airframe
    this.mass = 1000;
    this.wingArea = 16;
    this.clSlope = 4.2;        // per radian
    this.stallAoA = 0.32;      // ~18 deg
    this.cd0 = 0.05;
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
        contact.tail[2] - contact.main[2] <= 1e-4) {
      throw new TypeError('groundContact requires finite main/tail [x,y,z] points, tail behind main, and a positive bellyHeight');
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
    this._stancePitch = Math.atan2(contact.tail[1] - contact.main[1], contact.tail[2] - contact.main[2]);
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
      mainY = Math.min(lowestSupport(supports.mainPort, ux, uy, uz),
        lowestSupport(supports.mainStarboard, ux, uy, uz));
      tailY = lowestSupport(supports.tail, ux, uy, uz);
    } else {
      const main = contact.main, tail = contact.tail;
      mainY = uy * main[1] + uz * main[2] - Math.abs(ux * main[0]);
      tailY = ux * tail[0] + uy * tail[1] + uz * tail[2];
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
    this.quat.setFromEuler(new THREE.Euler(0.05, yaw, 0)); // slight nose-up
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    // spawn at SPAWN_SPEED of AIRSPEED — drift with the air mass so the tuned
    // cruise feel is identical whatever the wind is doing right now
    this.vel.set(this.wind.x + fx * SPAWN_SPEED, 0, this.wind.z + fz * SPAWN_SPEED);
    this.angVel.set(0, 0, 0);
    this.throttle = 0.65;
    this.speed = this.vel.length();
    this.airspeed = this.vel.distanceTo(this.wind);
    this.aoa = 0;
    this.overdrive = 0;
    this.crashed = false;
    this.stalled = false;
    this.stallMargin = 0;
    this.gLoad = 1;
    this.gearDown = false;
    this.gearTransit = 0;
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

  resetTo({ x, z, y, yaw, speed, grounded, gearDown }) {
    const t = this._tmp;
    this.gearDown = !!gearDown;
    this.gearTransit = this.gearDown ? 1 : 0;
    this.grounded = !!grounded;
    const surf = this.surfaceAt(x, z);
    const contact = Math.max(0, surf.h);
    this._gYaw = yaw || 0;
    this._gPitch = this.grounded ? this.stancePitch : 0; // sit on the tailwheel from frame one
    this._gBank = 0;
    this.quat.setFromEuler(t.e.set(this._gPitch, this._gYaw, 0));
    const gearH = this.groundHeight();
    this.pos.set(x, this.grounded ? contact + gearH : (y != null ? y : contact + 170), z);
    const fwd = t.v.set(0, 0, -1).applyQuaternion(this.quat);
    this.vel.copy(fwd).multiplyScalar(speed || 0);
    this.angVel.set(0, 0, 0);
    this.throttle = this.grounded ? 0 : 0.65;
    this.speed = this.vel.length();
    this.airspeed = this.vel.distanceTo(this.wind);
    this.aoa = 0;
    this.overdrive = 0;
    this.crashed = false;
    this.stalled = false;
    this.stallMargin = 0;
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
    this.resetAeroSurfaces();
    this._wreck = false; this.justWreckHit = 0; this.wreckSettled = false;
    this.crashImpact = null; this.wreckAge = 0; this._wreckHitCd = 0;
    this.wreckContacts = null;   // the aeroplane is whole again
    if (this.wreckDriver) this.wreckDriver.end();
  }

  // ---- wreck: after a crash the airframe becomes a tumbling rigid body ----
  // It bounces, skids and settles where it fell instead of freezing/teleporting.
  // R / T reset as usual. Incoming momentum and actual contact drive the motion.
  resetAeroSurfaces() {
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

  startWreck() {
    if (this._wreck) return;
    this._wreck = true;
    this.crashImpact = this.crashImpact?.source === "obstacle" ? this.crashImpact : crashContact(this);
    this.wreckAge = 0; this._wreckHitCd = .15;
    this.throttle = 0; this.overdrive = 0;
    // Carry linear and angular momentum into the solver. Contact supplies torque.
    this.justWreckHit = 0;
    if (this.wreckDriver) this.wreckDriver.begin(this);
  }

  wreckUpdate(dt) {
    if (this.wreckDriver && this.wreckDriver.step(this, dt)) return;
    this.wreckAge += dt;
    const steps = Math.max(1, Math.ceil(Math.min(dt,.1) * 120));
    for (let i=0;i<steps;i++) this._wreckStep(Math.min(dt,.1)/steps);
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
      this.quat.multiply(t.q.setFromAxisAngle(axis, Math.min(wMag, 6) * dt)).normalize();
    }
    // ---- AIRFRAME CONTACT, not a point ----------------------------------------------
    // The wreck used to be a single point held 0.9 m over whatever was under its centre, so
    // an 11 m wingspan passed through hillsides and the tail hung in the air off a lip. Five
    // points carry the actual shape: nose, tail, both tips and the belly. Whichever is
    // deepest sets the height and, more usefully, provides the LEVER — a wingtip catching a
    // slope is what pitches the thing over sideways, and that only exists if the contact has
    // somewhere to be other than the centre of mass.
    let deepest = -Infinity, surf = null;
    t.v3.set(0, 0, 0);
    // this.wreckContacts, not the constant: main.js re-measures it off the model once the
    // wings have sheared, so a wingless fuselage is not still propped up on 5.5 m of wing
    const contacts = this.wreckContacts || WRECK_CONTACTS;
    for (let i = 0; i < contacts.length; i++) {
      const c = contacts[i];
      t.v.set(c[0], c[1], c[2]).applyQuaternion(this.quat);
      const s = this.surfaceAt(this.pos.x + t.v.x, this.pos.z + t.v.z);
      const g = s.type === 'water' ? -0.5 : Math.max(s.h, 0);
      const pen = g - (this.pos.y + t.v.y);
      if (pen > deepest) { deepest = pen; surf = { type: s.type, h: s.h }; t.v3.copy(t.v); }
    }
    const water = surf.type === 'water';
    if (deepest > 0) {
      if (this._wreckHitCd === 0) {
        const impact = crashContact(this);
        if (impact.normalSpeed > 2) {
          this.crashImpact = impact; this.justWreckHit = Math.min(8,impact.normalSpeed*.7);
          this._wreckHitCd = .18;
        }
      }
      this.pos.y += deepest;
      // the contact pushes back on the airframe where it actually touched: a lever arm
      // crossed with the ground normal is the axis that lifts that point, so a dug-in tip
      // levers the wreck over instead of the whole body rising politely on the spot
      const lever = t.v3.lengthSq();
      if (lever > 1e-4 && !water) {
        t.v2.set(-t.v3.z, 0, t.v3.x); // t.v3 x WORLD_UP, the axis that raises that point
        const m = t.v2.length();
        if (m > 1e-4) {
          // Small, because this is a CORRECTION and not a motor. The position has already
          // been lifted clear by `deepest`, so all this owes is the rotational half of the
          // same push; at five times this it fed the tumble every frame it touched and the
          // wreck wound up to twelve rotations and never came to rest.
          t.v2.divideScalar(m).applyQuaternion(t.q.copy(this.quat).invert());
          w.addScaledVector(t.v2, Math.min(0.9, deepest * 1.6) * Math.min(1, dt * 6));
        }
      }
      // floating is not rolling: grounded=true on water made fx throw brown
      // skid dust off the sea while the wreck slid to a stop
      this.grounded = !water;
      this.onRunwaySurface = surf.type === 'runway';
      if (water) { // splashdown: heavy drag, no bounce, settle afloat
        this.vel.y = 0;
        this.vel.multiplyScalar(Math.max(0, 1 - dt * 2.6));
        w.multiplyScalar(Math.max(0, 1 - dt * 3));
      } else {
        const impact = crashContact(this);
        const vn = this.vel.dot(impact.normal);
        if (vn < 0) this.vel.addScaledVector(impact.normal,-vn*1.12);
        // A SLIDE IS A DECELERATION, NOT A DECAY. Scaling the horizontal velocity by a
        // per-frame fraction is exponential, so it takes the same TIME to stop from any
        // speed: at the old 1 - dt*2.4 that is 8.6% of the speed left after one second, and
        // an airframe arriving at 200 km/h came to rest in about a second and a car's length.
        // Friction does not work like that — it takes a roughly constant force off, so the
        // distance grows with the square of the speed and a fast crash slides a long way.
        // 5.2 m/s^2 on open ground is about half a g, which is what a tumbling airframe
        // digging into grass actually manages; asphalt is smoother and lets it run further.
        const decel = (surf.type === 'runway' ? 3.4 : 5.2) * dt;
        const hs = Math.hypot(this.vel.x, this.vel.z);
        if (hs > 1e-4) {
          const k = Math.max(0, 1 - decel / hs);
          this.vel.x *= k; this.vel.z *= k;
        }
        // Ground friction acts below/off-centre: r cross impulse turns the
        // moving body. Its impulse is bounded by the linear momentum removed.
        if (hs > .1) {
          const removed = Math.min(hs,decel);
          t.v2.set(-this.vel.x/hs*removed,0,-this.vel.z/hs*removed);
          t.v2.crossVectors(t.v3,t.v2).applyQuaternion(t.q.copy(this.quat).invert());
          t.v2.x *= .12; t.v2.y *= .10; t.v2.z *= .35;
          w.add(t.v2);
        }
        w.multiplyScalar(Math.max(0, 1 - dt * 0.9));
      }
    } else {
      this.grounded = false;
      w.multiplyScalar(Math.max(0, 1 - dt * 0.35));
    }
    this.speed = this.vel.length();
    this.airspeed = this.speed;
    this.gLoad = 1;
    this.stalled = false;
    this.stallMargin = 0;
    this.overspeed = 0;
    // "resting on the ground" is now a contact test rather than a height test: deepest is the
    // penetration of whichever part is lowest, so >= -0.05 means something is actually
    // touching. w is re-read because the tumble above may have changed it since wMag.
    this.wreckSettled = deepest >= -0.05 && this.speed < 0.7 && w.length() < 0.4;
  }

  toggleGear() {
    if (this.grounded) return; // can't cycle the gear on the ground
    this.gearDown = !this.gearDown;
    this.justGearMoved = true;
  }

  setFlaps(n) {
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
    const rudder = s.fin*s.rudder;
    const leftArea = s.wingPort*(.84 + .06*s.aileronPort + .10*s.flapPort);
    const rightArea = s.wingStarboard*(.84 + .06*s.aileronStarboard + .10*s.flapStarboard);
    const ft = this.flapTransit * (s.wingPort*s.flapPort + s.wingStarboard*s.flapStarboard) / Math.max(1,s.wingPort+s.wingStarboard);

    // throttle spool lag
    this.throttle += (controls.throttle - this.throttle) * Math.min(1, dt * 1.4);

    // OVERDRIVE. The engine has 40% more than the gate normally lets through; forcing the
    // lever past its stop opens it. Spooled separately and SLOWER than the throttle so it
    // arrives as a surge you feel building rather than a step in the numbers.
    //
    // It multiplies thrust only. Nothing else in here is touched, so the whole airframe —
    // prop torque, P-factor, the drag rise, Vne buffet — responds to the extra power on its
    // own terms rather than through a special case, and running it fast enough to shake the
    // wings is something the flight model already knows how to punish.
    this.overdrive += ((controls.overdrive || 0) - this.overdrive) * Math.min(1, dt * 0.9);

    const agl = this.altitude;

    // wind: steady SW breeze + slow gusts (magnitude ±35%, heading wander ±10°),
    // eased down through the boundary layer — ~57% strength at the surface, full
    // by 60 m AGL. Keeps every strip landable and the low phugoid dip gentle.
    const bl = clamp(agl / 60, 0, 1);
    const gustM = (1 + this.gustDepth * fbm1(this.time * 0.11, 7)) * (0.55 + 0.45 * bl * bl * (3 - 2 * bl));
    const gustA = 0.175 * fbm1(this.time * 0.08, 8);
    const cga = Math.cos(gustA), sga = Math.sin(gustA);
    this.wind.set((WIND_X * cga + WIND_Z * sga) * gustM, 0, (WIND_Z * cga - WIND_X * sga) * gustM);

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
    const q = 0.5 * RHO * airSpeed * airSpeed;

    // ground effect: within a wingspan of the surface, induced drag fades to 45%
    // and lift firms up +8% — floaty flare
    const gh = clamp(1 - agl / WINGSPAN, 0, 1);
    const ge = gh * gh * (3 - 2 * gh); // 1 at the surface -> 0 by one wingspan up

    // lift coefficient with flaps and stall break (flaps lower the stall AoA)
    const stallEff = this.stallAoA - 0.03 * ft;
    let cl = this.clSlope * this.aoa + 0.55 * ft;
    const clMax = this.clSlope * stallEff;
    this.stalled = wings > 0 && aero && Math.abs(this.aoa) > stallEff && airSpeed > 8;
    let cd = this.cd0 + this.inducedK * cl * cl * (1 - 0.55 * ge)
           + (0.035 + 0.06 * ft) * ft; // flap drag
    if (Math.abs(this.aoa) > stallEff) {
      const over = Math.abs(this.aoa) - stallEff;
      cl = Math.sign(this.aoa) * Math.max(0.25, clMax - over * 2.4) + 0.55 * ft;
      const sa = Math.sin(this.aoa);
      cd += 0.05 + 0.9 * sa * sa; // flat-plate drag when the wing lets go
    }
    cd += 0.022 * this.gearTransit; // gear hanging in the wind

    // flap blowback buffet past 62 m/s (shake flag only — no auto-retract)
    this.flapBuffet = ft > 0.05 ? clamp((airSpeed - 62) / 8, 0, 1) * ft : 0;
    this.overspeed = clamp((airSpeed - 108) / 18, 0, 1); // Vne ~115

    // PRE-STALL MARGIN: how far into the last ~4 deg before the break we are,
    // 0 well clear -> 1 at the break itself. A real wing warns for seconds
    // before it lets go — separated air off the root thumps the tail — and that
    // warning is most of the seat-of-the-pants feel in slow flight and the
    // flare. Camera, sound and the wing flex all read this, so the airplane
    // starts talking BEFORE `stalled` flips.
    this.stallMargin = wings > 0 && aero && airSpeed > 12
      ? clamp((Math.abs(this.aoa) - (stallEff - 0.075)) / 0.075, 0, 1) : 0;

    // --- forces (world frame) ---
    const force = t.force.set(0, -G * this.mass, 0);

    const fwd = t.v2.set(0, 0, -1).applyQuaternion(this.quat);
    const propEff = Math.max(0.35, 1 - airSpeed / 220);
    force.addScaledVector(fwd, this.maxThrust * this.throttle * propEff * (1 + OD_GAIN * this.overdrive) * s.propeller);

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
      force.addScaledVector(bodyRight, -beta * q * this.wingArea * 1.1 * Math.abs(controls.yaw) * rudder);

      // vertical turbulence gust (not while rolling on wheels)
      if (!this.grounded) force.y += fbm1(this.time * 0.45, 4) * 2200 * (.12+.88*wings);
    } else {
      this.gLoad = this.grounded ? 1 : 0;
    }

    this.vel.addScaledVector(force, dt / this.mass);

    // Overload sheds one part, leaving surviving surfaces in the flight model.
    this.damageCooldown = Math.max(0, this.damageCooldown - dt);
    // Damage reduces the load margin above ordinary 1g flight, so the
    // cascade can be arrested by easing off even on a badly damaged aircraft.
    const loadLimit = 1 + 3.5 * this.structuralStrength;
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

    const surf = this.surfaceAt(this.pos.x, this.pos.z);
    const contact = Math.max(0, surf.h);
    this.onRunwaySurface = surf.type === 'runway';

    const qn = Math.min(2.5, q / 1500);          // control authority factor
    const qnD = Math.max(0.55, qn);              // damping keeps a floor → mushy at low speed
    const qnS = Math.max(0.35, qn);              // stability floor → nose still drops in a deep stall
    const w = this.angVel;

    if (this.grounded) {
      if (surf.type === 'water') this.crashed = 'rolled into the sea';
      this.gLoad = 1;
      this.stalled = false;

      // rudder steering: strong at taxi speed, fades as the rudder takes over
      const steerRate = (1.4 + (0.15 - 1.4) * clamp((speed - 3) / 37, 0, 1)) * Math.min(1, speed / 3);
      this._gYaw -= controls.yaw * steerRate * dt;
      w.y = -controls.yaw * steerRate;

      // wind weathervane: nothing parked, mild while rolling (same sign as -beta*yawStab)
      this._gYaw -= beta * 0.09 * clamp((speed - 2) / 18, 0, 1) * dt;
      // prop P-factor: gentle nose-left bias on the power, only once rolling
      this._gYaw += (480 * this.throttle * Math.max(0, 1 - airSpeed / 45) / this.inertia.y)
                  * Math.min(1, speed / 6) * dt;

      // wheels level the wings
      this._gBank += (0 - this._gBank) * Math.min(1, dt * 6);
      w.z += (0 - w.z) * Math.min(1, dt * 8);

      // pitch: elevator keeps flight authority; gear geometry pulls to stance when slow
      const tqx = (controls.pitch + this.trim) * this.elevPower * qn * elevator
                - this.aoa * this.pitchStab * qnS * tail
                - w.x * this.pitchDamp * qnD * (.15+.85*tail)
                - 900 * ft * qn; // flap balloon trim nudge
      w.x += (tqx / this.inertia.x) * dt;
      this._gPitch += w.x * dt;
      const slow = Math.max(0, 1 - speed / 18);
      this._gPitch += (this.stancePitch - this._gPitch) * Math.min(1, dt * 4 * slow);
      if (this._gPitch < -0.06) { this._gPitch = -0.06; if (w.x < 0) w.x = 0; } // prop guard
      if (this._gPitch > 0.32) { this._gPitch = 0.32; if (w.x > 0) w.x = 0; }   // tail strike guard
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

    const pitchIn = controls.pitch + this.trim;
    tq.x = pitchIn * this.elevPower * qn * elevator
         - this.aoa * this.pitchStab * qnS * tail
         - w.x * this.pitchDamp * qnD * (.15+.85*tail)
         - 900 * ft * qn; // flaps balloon, then need nose-down retrim
    tq.y = -controls.yaw * this.rudPower * qn * rudder
         - beta * this.yawStab * qn * (.1+.9*s.fin) * (.7+.3*s.rudder)
         - w.y * this.yawDamp * qnD * (.2+.8*s.fin)
         + controls.roll * 700 * qn * aileron; // adverse yaw: aileron drags the nose opposite
    tq.z = -controls.roll * this.ailPower * qn * aileron
         + beta * this.dihedral * qn * wings
         - w.z * this.rollDamp * qnD * (.12+.88*wings);
    tq.z += liftRollMoment;
    tq.y += q * this.wingArea * cd * .5 * (s.wingPort-s.wingStarboard) * WINGSPAN * .22;
    // rudder banks the plane toward ~29° into the turn (gated by rudder input):
    // the tilted lift vector turns the flight path far harder than the skid
    // alone, and a touch of automatic back pressure pulls the nose through the
    // turn instead of letting it dive
    if (controls.yaw !== 0 && rudder > 0 && wings > 0) {
      const ry = 2 * (this.quat.x * this.quat.y + this.quat.w * this.quat.z); // world-y of body-right
      const bank = Math.asin(clamp(ry, -1, 1)); // negative = banked right
      const ryd = Math.abs(controls.yaw);
      tq.z += (-0.5 * controls.yaw - bank) * 4500 * qn * ryd * rudder * wings;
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
    tq.z += 320 * this.throttle * Math.max(0, 1 - airSpeed / 55);
    tq.y += 480 * this.throttle * Math.max(0, 1 - airSpeed / 45);

    // overspeed airframe buffet past ~Vne
    if (this.overspeed > 0) {
      tq.x += fbm1(this.time * 3.7, 9) * 4200 * this.overspeed;
      tq.z += fbm1(this.time * 4.3, 10) * 5200 * this.overspeed;
      tq.y += fbm1(this.time * 3.1, 11) * 1600 * this.overspeed;
    }

    // turbulence: slow noise nudging pitch/roll, a little yaw — orographic factor
    // makes the air bumpier near the terrain (kept below elevator authority on final)
    const oh = clamp((120 - agl) / 105, 0, 1);
    const turb = (0.4 + Math.min(1.2, q / 3000)) * (1 + this.oroBoost * (oh * oh * (3 - 2 * oh)));
    tq.x += fbm1(this.time * 0.55, 1) * 1500 * turb;
    tq.z += fbm1(this.time * 0.62, 2) * 2300 * turb;
    tq.y += fbm1(this.time * 0.4, 3) * 500 * turb;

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
      if (surf.type === 'water') this.crashed = 'splashed into the sea';
      else if (this.pos.y < contact - 1.5) this.crashed = 'hit the ground'; // slammed a slope
      else if (this.gearTransit <= 0.9) this.crashed = 'belly landing';
      else if (sink >= 6) this.crashed = 'came in too hard';
      else if (1-2*(this.quat.x*this.quat.x+this.quat.z*this.quat.z) <= 0 || Math.abs(bankG) >= 0.25) this.crashed = 'wingtip caught the ground';
      else if (speed >= 75) this.crashed = 'too fast';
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
