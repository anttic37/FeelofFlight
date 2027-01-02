import {airfieldBuildings} from './airfield-buildings.js';
import {buildApron} from './apron.js';
import {groundPad,commitGround} from './asset-ground.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function tintPart(geo,hex){
  const rgb=new Float32Array(geo.attributes.position.count*3), c=new THREE.Color(hex);
  for(let i=0;i<rgb.length;i+=3)c.toArray(rgb,i);
  geo.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  return geo;
}
import { noise2 } from './noise.js';
import { RUNWAYS, heightAt } from './heightcore.js';
import { tintUnlit } from './atmosphere.js';

// Runway meshes, markings, lights, windsocks + the hangar. The strips, the
// shared feature anchors and the flattening math live in heightcore.js (pure,
// worker-loadable); they are re-exported here so consumer imports are
// unchanged. The old world.js<->runways.js circular import is gone — both now
// depend one-way on heightcore.js, and heightAt is safe to call anywhere.
export {
  HILLS_C, DESERT_C, FOREST_C, MTN_A, MTN_B, PEAK, RUNWAYS,
  onRunway, runwayInfluence, applyRunwayFlattening,
} from './heightcore.js';

export function createRunways(scene) {
  const group = new THREE.Group();group.userData.collisionObstacle=true;group.userData.collisionLabel="airfield structure";

  // The asphalt and all painted markings belong to the terrain material.
  const markMat = tintUnlit(new THREE.MeshBasicMaterial({ vertexColors:true }));
  const lightGeo = new THREE.SphereGeometry(0.42, 7, 5);
  // NOT tinted, and that is the point of the distinction: an edge light emits, so it should
  // look the same at every hour and simply stop being noticeable when the sun is up.
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  // Compact fittings up close, retain the bright point on distant approaches.
  const compileLamp=lightMat.onBeforeCompile;
  lightMat.onBeforeCompile = (shader, renderer) => {
    compileLamp.call(lightMat,shader,renderer);
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float lampRange=length((modelViewMatrix*instanceMatrix[3]).xyz);
      transformed*=mix(.39,1.,smoothstep(20.,240.,lampRange));`);
  };
  // the stalk under each lamp, and the low plates along the verge
  const poleStalkGeo = new THREE.CylinderGeometry(0.055, 0.075, 0.95, 5);
  const stalkMat = new THREE.MeshStandardMaterial({ color: 0x6f7276, flatShading: true, roughness: 1 });
  const boardGeo = mergeGeometries([
    tintPart(new THREE.BoxGeometry(.14,.55,1.48),0x29363a),
    tintPart(new THREE.BoxGeometry(.157,.44,1.36),0xe5e5d7),
    ...[-1,1].flatMap(side=>[
      tintPart(new THREE.BoxGeometry(.09,.32,.09).translate(0,-.394,.47*side),0x636e6f),
      tintPart(new THREE.BoxGeometry(.17,.44,.17).translate(0,0,.485*side),0xd18a21)
    ])
  ]);
  // PUSHED ABOVE 1.0 SO THEY ACTUALLY GLOW. The whole lighting kit was here — edge rows,
  // thresholds, approach bars — but at hex colours every channel sat at or under 1.0,
  // and the bloom threshold is 1.25: not one lamp on the island could ever bloom. They
  // were dim beads at night, which is the one time a runway light earns its keep. Same
  // fix as the mast lamps (see landmarks.js): MeshBasic + the half-float composer keeps
  // values above 1.0, and bloom turns the excess into glow instead of clipping it. The
  // multipliers put the brightest channel near the masts' proven 2.4-2.6.
  const amber = new THREE.Color(0xffb347).multiplyScalar(2.4),
        green = new THREE.Color(0x53e07a).multiplyScalar(2.6),
        // REAL COLOURS. Edge lights are WHITE — amber is the caution zone near the ends,
        // not the whole runway — and the approach system is white centreline bars with red
        // side barrettes, which is the picture every night-landing photograph shows.
        lampWhite = new THREE.Color(0xffffff).multiplyScalar(2.3),
        lampRed = new THREE.Color(0xff3524).multiplyScalar(2.4);
  const mtx = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  q.identity();

  for (const r of RUNWAYS) {
    const g = new THREE.Group();
    g.position.set(r.x, r.elev, r.z);
    g.rotation.y = r.heading;

    // edge lights (amber) + threshold rows (green), unlit so they read as emissive.
    // EACH ONE STANDS ON A POLE now: the lamps used to be spheres floating at 0.5 with
    // nothing under them, which from low down read as beads hovering over the grass. The
    // stalk is what makes them read as fittings planted in the ground.
    const rows = Math.floor(r.length / 30) + 1;
    const nLights = rows * 2 + 10;
    const lights = new THREE.InstancedMesh(lightGeo, lightMat, nLights);
    const poles = new THREE.InstancedMesh(poleStalkGeo, stalkMat, nLights);
    const LAMP_Y = 0.95;
    let li = 0;
    s.set(1, 1, 1);
    const placeLight = (lx, lz, col) => {
      p.set(lx, LAMP_Y, lz);
      lights.setMatrixAt(li, mtx.compose(p, q, s));
      lights.setColorAt(li, col);
      p.set(lx, LAMP_Y * 0.5, lz);           // stalk spans ground to lamp
      poles.setMatrixAt(li, mtx.compose(p, q, s));
      li++;
    };
    for (let k = 0; k < rows; k++) {
      const lz = -(rows - 1) * 15 + k * 30;
      // white down the runway, amber over the outer ~40% of each half — the caution-zone
      // convention, and it also gives a pilot distance-remaining for free at night
      const col = Math.abs(lz) / (r.length / 2) > 0.58 ? amber : lampWhite;
      for (const side of [-1, 1]) placeLight(side * (r.width / 2 + 1.7), lz, col);
    }
    for (const end of [-1, 1]) {
      for (let k = 0; k < 5; k++) {
        placeLight(-r.width / 2 + (k + 0.5) * (r.width / 5), end * (r.length / 2 + 2.5), green);
      }
    }
    poles.count = li;
    poles.castShadow = true;
    g.add(lights, poles);

    // EDGE MARKER BOARDS down both verges, the low white plates that make the runway edge
    // legible on the ground when the lights are not lit. Spaced wider than the lamps so the
    // two patterns do not merge into one dotted line from the air.
    const boardN = Math.max(2, Math.floor(r.length / 90));
    const boards = new THREE.InstancedMesh(boardGeo, markMat, boardN * 2);
    let bi = 0;
    for (let k = 0; k < boardN; k++) {
      const lz = -r.length / 2 + 45 + k * 90;
      for (const side of [-1, 1]) {
        p.set(side * (r.width / 2 + 4.2), 0.46, lz);
        boards.setMatrixAt(bi++, mtx.compose(p, q, s));
      }
    }
    boards.count = bi;
    boards.castShadow = true;
    g.add(boards);
    lights.userData.brush=poles.userData.brush=boards.userData.brush=true;

    group.add(g);
  }

  const flat = { flatShading: true, roughness: 1 };
  const cream = new THREE.MeshStandardMaterial({ color: 0xf0e3c6, ...flat });
  const orange = new THREE.MeshStandardMaterial({ vertexColors:true, side: THREE.DoubleSide, ...flat });

  // windsock at every strip, off the edge near a threshold (shared geometries)
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 7, 6);
  const sockGeo=mergeGeometries([ ...Array.from({length:5},(_,i)=>
    tintPart(new THREE.CylinderGeometry(.5-.061*(i+1),.5-.061*i,.52,12,1,true)
      .translate(0,(i-2)*.52,0),i%2?0xfaf3dc:0xf25920)),
    tintPart(new THREE.TorusGeometry(.5,.029,5,16).rotateX(Math.PI/2).translate(0,-1.3,0),0x5d686b),
    tintPart(new THREE.CylinderGeometry(.021,.021,1,6).rotateZ(Math.PI/2).translate(0,-1.3,0),0x5d686b)
  ]);
  // The fabric pivots around its mouth. Join its hoop to the swivel.
  const socks = [];
  for (const r of RUNWAYS) {
    // Clear the 56.4 m B-52 wingspan and allow the sock to swing inward.
    const lx = Math.max(35, r.width / 2 + 9), lz = r.length / 2 - 30;
    const wx = r.x + lx * r._c + lz * r._s, wz = r.z - lx * r._s + lz * r._c;
    const wsock = new THREE.Group();
    wsock.position.set(wx, heightAt(wx, wz), wz); // blended apron ground
    const pole = new THREE.Mesh(poleGeo, cream);
    pole.position.y = 3.5;
    pole.castShadow = true;
    const pivot = new THREE.Group();
    pivot.position.y = 6.9;
    const tilt = new THREE.Group();
    const sock = new THREE.Mesh(sockGeo, orange);
    sock.rotation.z = Math.PI / 2; // apex points local -X, mouth at the pole
    sock.position.x = -1.3;
    sock.castShadow = true;
    tilt.add(sock);
    pivot.add(tilt);
    wsock.add(pole, pivot);
    wsock.userData.brush=true;
    group.add(wsock);
    socks.push({ pivot, tilt, ph: socks.length * 2.7 });
  }

  const beacons=airfieldBuildings(group,RUNWAYS);
  const beaconInst=new THREE.InstancedMesh(new THREE.SphereGeometry(.36,8,6),
    new THREE.MeshBasicMaterial(),beacons.length);
  const towers=group.children.filter(o=>o.isLOD&&o.name.endsWith(' ATC'));
  group.add(beaconInst);
  const _bc=new THREE.Color();

  // APPROACH LIGHTS: five crossbars marching out from each threshold along the
  // extended centreline. Placed in WORLD space and sampled onto the terrain —
  // parented to the strip they would float or bury themselves, because the
  // approach corridor slopes away from the graded pad.
  //
  // EACH BAR IS A FITTING, NOT A ROW OF FLOATING BEADS. The lamps used to hover at
  // 0.45 with nothing under them — the one place the game guarantees you look closely
  // at the ground, on short final, showed lights standing on air. Every bar now has a
  // horizontal rail on two legs, and its lamps share ONE ground height sampled at the
  // bar's centre: a real bar is level, and per-lamp terrain sampling had them
  // stair-stepping across their own frame.
  //
  // Colours per the standard picture: white centreline triples all five bars, red
  // barrettes flanking the three bars nearest the threshold.
  const APP_BARS = 5;
  const appLights = new THREE.InstancedMesh(lightGeo, lightMat, RUNWAYS.length * 2 * APP_BARS * 9);
  const railGeo = new THREE.BoxGeometry(1, 0.09, 0.09);
  const appFrames = new THREE.InstancedMesh(railGeo, stalkMat, RUNWAYS.length * 2 * APP_BARS);
  const appLegs = new THREE.InstancedMesh(poleStalkGeo, stalkMat, RUNWAYS.length * 2 * APP_BARS * 2);
  let ai = 0, afi = 0, ali = 0;
  const qr = new THREE.Quaternion(), Y_AXIS = new THREE.Vector3(0, 1, 0);
  for (const r of RUNWAYS) {
    qr.setFromAxisAngle(Y_AXIS, r.heading);
    for (const end of [-1, 1]) {
      for (let bar = 1; bar <= APP_BARS; bar++) {
        const lz = end * (r.length / 2 + bar * 58);
        // Stop the array at the bank or a cliff. Sample both feet and
        // the outer lamps so a sloping verge cannot leave one end floating.
        const cx = r.x + lz * r._s, cz = r.z + lz * r._c;
        const redBar = bar <= 3, span=redBar?22.5:11.5;
        const ground=u=>heightAt(cx+u*r._c,cz-u*r._s);
        const left=ground(-.32*span), right=ground(.32*span);
        const levels=[left,right,ground(0),ground(-span/2),ground(span/2)];
        const gy=Math.max(...levels), low=Math.min(...levels);
        if(low<1.5 || gy-low>2.5 || Math.abs(gy-r.elev)>bar*6)break;
        const lamps = redBar ? [[-10.5, lampRed], [-8.5, lampRed], [-6.5, lampRed], [-5, lampWhite], [0, lampWhite], [5, lampWhite], [6.5, lampRed], [8.5, lampRed], [10.5, lampRed]]
                             : [[-5, lampWhite], [0, lampWhite], [5, lampWhite]];
        s.set(1.25, 1.25, 1.25);
        for (const [lx, col] of lamps) {
          const wx = r.x + lx * r._c + lz * r._s, wz = r.z - lx * r._s + lz * r._c;
          p.set(wx, gy + 0.55, wz);
          appLights.setMatrixAt(ai, mtx.compose(p, q, s));
          appLights.setColorAt(ai++, col);
        }
        // the rail spans the lamps; two legs carry it to the ground

        p.set(cx, gy + 0.38, cz);
        s.set(span, 1, 1);
        appFrames.setMatrixAt(afi++, mtx.compose(p, qr, s));
        for (const leg of [-0.32, 0.32]) {
          const lx = leg * span;
          const wx = r.x + lx * r._c + lz * r._s, wz = r.z - lx * r._s + lz * r._c;
          const base=(leg<0?left:right)-.18;
          const rise=gy+.38-base;
          p.set(wx,base+rise/2,wz);
          s.set(1,rise/.95,1);
          appLegs.setMatrixAt(ali++, mtx.compose(p, qr, s));
        }
      }
    }
  }
  appLights.count = ai;
  appFrames.count = afi; appFrames.castShadow = true;
  appLegs.count = ali;
  appLights.userData.brush=appFrames.userData.brush=appLegs.userData.brush=true;
  group.add(appLights, appFrames, appLegs);

  // Civil field service apron
  const r0 = RUNWAYS[0];
  const hx = r0.x + -52 * r0._c + 150 * r0._s, hz = r0.z - -52 * r0._s + 150 * r0._c;
  const yard = new THREE.Group();yard.userData.collisionLabel="hangar or airport equipment";
  yard.userData.fracture=[46,31];
  yard.position.set(hx, heightAt(hx, hz), hz);
  yard.rotation.y = r0.heading;
  group.add(yard);
  groundPad(hx,hz,39,26,r0.heading,.56);

  buildApron(yard,r0);
  const steel=new THREE.MeshStandardMaterial({color:0x8d9298,...flat});

  // perimeter posts along the back of the yard, instanced
  const postGeo = new THREE.CylinderGeometry(0.09, 0.09, 1.5, 5);
  const posts = new THREE.InstancedMesh(postGeo, steel, 14);
  for (let i = 0; i < 14; i++) {
    mtx.makeTranslation(-30 + i * 4.4, 0.75, -17.5);
    posts.setMatrixAt(i, mtx);
  }
  posts.instanceMatrix.needsUpdate = true;
  yard.add(posts);

  commitGround();
  scene.add(group);

  function update(time) {
    for (const w of socks) {
      w.pivot.rotation.y = 2.3 + (noise2(time * 0.1, 3.3 + w.ph) - 0.5) * 1.1;
      w.tilt.rotation.z = 0.35 - noise2(time * 0.6, 8.1 + w.ph) * 0.25;
    }
    // aerodrome beacon: a rotating lamp seen from a fixed point reads as a
    // sharp flash, not a fade — hence the narrow pulse rather than a sine
    // Instanced now, so the flash is per-instance colour and per-instance scale rather than
    // a material and a transform per tower.
    for (let i = 0; i < beacons.length; i++) {
      const ph = (time * 0.55 + i * 1.37) % 1;
      const flash = ph < 0.11 ? 1 : (ph < 0.5 && ph > 0.39 ? 0.75 : 0.06);
      // x2.6 so the peak crosses the 1.25 bloom threshold: the pulse pattern was already
      // here, but it topped out at exactly 1.0 — a flash that could never actually flash
      beaconInst.setColorAt(i, _bc.setRGB(flash * 2.6, flash * (0.55 + 0.45 * flash) * 2.6, flash * 0.91));
      const sc = towers[i]?.visible===false ? 0 : 0.55 + flash * 0.75;
      const t = beacons[i];
      mtx.makeScale(sc,sc,sc).setPosition(t.x,t.y,t.z);
      beaconInst.setMatrixAt(i, mtx);
    }
    beaconInst.instanceMatrix.needsUpdate = true;
    if (beaconInst.instanceColor) beaconInst.instanceColor.needsUpdate = true;
  }
  return { update };
}
