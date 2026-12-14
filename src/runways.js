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
import { injectGroundFX } from './groundfx.js';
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

  // Shared aggregate and paving seams. The full width maps to one strip.
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const ctx = cv.getContext('2d');
  const asphalt=ctx.createImageData(512,512);
  let seed=365;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let x=0;x<512;x++){
    const edge=Math.abs(x-255.5)/256;
    const base=78+edge**5*15+rand()*3-(x%85===0?10:0);
    for(let y=0;y<512;y++){
      const i=(y*512+x)*4,v=base+(rand()+rand()-1)*20;
      asphalt.data[i]=v; asphalt.data[i+1]=v+1;
      asphalt.data[i+2]=v+2; asphalt.data[i+3]=255;
    }
  }
  ctx.putImageData(asphalt,0,0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.repeat.y = 24;

  const markGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  // Paint on tarmac, and paint is lit like anything else — but a MeshBasicMaterial is not, so
  // the markings held their midday grey while the runway under them went orange and then
  // dark. Tinted rather than converted to a lit material: these are instanced by the hundred
  // and stay flat and legible from the air, which is why they were Basic to begin with.
  const markMat = tintUnlit(new THREE.MeshBasicMaterial({ color: 0xd6d6ca }));
  const lightGeo = new THREE.SphereGeometry(0.42, 8, 6);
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
  const boardGeo = new THREE.BoxGeometry(0.14, 0.62, 1.5);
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

  // designation-number quads: one canvas per distinct label, tinted like the other paint
  const numGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const numTexCache = {};
  const numMat = (label) => {
    if (!numTexCache[label]) {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 192;
      const x = c.getContext('2d');
      x.clearRect(0, 0, 128, 192);
      x.fillStyle = '#dcdcd0';
      x.font = '700 118px Arial, sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(label, 64, 100);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      numTexCache[label] = tintUnlit(new THREE.MeshBasicMaterial({ map: t, transparent: true }));
    }
    return numTexCache[label];
  };

  for (const r of RUNWAYS) {
    const g = new THREE.Group();
    g.position.set(r.x, r.elev, r.z);
    g.rotation.y = r.heading;

    const stripMat = new THREE.MeshStandardMaterial({ map: tex, roughness: .91, flatShading: true });
    injectGroundFX(stripMat, { detail: false, runway:true });
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(r.width, r.length, 1, 10).rotateX(-Math.PI / 2),
      stripMat
    );
    strip.position.y = 0.08;
    strip.receiveShadow = true;
    g.add(strip);

    // white markings: centerline dashes + threshold piano bars
    const dashN = Math.floor((r.length - 80) / 30) + 1;
    const marks = new THREE.InstancedMesh(markGeo, markMat, dashN + 18);
    let mi = 0;
    for (let k = 0; k < dashN; k++) {
      p.set(0, 0.12, -(dashN - 1) * 15 + k * 30);
      s.set(0.6, 1, 10);
      marks.setMatrixAt(mi++, mtx.compose(p, q, s));
    }
    const slot = r.width / 6;
    for (const side of [-1,1]) {
      p.set(side*(r.width/2-.65),.115,0);
      s.set(.32,1,r.length-6);
      marks.setMatrixAt(mi++,mtx.compose(p,q,s));
      for (const end of [-1,1]) {
        p.set(side*r.width*.245,.12,end*r.length*.32);
        s.set(1.65,1,16);
        marks.setMatrixAt(mi++,mtx.compose(p,q,s));
      }
    }
    for (const end of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        p.set(-r.width / 2 + (k + 0.5) * slot, 0.12, end * (r.length / 2 - 10));
        s.set(slot * 0.5, 1, 9);
        marks.setMatrixAt(mi++, mtx.compose(p, q, s));
      }
    }
    g.add(marks);

    // RUNWAY DESIGNATION NUMBERS, one per threshold, from the strip's real bearing.
    // The designator is the magnetic-style heading you fly WHEN LANDING OVER that end,
    // rounded to tens — so the two ends differ by 18, exactly like the real thing. Painted
    // just inside the piano keys, top of the glyph toward the runway centre, which is what
    // makes it read upright to a pilot on final and upside-down to everyone else.
    for (const end of [-1, 1]) {
      const brg = Math.atan2(-end * Math.sin(r.heading), end * Math.cos(r.heading));
      let n = Math.round(((brg * 180 / Math.PI + 360) % 360) / 10);
      if (n === 0) n = 36;
      const label = String(n).padStart(2, '0');
      const numMesh = new THREE.Mesh(numGeo, numMat(label));
      numMesh.position.set(0, 0.125, end * (r.length / 2 - 26));
      numMesh.rotation.y = end === 1 ? 0 : Math.PI;
      numMesh.scale.set(7, 1, 10);
      g.add(numMesh);
    }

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
        p.set(side * (r.width / 2 + 4.2), 0.42, lz);
        boards.setMatrixAt(bi++, mtx.compose(p, q, s));
      }
    }
    boards.count = bi;
    boards.castShadow = true;
    g.add(boards);

    group.add(g);
  }

  const flat = { flatShading: true, roughness: 1 };
  const cream = new THREE.MeshStandardMaterial({ color: 0xf0e3c6, ...flat });
  const red = new THREE.MeshStandardMaterial({ color: 0xb04a3a, ...flat });
  const orange = new THREE.MeshStandardMaterial({ vertexColors:true, side: THREE.DoubleSide, ...flat });

  // windsock at every strip, off the edge near a threshold (shared geometries)
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 7, 6);
  const sockGeo=mergeGeometries(Array.from({length:5},(_,i)=>
    tintPart(new THREE.CylinderGeometry(.5-.061*(i+1),.5-.061*i,.52,12,1,true)
      .translate(0,(i-2)*.52,0),i%2?0xfaf3dc:0xf25920)));
  const socks = [];
  for (const r of RUNWAYS) {
    const lx = r.width / 2 + 9, lz = r.length / 2 - 30;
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
    sock.position.x = -1.4;
    sock.castShadow = true;
    tilt.add(sock);
    pivot.add(tilt);
    wsock.add(pole, pivot);
    group.add(wsock);
    socks.push({ pivot, tilt, ph: socks.length * 2.7 });
  }

  // CONTROL TOWER at every strip: shaft, glazed cab, gallery, mast and a
  // flashing aerodrome beacon. Stands off the side opposite the windsock so
  // the two read as one little airfield rather than a cluster of poles.
  // (No transmission material on the glazing — it triggers three's
  // transmission pass, which renders the ocean shader black.)
  const concrete = new THREE.MeshStandardMaterial({ color: 0xd7d2c4, ...flat });
  const glass = new THREE.MeshStandardMaterial({ color: 0x2b4256, ...flat, roughness: 0.35, metalness: 0.25 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8d9298, ...flat });
  // INSTANCED ACROSS THE STRIPS, which is what pays for the extra detail. Every part used
  // to be its own Mesh per runway, so an eight-strip island spent 48 draw calls on towers
  // alone; as instanced parts it is eleven however many strips the seed produces, and the
  // plinth, the gallery railing and the antenna cross-arm are then free.
  const UP = new THREE.Vector3(0, 1, 0);
  const tq = new THREE.Quaternion(), tp = new THREE.Vector3(), ts = new THREE.Vector3(1, 1, 1);
  const NT = RUNWAYS.length;
  const towerAt = RUNWAYS.map((r) => {
    // opposite side from the windsock, a third of the way along the strip
    const lx = -(r.width / 2 + 34), lz = -r.length / 2 + 110;
    const tx = r.x + lx * r._c + lz * r._s, tz = r.z - lx * r._s + lz * r._c;
    return { x: tx, y: heightAt(tx, tz) - 0.6, z: tz, h: r.heading };
  });
  const towerPart = (geo, mat, yy, shadow = true) => {
    const im = new THREE.InstancedMesh(geo, mat, NT);
    for (let i = 0; i < NT; i++) {
      const t = towerAt[i];
      tq.setFromAxisAngle(UP, t.h);
      tp.set(t.x, t.y + yy, t.z);
      mtx.compose(tp, tq, ts);
      im.setMatrixAt(i, mtx);
    }
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = shadow; im.receiveShadow = shadow;
    group.add(im);
    return im;
  };

  // A splayed plinth and a tapering shaft read as something built to stand up in wind; the
  // old single barrel read as a pipe. The glazed band partway up is the stairwell, and it
  // is what gives the shaft a sense of scale from the air.
  towerPart(new THREE.CylinderGeometry(3.5, 4.2, 1.8, 8), concrete, 0.9);
  towerPart(new THREE.CylinderGeometry(2.0, 2.9, 10.2, 8), concrete, 6.9);
  towerPart(new THREE.CylinderGeometry(2.32, 2.32, 1.5, 8), glass, 8.4, false);
  towerPart(new THREE.CylinderGeometry(4.3, 4.3, 0.35, 8), concrete, 12.2);
  // gallery railing: a thin ring standing on the balcony edge
  const rail=[new THREE.TorusGeometry(4.15,.064,5,24).rotateX(Math.PI/2)];
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8;
    rail.push(new THREE.CylinderGeometry(.044,.044,.78,5).translate(4.15,-.38,0).rotateY(a));
    if(i%2===0)rail.push(new THREE.BoxGeometry(.21,2.7,.16).rotateZ(-.13).translate(3.34,.6,0).rotateY(a));
  }
  towerPart(mergeGeometries(rail),steel,13.1,false);
  towerPart(new THREE.CylinderGeometry(3.5, 3.15, 2.6, 8), glass, 13.7);
  towerPart(new THREE.CylinderGeometry(3.9, 3.7, 0.5, 8), concrete, 15.2);
  towerPart(new THREE.CylinderGeometry(0.09, 0.09, 3.4, 4), steel, 17.0, false);
  // antenna cross-arms, the detail that makes a mast read as a mast
  towerPart(new THREE.BoxGeometry(2.4, 0.07, 0.07), steel, 17.7, false);
  towerPart(new THREE.BoxGeometry(1.6, 0.07, 0.07), steel, 18.4, false);
  const beaconGeo = new THREE.SphereGeometry(0.55, 8, 6);
  const beaconInst = towerPart(beaconGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), 19.0, false);
  const _bc = new THREE.Color();
  for (let i = 0; i < NT; i++) beaconInst.setColorAt(i, _bc.setRGB(1, 1, 1));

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
        // one ground height for the whole bar, sampled at its centre
        const cx = r.x + lz * r._s, cz = r.z + lz * r._c;
        const gy = Math.max(0.2, heightAt(cx, cz));
        const redBar = bar <= 3;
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
        const span = (redBar ? 22.5 : 11.5);
        p.set(cx, gy + 0.38, cz);
        s.set(span, 1, 1);
        appFrames.setMatrixAt(afi++, mtx.compose(p, qr, s));
        for (const leg of [-0.32, 0.32]) {
          const lx = leg * span;
          const wx = r.x + lx * r._c + lz * r._s, wz = r.z - lx * r._s + lz * r._c;
          p.set(wx, gy + 0.19, wz);
          s.set(1, 0.42, 1);          // the 0.95 stalk cut down to reach rail height
          appLegs.setMatrixAt(ali++, mtx.compose(p, qr, s));
        }
      }
    }
  }
  appLights.count = ai;
  appFrames.count = afi; appFrames.castShadow = true;
  appLegs.count = ali;
  group.add(appLights, appFrames, appLegs);

  // ── AIRFIELD BUILDINGS, beside the primary strip ────────────────────────
  //
  // One red shed with a pyramid on top does not read as an aerodrome — it reads as a barn
  // that happens to be near a runway, which is what it looked like. What makes a small
  // field legible from the air is the APRON and the fact that things face it: a pale
  // concrete pad with the hangar mouth opening onto it, vehicles and tanks parked on it,
  // and everything squared to the runway rather than scattered.
  //
  // All of it is axis-aligned boxes and cylinders inside one group that carries the strip's
  // heading, so nothing here depends on getting a rotation order right.
  const r0 = RUNWAYS[0];
  const hx = r0.x + -52 * r0._c + 150 * r0._s, hz = r0.z - -52 * r0._s + 150 * r0._c;
  const yard = new THREE.Group();yard.userData.collisionLabel="hangar or airport equipment";
  yard.position.set(hx, heightAt(hx, hz), hz);
  yard.rotation.y = r0.heading;
  group.add(yard);
  groundPad(hx,hz,39,26,r0.heading,.56);
  commitGround();

  const panel = new THREE.MeshStandardMaterial({ color: 0xb9bcb4, ...flat });   // corrugated metal
  const roofMet = new THREE.MeshStandardMaterial({ color: 0x53585c, ...flat });
  const pad=document.createElement('canvas');
  pad.width=1024;pad.height=680;
  const pg=pad.getContext('2d');
  for(let i=0;i<13;i++)for(let j=0;j<9;j++){
    const grey=130+Math.floor(rand()*10);
    pg.fillStyle='rgb('+grey+','+grey+','+(grey-4)+')';
    pg.fillRect(i*79,j*76,79,76);
    pg.strokeStyle='rgba(34,31,27,.28)';pg.strokeRect(i*79,j*76,79,76);
  }
  // Parking bays and a worn centreline on the apron, facing the hangar.
  pg.strokeStyle='rgba(249,202,91,.76)';pg.lineWidth=2.8;
  pg.beginPath();pg.moveTo(348,340);pg.lineTo(1024,340);pg.stroke();
  for(const z of [128,528])pg.strokeRect(377,z-52,188,104);
  for(let i=0;i<23000;i++){
    pg.fillStyle=rand()<.5?'rgba(26,22,17,.084)':'rgba(250,248,245,.083)';
    pg.fillRect(rand()*1024,rand()*680,1+rand()*4,rand()*3);
  }
  const padTex=new THREE.CanvasTexture(pad);padTex.colorSpace=THREE.SRGBColorSpace;padTex.anisotropy=8;
  const apronMat=new THREE.MeshStandardMaterial({map:padTex,...flat});
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x6c7076, ...flat });

  const add = (geo, mat, x, y, z, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast; m.receiveShadow = true;
    yard.add(m);
    return m;
  };

  // apron: the pad everything else sits on, running toward the runway edge
  // Follow the rising verge outside the parking area.
  const slab=new THREE.BoxGeometry(52,.35,34,26,1,17),sp=slab.attributes.position;
  for(let i=0;i<sp.count;i++){
    const x=sp.getX(i)+12,z=sp.getZ(i);
    const dh=heightAt(hx+x*r0._c+z*r0._s,hz-x*r0._s+z*r0._c)-yard.position.y;
    sp.setY(i,sp.getY(i)+Math.max(0,dh-.2));
  }
  slab.computeVertexNormals();
  // It is a ground skin, so keep it outside the obstacle hierarchy.
  const paving=new THREE.Mesh(slab,apronMat);
  paving.receiveShadow=true;paving.rotation.y=r0.heading;
  paving.position.set(hx+12*r0._c,yard.position.y+.12,hz-12*r0._s);
  scene.add(paving);

  // MAIN HANGAR. Wide and shallow with a low ridge, which is the proportion of a real
  // general-aviation hangar; the old one was a house. The mouth faces the apron.
  add(new THREE.BoxGeometry(20, 7.2, 15), panel, -8, 3.4, 0);
  const roof=[];
  for(const s of [-1,1]){
    roof.push(new THREE.BoxGeometry(21.65,.21,8.56).rotateX(s*.28).translate(-8,8.19,s*4.08));
    for(let i=0;i<14;i++)roof.push(new THREE.BoxGeometry(.09,.13,8.52).rotateX(s*.28).translate(-18+i*1.54,8.32,s*4.08));
  }
  // Fill the gables with a single extruded triangular section.
  const shape=new THREE.Shape();
  shape.moveTo(-7.5,0);shape.lineTo(7.5,0);shape.lineTo(0,2.2);shape.closePath();
  add(new THREE.ExtrudeGeometry(shape,{depth:20,bevelEnabled:false}).rotateY(Math.PI/2),panel,-18,7,0);
  add(mergeGeometries(roof),roofMet,0,0,0);
  // eaves: a thin slab a little wider than the walls, so the roof has a lip and the wall
  // gets a shadow line under it instead of meeting the roof in a bare seam
  add(new THREE.BoxGeometry(21.6, 0.3, 16.4), roofMet, -8, 6.95, 0);
  // the door itself, inset, with sliding leaves
  add(new THREE.BoxGeometry(0.4, 5.6, 12.4), doorMat, 2.1, 2.9, 0, false);
  const rails=[],panes=[];
  for(let i=0;i<6;i++){
    const z=-5.2+i*2.08;
    rails.push(new THREE.BoxGeometry(.22,5.4,.15).translate(2.35,2.9,z));
    panes.push(new THREE.BoxGeometry(.09,.71,1.79).translate(2.34,4.52,z));
  }
  for(const s of [-1,1])for(let i=0;i<7;i++)
    panes.push(new THREE.BoxGeometry(2.37,1.24,.14).translate(-16.5+2.8*i,5.37,7.51*s));
  // A 1 x 2.1 m personnel door on either side gives the shed a human scale.
  for(const s of [-1,1]){
    const z=s*7.54;
    panes.push(new THREE.BoxGeometry(1,2.1,.09).translate(-1,1.34,z));
    rails.push(new THREE.BoxGeometry(.78,1.18,.05).translate(-1,.98,z+s*.05),
      new THREE.BoxGeometry(.19,.045,.09).translate(-.69,1.32,z+s*.095),
      new THREE.BoxGeometry(1.34,.09,.63).translate(-1,2.57,z+s*.24));
  }
  add(mergeGeometries(rails),panel,0,0,0,false);
  add(mergeGeometries(panes),glass,0,0,0,false);
  // office lean-to on the far end, lower and in the trim colour
  add(new THREE.BoxGeometry(6.4, 3.4, 7), red, -21, 1.7, 3.4);
  add(new THREE.BoxGeometry(7.0, 0.26, 7.6), roofMet, -21, 3.5, 3.4);
  add(new THREE.BoxGeometry(0.16, 1.1, 4.6), glass, -17.75, 2.3, 3.4, false);

  // FUEL: two horizontal tanks on stands. rotateZ puts a cylinder's axis along X, which is
  // the one cylinder transform that needs no thinking about.
  const fittings=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.65});
  const tankGeo=mergeGeometries([
    tintPart(new THREE.CylinderGeometry(1.5,1.5,6.4,16).rotateZ(Math.PI/2),0xebe4d6),
    ...[-1,1].map(s=>tintPart(new THREE.CylinderGeometry(1.55,1.55,.19,16).rotateZ(Math.PI/2).translate(2.4*s,0,0),0x8e3832)),
    tintPart(new THREE.CylinderGeometry(.4,.4,.32,10).translate(0,1.54,0),0x555d5e)
  ]);
  for (const z of [-11.5, -7.6]) {
    add(tankGeo, fittings, 20, 2.3, z);
    add(new THREE.BoxGeometry(0.5, 1.4, 0.5), steel, 17.6, 0.9, z, false);
    add(new THREE.BoxGeometry(0.5, 1.4, 0.5), steel, 22.4, 0.9, z, false);
  }

  // A windsock is not the only thing that moves on an airfield, but it is the only thing
  // that has to — these just have to be THERE, so they are static and cheap.
  function vehicle(x,z,bowser){
    const parts=[],r=bowser?.46:.34,d=bowser?.93:.69;
    const box=(hex,w,h,l,x,y,z)=>parts.push(tintPart(new THREE.BoxGeometry(w,h,l).translate(x,y,z),hex));
    box(0x444a4a,bowser?7:2.8,.43,2*d,0,r+.11,0);
    const cab=bowser?-2.65:.07;
    box(bowser?0xac3c29:0xe9a437,1.59,.66,1.95*d,cab,r+.56,0);
    box(0x2a4355,1.4,.69,1.84*d,cab,r+1.22,0);
    box(0xe4dbc5,1.64,.15,2*d,cab,r+1.63,0);
    if(bowser)parts.push(tintPart(new THREE.CylinderGeometry(.94,.94,5,16).rotateZ(Math.PI/2).translate(.85,1.72,0),0xe3dcc9));
    else box(0xd99932,.64,.41,1.91*d,-1,.88,0);
    for(const s of [-1,1])for(const axle of [-1,1]){
      const a=axle*(bowser?2.45:.93);
      parts.push(tintPart(new THREE.CylinderGeometry(r,r,.31,12).rotateX(Math.PI/2).translate(a,r,s*d),0x252928));
      parts.push(tintPart(new THREE.CylinderGeometry(.51*r,.51*r,.06,8).rotateX(Math.PI/2).translate(a,r,s*(d+.16)),0x888f93));
      box(0x65594b,.09,.75,.084,cab+axle*.67,r+1.23,s*d*.9);
    }
    add(mergeGeometries(parts),fittings,x,.29,z);
  }
  vehicle(9,9.5,true);
  vehicle(14,12.2,false);

  // perimeter posts along the back of the yard, instanced
  const postGeo = new THREE.CylinderGeometry(0.09, 0.09, 1.5, 5);
  const posts = new THREE.InstancedMesh(postGeo, steel, 14);
  for (let i = 0; i < 14; i++) {
    tq.identity();
    tp.set(-30 + i * 4.4, 0.75, -17.5);
    mtx.compose(tp, tq, ts);
    posts.setMatrixAt(i, mtx);
  }
  posts.instanceMatrix.needsUpdate = true;
  yard.add(posts);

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
    for (let i = 0; i < NT; i++) {
      const ph = (time * 0.55 + i * 1.37) % 1;
      const flash = ph < 0.11 ? 1 : (ph < 0.5 && ph > 0.39 ? 0.75 : 0.06);
      // x2.6 so the peak crosses the 1.25 bloom threshold: the pulse pattern was already
      // here, but it topped out at exactly 1.0 — a flash that could never actually flash
      beaconInst.setColorAt(i, _bc.setRGB(flash * 2.6, flash * (0.55 + 0.45 * flash) * 2.6, flash * 0.91));
      const sc = 0.55 + flash * 0.75;
      const t = towerAt[i];
      tq.setFromAxisAngle(UP, t.h);
      tp.set(t.x, t.y + 19.0, t.z);
      mtx.compose(tp, tq, ts.set(sc, sc, sc));
      beaconInst.setMatrixAt(i, mtx);
    }
    ts.set(1, 1, 1);
    beaconInst.instanceMatrix.needsUpdate = true;
    if (beaconInst.instanceColor) beaconInst.instanceColor.needsUpdate = true;
  }
  return { update };
}
