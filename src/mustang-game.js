/**
 * Host-game compatibility for the canonical Blender Mustang adapter.
 * The asset owns its visual rig; the host still owns flight and crash physics.
 * Assembly containers are IDENTITY children of visualRoot: moving an authored
 * scene-root node into one never changes the coordinates expected by its clips.
 */
import * as THREE from 'three';
import {woodlandUniform} from './woodland-coverage.js';
import {SKY} from './atmosphere.js';
import {updateSkin} from './aircraft-art.js';
import {
  loadPlane as loadAsset,
  updatePlaneVisual as updateAssetVisual,
} from '../assets/mustang/mustang.js';
export { aircraftInfo, aircraftCapabilities, disposePlane } from '../assets/mustang/mustang.js';

// The adapter exposes both skins in the same authored coordinates (+Z down).
// Seat the outer lip in the actual upper wing, including its local washout.
// Index the nearby triangles by chord once at load. Preserve the wing rig,
// UV islands and authored sharp edges at the ends of the fairing.
function fitRootFairings(plane){
  const wings=new Map(),lips=[];
  plane.group.traverse(o=>{
    if(!o.isMesh)return;
    const g=o.geometry,mat=o.material.name;
    if(mat==='P51D_06_RootFairing')lips.push(o);
    if(mat==='P51D_02_Wing'&&g.attributes.position.count>8000)
      wings.set(Math.sign(g.attributes.position.getX(0)),g);
  });
  for(const node of lips){
    const g=node.geometry=node.geometry.clone(),p=g.attributes.position,n=g.attributes.normal;
    const wing=wings.get(Math.sign(p.getX(0)));
    if(!wing?.index)continue;
    const {position:w,normal:nw}=wing.attributes,idx=wing.index.array;
    const bins=new Map(),a=new THREE.Vector3(),b=a.clone(),c=a.clone();
    const pt=a.clone(),weights=a.clone(),axis=a.clone(),temp=a.clone();
    for(let i=0;i<idx.length;i+=3){
      const j=idx[i],k=idx[i+1],l=idx[i+2];
      if(Math.abs(w.getX(j))>1.1||nw.getZ(j)>-.35)continue;
      const lo=Math.min(w.getY(j),w.getY(k),w.getY(l)),hi=Math.max(w.getY(j),w.getY(k),w.getY(l));
      for(let h=Math.floor(lo*16);h<=Math.floor(hi*16);h++){
        if(!bins.has(h))bins.set(h,[]);
        bins.get(h).push(i);
      }
    }
    for(let i=0;i<p.count;i++){
      pt.fromBufferAttribute(p,i);
      const blend=THREE.MathUtils.smoothstep(Math.abs(pt.x),.65,.91);
      if(!blend)continue;
      pt.z=0;
      for(const t of bins.get(Math.floor(pt.y*16))??[]){
        const j=idx[t],k=idx[t+1],l=idx[t+2];
        a.set(w.getX(j),w.getY(j),0);b.set(w.getX(k),w.getY(k),0);c.set(w.getX(l),w.getY(l),0);
        THREE.Triangle.getBarycoord(pt,a,b,c,weights);
        if(Math.min(weights.x,weights.y,weights.z)<-1e-5)continue;
        const z=weights.x*w.getZ(j)+weights.y*w.getZ(k)+weights.z*w.getZ(l);
        if(Math.abs(z-p.getZ(i))>.034)continue;
        p.setZ(i,THREE.MathUtils.lerp(p.getZ(i),z+.0015,blend));
        axis.fromBufferAttribute(nw,j).multiplyScalar(weights.x)
          .addScaledVector(temp.fromBufferAttribute(nw,k),weights.y)
          .addScaledVector(temp.fromBufferAttribute(nw,l),weights.z).normalize();
        temp.fromBufferAttribute(n,i);
        if(temp.dot(axis)>.5)n.setXYZ(i,...temp.lerp(axis,blend).normalize());
        break;
      }
    }
    g.computeBoundingBox();g.computeBoundingSphere();
  }
}

const ASSEMBLIES = {
  fuselage: { name: 'Mustang fuselage and cockpit' },
  wingPort: { name: 'Mustang port wing assembly', strength: 15 },
  wingStarboard: { name: 'Mustang starboard wing assembly', strength: 21 },
  stabilizerPort: { name: 'Mustang port stabilizer and elevator', strength: 34 },
  stabilizerStarboard: { name: 'Mustang starboard stabilizer and elevator', strength: 34 },
  fin: { name: 'Mustang fin and rudder', strength: 26 },
  propeller: { name: 'Mustang propeller assembly', strength: 7, collision: false },
  tailGear: { name: 'Mustang tailwheel assembly', strength: 19 },
};

// The authored whole-airframe aft extension also stretches the tail tyre/hub
// along Z: its rolling section becomes 318 x 331.395mm instead of circular.
// Spinning that ellipse causes up to 6.7mm ground penetration. Compensate ONLY
// those two spinning geometries in the host copy, around their actual spindle.
// The canonical GLB, rig, node transforms, axle position and materials remain
// unchanged. applyMatrix4 also applies the proper inverse-transpose to normals.
function normalizeTailwheelRollingGeometry(plane) {
  const wheel = plane.tailWheelSpin;
  if (!wheel) throw new Error('Mustang tailwheel spindle is missing.');
  plane.group.updateMatrixWorld(true);
  const inverse = wheel.matrixWorld.clone().invert(), point = new THREE.Vector3();
  const owners = [], tireBox = new THREE.Box3();
  wheel.traverse(node => {
    if (!node.isMesh || !['tail-tire', 'tail-cast-hub'].includes(ancestorData(node, 'detail_role'))) return;
    const toSpindle = new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld);
    owners.push({ node, toSpindle });
    if (ancestorData(node, 'detail_role') === 'tail-tire') {
      for (let i = 0; i < node.geometry.attributes.position.count; i++) {
        node.getVertexPosition(i, point).applyMatrix4(toSpindle);
        tireBox.expandByPoint(point);
      }
    }
  });
  if (tireBox.isEmpty() || !owners.some(({ node }) => ancestorData(node, 'detail_role') === 'tail-cast-hub'))
    throw new Error('Mustang tailwheel rolling geometry is incomplete.');
  const diameters = tireBox.getSize(new THREE.Vector3());
  const radialZScale = diameters.y / diameters.z;
  if (!(radialZScale > .9 && radialZScale < 1.1)) throw new Error('Unexpected Mustang tailwheel rolling proportions.');
  const scale = new THREE.Matrix4().makeScale(1, 1, radialZScale), corrected = [];
  for (const { node, toSpindle } of owners) {
    const correction = toSpindle.clone().invert().multiply(scale).multiply(toSpindle);
    node.geometry = node.geometry.clone().applyMatrix4(correction);
    node.userData.gameGeometryCorrection = 'tailwheel-aft-stretch-compensation';
    corrected.push({ name: node.name, role: ancestorData(node, 'detail_role'), matrix: correction.toArray() });
  }
  plane.integrationCorrections = { tailwheelRollingGeometry: {
    reason: 'Compensate authored aft-datum Z stretch of rotating tyre and hub only',
    canonicalAssetUnchanged: true, sourceDiameterY: diameters.y, sourceDiameterZ: diameters.z,
    radialZScale, frame: 'wheel_tail spindle local', corrected,
  } };
}

// Most structural owners are declared in source extras. Fixed tail surfaces
// do not have semantic role tags, so use their original GLB names (not the
// sanitized names generated by GLTFLoader) for those two explicit fallbacks.
function sourceName(plane, node) {
  const index = plane.gltf.parser.associations.get(node)?.nodes;
  return plane.gltf.parser.json.nodes[index]?.name || node.userData.name || node.name;
}

function assemblyFor(plane, node) {
  const data = node.userData, id = data.control_id || '';
  const name = sourceName(plane, node);
  if (id === 'propeller_spin' || data.propeller_animation_version) return 'propeller';
  if (id === 'gear_tail' || data.detail_role === 'tail-steering-link' ||
      name.startsWith('RIG | Tail steering link fixed anchor')) return 'tailGear';
  if (id === 'rudder' || data.tail_geometry_revision) return 'fin';
  for (const [side, suffix] of [['port', 'Port'], ['starboard', 'Starboard']]) {
    if (id === `elevator_${side}` || name === `P51D | ${side} continuous horizontal tail`)
      return `stabilizer${suffix}`;
    if (data.wing_flex_side === side || data.control_flex_side === side ||
        id === `gear_${side}` || id === `gear_door_main-trunnion_${side}` ||
        (data.assembly_side === side && ['main-retract-cylinder', 'main-retract-rod', 'main-trunnion'].includes(data.detail_role)))
      return `wing${suffix}`;
  }
  // Fixed wing-root fillets, belly-mounted inner doors, and fixed tail bearing
  // carriers remain on the fuselage when their adjoining assembly shears.
  return 'fuselage';
}

function installAssemblies(plane) {
  const originals = [...plane.visualRoot.children];
  const semanticParts = {};
  for (const [id, definition] of Object.entries(ASSEMBLIES)) {
    const object = new THREE.Group();
    object.name = definition.name;
    object.userData.gameAssembly = id;
    plane.visualRoot.add(object);
    semanticParts[id] = object;
  }
  for (const node of originals) semanticParts[assemblyFor(plane, node)].add(node);
  for (const [id, object] of Object.entries(semanticParts)) {
    if (!object.children.length) throw new Error(`Mustang compatibility assembly is empty: ${id}`);
  }
  plane.semanticParts = semanticParts;
  plane.breakawayParts = Object.entries(semanticParts)
    .filter(([id]) => Number.isFinite(ASSEMBLIES[id].strength))
    .map(([id, object]) => ({ object, strength: ASSEMBLIES[id].strength, aeroSurface: id === "tailGear" ? undefined : id }));
  // The cockpit survives wing-shedding impacts, but is not indestructible.
  // Keep one central section as the physical/camera anchor after hull breakup.
  plane.breakawayParts.push(
    {object:plane.canopy,strength:48,hitPoints:72,cell:2.1,density:18},
    {object:semanticParts.fuselage,strength:90,hitPoints:160,cell:2.4,density:24,retainCore:true},
  );
  // Authored fittings and control surfaces depart before the main structures.
  // Aerodynamic roles distinguish harmless covers from functional surfaces.
  const panels = new Map([
    ['flap_port','LEFT FLAP'], ['flap_starboard','RIGHT FLAP'],
    ['gear_door_main-inner_port','LEFT GEAR DOOR'],
    ['gear_door_main-inner_starboard','RIGHT GEAR DOOR'],
    ['gear_outer_door_port','LEFT STRUT COVER'],
    ['gear_outer_door_starboard','RIGHT STRUT COVER'],
    ['radiator','COOLING PANEL'],
    ['aileron_port','LEFT AILERON'], ['aileron_starboard','RIGHT AILERON'],
    ['elevator_port','LEFT ELEVATOR'], ['elevator_starboard','RIGHT ELEVATOR'],
    ['rudder','RUDDER'],
    ['gear_door_main-trunnion_port','LEFT GEAR COVER'],
    ['gear_door_main-trunnion_starboard','RIGHT GEAR COVER'],
    ['gear_door_tail_port','LEFT TAIL DOOR'], ['gear_door_tail_starboard','RIGHT TAIL DOOR'],
  ]);
  const aeroRoles = {flap_port:'flapPort',flap_starboard:'flapStarboard',
    aileron_port:'aileronPort',aileron_starboard:'aileronStarboard',
    elevator_port:'elevatorPort',elevator_starboard:'elevatorStarboard',rudder:'rudder'};
  for (const [id,label] of panels) {
    const matches=[...new Set(plane.nodes.values())].filter(n=>n.userData.control_id===id);
    const object=matches.find(n=>n.userData.control_pivot)||matches.find(n=>n.children.length)||matches[0];
    if(object)plane.breakawayParts.push({object,label,aeroSurface:aeroRoles[id],airborne:true,strength:26,cell:3,density:8});
  }
  // After the fittings and control surfaces go, the real wing/tail sections
  // can follow. Each lost lifting/control surface also loses its aerodynamic contribution.
  for(const [id,label] of [['wingPort','LEFT WING'],['wingStarboard','RIGHT WING'],
    ['stabilizerPort','LEFT TAILPLANE'],['stabilizerStarboard','RIGHT TAILPLANE'],['fin','TAIL FIN']]){
    Object.assign(plane.breakawayParts.find(d=>d.object===semanticParts[id]),{airborne:true,airborneTier:1,label});
  }
  plane.group.updateMatrixWorld(true);
}

function installCollisionParts(plane) {
  const originals = [...new Set(plane.nodes.values())];
  const find = name => originals.find(node => sourceName(plane, node) === name);
  const monocoque = find('Airframe | continuous Mustang monocoque with sealed cockpit recess');
  const windscreen = find('Cockpit | closed armoured windscreen with quarter panes');
  const radiator = find('Cooling | closed radiator fairing and recessed dark core');
  if (!monocoque || !windscreen || !radiator) throw new Error('Mustang structural collision owners are missing.');
  // The semantic fuselage ALSO owns small fittings and open belly gear doors.
  // Their union badly inflates a full-length capsule (up to 2.5m wide), so the
  // collision hull contains ONLY the monocoque; glazing and cooler are separate
  // short boxes. Keep the host's existing name-based fuselage capsule dispatch.
  const hull = new THREE.Group();
  hull.name = 'Mustang fuselage shell';
  hull.userData.gameCollisionRole = 'fuselage';
  plane.semanticParts.fuselage.add(hull);
  hull.add(monocoque); // Both old and new parents are identity local frames.
  plane.collisionParts = [hull, plane.canopy, windscreen, radiator, plane.radiatorDoor,
    ...Object.entries(plane.semanticParts)
      .filter(([id]) => id !== 'fuselage' && ASSEMBLIES[id].collision !== false)
      .map(([, object]) => object)];
  plane.group.updateMatrixWorld(true);
}

function ancestorData(node, key) {
  for (let owner = node; owner; owner = owner.parent) {
    if (owner.userData[key] !== undefined) return owner.userData[key];
  }
}

// Measure actual neutral vertices, avoiding bounding boxes expanded by every
// possible morph target. Measurements are always in the host physics frame.
function geometryBounds(plane, objects) {
  plane.group.updateMatrixWorld(true);
  const inverse = plane.group.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3(), box = new THREE.Box3();
  for (const object of objects) object.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes.position) return;
    matrix.multiplyMatrices(inverse, node.matrixWorld);
    for (let i = 0; i < node.geometry.attributes.position.count; i++) {
      node.getVertexPosition(i, point).applyMatrix4(matrix);
      box.expandByPoint(point);
    }
  });
  if (box.isEmpty()) throw new Error('Mustang ground-contact geometry is missing.');
  return box;
}

// A tilted round tyre contacts a different point than its neutral bottom.
// Retain a small set of REAL tyre vertices which supports the attitude range
// used by ground physics; no collision mesh or hand-entered radius is needed.
// Sampling up directions every .02 radians is appreciably finer than these
// tyres' authored circumference and rounded-sidewall tessellation.
function tireSupportPoints(plane, objects) {
  const inverse = plane.group.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3(), unique = new Map();
  for (const object of objects) object.traverse(node => {
    if (!node.isMesh || !node.geometry?.attributes.position) return;
    matrix.multiplyMatrices(inverse, node.matrixWorld);
    for (let i = 0; i < node.geometry.attributes.position.count; i++) {
      node.getVertexPosition(i, point).applyMatrix4(matrix);
      const xyz = point.toArray();
      unique.set(xyz.map(value => value.toFixed(7)).join(','), xyz);
    }
  });
  const vertices = [...unique.values()], retained = new Set();
  for (let pitchIndex = 0; pitchIndex <= 35; pitchIndex++) {
    const pitch = -.20 + pitchIndex * .02;
    for (let bankIndex = 0; bankIndex <= 35; bankIndex++) {
      const bank = -.35 + bankIndex * .02;
      const x = Math.sin(bank) * Math.cos(pitch), y = Math.cos(bank) * Math.cos(pitch), z = -Math.sin(pitch);
      let lowest = Infinity, winner = 0;
      for (let i = 0; i < vertices.length; i++) {
        const vertex = vertices[i], height = vertex[0] * x + vertex[1] * y + vertex[2] * z;
        if (height < lowest) { lowest = height; winner = i; }
      }
      retained.add(winner);
    }
  }
  if (!vertices.length) throw new Error('Mustang tyre support geometry is missing.');
  return [...retained].map(index => vertices[index]);
}

function measureGroundContact(plane) {
  const tires = { port: [], starboard: [], tail: [] }, belly = [];
  plane.group.traverse(node => {
    const role = node.userData.detail_role;
    if (role === 'main-tire') tires[node.userData.assembly_side]?.push(node);
    if (role === 'tail-tire') tires.tail.push(node);
    const name = sourceName(plane, node);
    if (name === 'Airframe | continuous Mustang monocoque with sealed cockpit recess' ||
        name === 'Cooling | closed radiator fairing and recessed dark core' ||
        node.userData.control_pivot && node.userData.control_id === 'radiator') belly.push(node);
  });
  const bottom = objects => {
    const box = geometryBounds(plane, objects), center = box.getCenter(new THREE.Vector3());
    return [center.x, box.min.y, center.z];
  };
  const mainPort = bottom(tires.port), mainStarboard = bottom(tires.starboard);
  return {
    main: [...mainStarboard],
    mainHalfTrack: Math.abs(mainStarboard[0] - mainPort[0]) * 0.5,
    tail: bottom(tires.tail),
    mainPort, mainStarboard,
    bellyHeight: -geometryBounds(plane, belly).min.y,
    supportPoints: {
      mainPort: tireSupportPoints(plane, tires.port),
      mainStarboard: tireSupportPoints(plane, tires.starboard),
      tail: tireSupportPoints(plane, tires.tail),
    },
    supportPitchRange: [-.20, .50], supportBankRange: [-.35, .35],
    units: 'metres', frame: 'plane.group', pose: 'neutral gear down',
  };
}

function installTipMarker(plane, side, parent) {
  const meshes = plane.flexMeshes.filter(({ node, side: flexSide }) =>
    flexSide === side && ancestorData(node, 'wing_flex_role') === 'main wing closed shell');
  if (!meshes.length) throw new Error(`Missing ${side} wing-tip geometry.`);
  const inverse = parent.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  let extreme = -Infinity;
  for (const { node } of meshes) {
    matrix.multiplyMatrices(inverse, node.matrixWorld);
    for (let i = 0; i < node.geometry.attributes.position.count; i++) {
      node.getVertexPosition(i, point).applyMatrix4(matrix);
      extreme = Math.max(extreme, Math.abs(point.x));
    }
  }
  // Average the terminal skin ring. Store its actual vertex indices, not a
  // second approximation of the bend field, so Up/Down and asymmetric gusts
  // follow precisely the same morph interpolation as the visible wing.
  const samples = [];
  for (const { node } of meshes) {
    matrix.multiplyMatrices(inverse, node.matrixWorld);
    for (let i = 0; i < node.geometry.attributes.position.count; i++) {
      node.getVertexPosition(i, point).applyMatrix4(matrix);
      if (Math.abs(point.x) >= extreme - 0.001) samples.push({ node, index: i });
    }
  }
  const marker = new THREE.Object3D();
  marker.name = `Mustang ${side} wing-tip trail origin`;
  parent.add(marker);
  return { marker, samples, inverse, matrix, point, sum: new THREE.Vector3() };
}

function updateTips(plane) {
  for (const binding of plane.tipBindings) {
    const { marker, samples, inverse, point, sum } = binding;
    if(marker.crashBody)continue; // A detached wingtip belongs to its debris body.
    inverse.copy(marker.parent.matrixWorld).invert();
    sum.set(0, 0, 0);
    for (const { node, index } of samples) {
      node.getVertexPosition(index, point).applyMatrix4(node.matrixWorld).applyMatrix4(inverse);
      sum.add(point);
    }
    marker.position.copy(sum).divideScalar(samples.length);
    marker.updateMatrixWorld(true);
  }
}

// Keep detail fixed to the rest mesh as the wings flex. Torn fragments have
// their own local coordinate system and keep just the original baked maps.
function dressSkin(m,load) {
  const body=m.name.includes('Fuselage'), wing=m.name.includes('Wing');
  const fin=m.name.includes('Fin'), stabilizer=m.name.includes('Stabilizer');
  const compile=m.onBeforeCompile;
  m.defaultAttributeValues={skinPoint:[0,0,0]};
  m.customProgramCacheKey=()=> 'skin-3-'+m.name;
  m.onBeforeCompile=(shader,renderer)=>{
    compile.call(m,shader,renderer);
    // The global cloud-shadow patch already supplies weather map and projection.
    shader.uniforms.uForestMirror=woodlandUniform;
    shader.uniforms.uSkyMetal={value:SKY.zenith};
    shader.uniforms.uSheetLoad={value:load};
    shader.vertexShader='attribute vec3 skinPoint; varying vec3 vSkin;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvSkin=skinPoint;');
    shader.fragmentShader=`
      varying vec3 vSkin;
      uniform vec3 uAtmSunDir,uSkyMetal;
      uniform vec4 uSheetLoad;
      uniform sampler2D uForestMirror;
      float sheetHash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float sheetNoise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(sheetHash(i),sheetHash(i+vec2(1,0)),f.x),
                   mix(sheetHash(i+vec2(0,1)),sheetHash(i+1.),f.x),f.y);
      }
    `+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        float wear=0.,trimPaint=0.,change=0.,scuff=0.,grain=0.,silver=0.;
        vec2 sheetSlope=vec2(0.);
        vec3 s=vSkin;
        float x=abs(s.x),y=s.y,z=s.z;
        float px=max(.0004,length(fwidth(s))*.56);
        float detail=1.-smoothstep(.032,.13,px);
        if(dot(s,s)>.001){
          vec2 uv=${body?'vec2(y,z+.04*y)':fin?'vec2(y,z)':stabilizer?'vec2(x,y-.22*x)':'vec2(x,y-.061*x)'};
          vec2 panel=uv/vec2(${body?'.59,.46':fin?'.42,.39':stabilizer?'.46,.44':'.67,.68'});
          vec2 id=floor(panel);
          vec2 d=abs(fract(panel+.5)-.5);
          float seam=min(d.x,d.y)*.55;
          float joint=1.-smoothstep(.001,.0035+px,seam);
          vec2 pitch=abs(fract(uv/.063+.5)-.5)*.063;
          float rivet=length(vec2(abs(seam-.016),d.x<d.y?pitch.y:pitch.x));
          float pin=(1.-smoothstep(.002,.006+px*.4,rivet))*(1.-smoothstep(.007,.023,px));
          float alloy=fract(sin(dot(id,vec2(23.17,67.31)))*4723.97)-.5;
          silver=smoothstep(.15,.44,diffuseColor.g);
          // Rolled sheets dish slightly between fasteners. The highlights
          // travel over the metal as the attitude and wing flex change.
          float stress=${wing?'.019*uSheetLoad.x+.011*uSheetLoad.y':body?'.005*uSheetLoad.z+.004*uSheetLoad.y':'.008*uSheetLoad.y'};
          vec2 ripple=sin(panel*6.28318)*(.013+.012*alloy+stress);
          vec2 softEdge=smoothstep(vec2(0.),vec2(.16),d);
          sheetSlope=ripple*softEdge.yx+vec2(sheetHash(id)-.5,sheetHash(id+32.)-.5)*.013*softEdge.x*softEdge.y;
          float cut=joint*min(.30,.0032/px)+pin*.37;
          vec2 brush=${body?'uv':'uv.yx'};
          grain=(sheetNoise(brush*vec2(7.,155.))-.5)*(1.-smoothstep(.002,.012,px));
          scuff=(sheetNoise(uv*8.)-.5)*.67+(sheetNoise(brush*vec2(3.,43.))-.5)*detail;
          change=(alloy*.108+scuff*.084+grain*.12)*silver;
          diffuseColor.rgb*=1.+change-detail*cut*(.45+.55*silver);
          ${body?`
          // A tapered exhaust stain downstream of the six outlets.
          float run=max(y+3.46,0.);
          float streak=(z+.218-.041*run)/(.075+.071*run);
          wear=exp(-streak*streak)*smoothstep(-3.48,-2.62,y)*(1.-smoothstep(-2.2,-.25,y))*smoothstep(.27,.44,x);
          diffuseColor.rgb*=1.-wear*vec3(.53,.58,.64);
          float band=abs(y-3.05);
          trimPaint=1.-smoothstep(.108,.11+px,band);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.014,.032,.077),trimPaint);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.94,.51,.035),trimPaint*smoothstep(.063,.075+px,band));
          `:wing?`
          wear=(1.-smoothstep(.86,1.52,x))*smoothstep(-1.75,-1.,y);
          diffuseColor.rgb*=1.-.24*wear;
          // Wing walk and worn metal border follow the deforming wing.
          float walk=abs(x-.862);
          float pad=(1.-smoothstep(.137,.147+px,walk))*smoothstep(-1.14,-1.05,y)*(1.-smoothstep(.27,.34,y));
          vec3 tread=mix(vec3(.037,.043,.049),vec3(.16,.159,.133),smoothstep(.098,.144,walk)+scuff*.2);
          diffuseColor.rgb=mix(diffuseColor.rgb,tread,.87*pad*silver*(1.-smoothstep(.0,.11,z)));
          // Flush inspection covers and yellow identification tips.
          float port=length(vec2(x-1.48,y+1.52));
          float rim=1.-smoothstep(.003,.01+px,abs(port-.095));
          diffuseColor.rgb*=1.-detail*(rim*.52+.16*(1.-smoothstep(.08,.095,port)));
          trimPaint=smoothstep(5.33,5.34+px,x);
          diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.012,.029,.064),vec3(.97,.53,.041),smoothstep(5.395,5.4+px,x)),trimPaint);
          `:fin?`
          trimPaint=1.-smoothstep(-1.85,-1.835+px,z);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.92,.49,.032),trimPaint);
          `:''}
        }`)
      .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
        float bare=silver*smoothstep(.09,.45,metalnessFactor)*(1.-trimPaint);
        roughnessFactor=mix(roughnessFactor,${body?'.103':'.138'}+roughnessFactor*.25-change*.65,bare);
        roughnessFactor=clamp(roughnessFactor+.21*wear+.10*trimPaint,.118,1.);
        metalnessFactor=mix(metalnessFactor,.961,bare)*(1.-.76*trimPaint-.26*wear);`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        vec2 offset=(sheetSlope+vec2(scuff*.021,grain*.026+change*.09))*bare;
        vec2 localUV=${body?'vec2(s.y,s.z+.04*s.y)':fin?'s.yz':'s.xy'};
        vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
        vec2 a=dFdx(localUV),b=dFdy(localUV);
        vec3 skinU=dx*b.y-dy*a.y,skinV=dy*a.x-dx*b.x;
        float orient=sign(a.x*b.y-a.y*b.x);
        vec3 bend=skinU*(offset.x/max(length(skinU),1e-10))+skinV*(offset.y/max(length(skinV),1e-10));
        normal=normalize(normal+orient*bend*detail);`)
      .replace('#include <lights_fragment_maps>',`#include <lights_fragment_maps>
        #if defined(USE_ENVMAP) && defined(USE_FOG)
          // The environment bake is an empty sky dome. Give the metal a
          // ground hemisphere, soft cloud reflections and a live solar halo
          // without rendering another camera or adding a second sun disc.
          vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
          float facing=max(0.,dot(ray,uAtmSunDir));
          float blur=material.roughness;
          float sky=smoothstep(-.12-blur*.31,.07+blur*.25,ray.y);
          vec3 point=cameraPosition-mat3(transpose(viewMatrix))*vViewPosition;
          vec2 hit=point.xz+ray.xz*max(30.,uCsBase-point.y)/max(.15,ray.y);
          vec2 uv=uCsOrigin+hit*vec2(1.,-1.)/uCsTileM;
          float cloud=texture2D(uCsMap,uv).r;
          float billow=smoothstep(.22,.85,cloud)*smoothstep(.0,.16,uCsStrength);
          vec3 light=mix(uAtmHazeAway,uAtmHazeToward,facing*facing);
          vec3 dome=mix(light,uSkyMetal,smoothstep(.0,.96,ray.y)*.71);
          vec3 horizon=dome*(.67+1.32*billow+1.23*exp(-abs(ray.y)*8.));
          vec2 terrain=point.xz+ray.xz*max(point.y,24.)/max(.18,-ray.y);
          float trees=texture2D(uForestMirror,terrain/16384.+.5).r;
          float glade=sheetNoise(terrain*.006);
          vec3 earth=light*mix(vec3(.245,.264,.217),vec3(.078,.132,.102),trees)*(.66+.55*glade);
          vec3 reflected=mix(earth,horizon,sky);
          reflected+=uAtmGlow*(pow(facing,42.)*1.58+pow(facing,240.)*2.35)*uAtmSunPower;
          radiance=mix(radiance,reflected,bare*(.93-.42*wear));
        #endif`);
  };
}

export async function loadPlane(
  url = new URL('../assets/mustang/P51D_Mustang.glb', import.meta.url), onProgress,
) {
  const plane = await loadAsset(url, onProgress);
  fitRootFairings(plane);
  // Keep the baked panel maps readable at the grazing angle of the chase view.
  const skins = new Set();
  plane.sheetLoad=new THREE.Vector4(0,0,0,0);
  plane.group.traverse(node => {
    const m=node.material;
    // Keep the pilot visible without a second full-scene transmission pass.
    if(m?.name.startsWith('Glass')){
      m.transmission=0;m.transparent=true;m.opacity=.26;m.side=THREE.FrontSide;
      m.depthWrite=false;
      m.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
          float edge=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
          diffuseColor.a+=.53*edge;
          outgoingLight+=vec3(.08,.14,.21)*edge;
          #include <opaque_fragment>`);
      };
      m.color.setHex(0x30485e);m.metalness=.54;m.roughness=.12;
    }
    if (!node.isMesh || !m || !/^P51D_0[12346]_/.test(m.name)) return;
    node.geometry.setAttribute('skinPoint',node.geometry.attributes.position);
    if(skins.has(m))return;
    skins.add(m);
    dressSkin(m,plane.sheetLoad);
    if(m.normalMap)m.normalScale.multiplyScalar(1.38);
    if (m.map) m.map.anisotropy=8;
    if (m.normalMap) m.normalMap.anisotropy=4;
    if (m.roughnessMap) m.roughness*=.88;
    if (m.metalnessMap) m.metalness*=.91;
  });
  normalizeTailwheelRollingGeometry(plane);
  installAssemblies(plane);
  installCollisionParts(plane);
  // Capture contact geometry before the game-specific visual-life defaults
  // are enabled; stance must never depend on vibration phase or wing gusts.
  plane.groundContact = measureGroundContact(plane);
  // The GLB records each stack lip and axis in flight coordinates (metres).
  plane.exhaustPorts=[];
  plane.group.traverse(node=>{
    const raw=node.userData.exhaust_datums;
    if(!raw)return;
    const {lip_center,outlet_axis,stack_index,side}=typeof raw==='string'?JSON.parse(raw):raw;
    plane.exhaustPorts.push({lip:new THREE.Vector3().fromArray(lip_center),
      axis:new THREE.Vector3().fromArray(outlet_axis),index:stack_index*2+side*.5});
  });
  plane.exhaustPorts.sort((a,b)=>a.index-b.index);
  plane.tipBindings = [
    installTipMarker(plane, 'port', plane.semanticParts.wingPort),
    installTipMarker(plane, 'starboard', plane.semanticParts.wingStarboard),
  ];
  [plane.tipL, plane.tipR] = plane.tipBindings.map(binding => binding.marker);
  Object.assign(plane.state, { flightMotion: 1, engineVibration: 0.55, turbulence: 0.25, controlVibration: 0.4 });
  plane.integrationVersion = 'mustang-host-game/1';
  updatePlaneVisual(plane, {}, {}, 0);
  return plane;
}

export function updatePlaneVisual(plane, input = {}, physics = {}, dt = 0) {
  // Crash debris reparents these semantic groups into independent rigid
  // bodies. Freeze the complete authored pose: mixer, morphs, steering rods,
  // propeller and shake must not rewrite any detached part's local transform.
  // Once wreckage.restore() reattaches them, an uncrashed update resumes the
  // normal rig and restores its visualRoot from the canonical rest transform.
  updateSkin(plane.sheetLoad,input,physics,dt);
  if (physics.crashed) return plane;
  updateAssetVisual(plane, input, physics, dt);
  updateTips(plane);
  return plane;
}
