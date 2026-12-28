// Run with Node 22.15+ using the game's own copy of Three.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import * as THREE from '../assets/three-r164/build/three.module.min.js';

registerHooks({resolve(id,ctx,next){
  if(id==='three')return next(new URL('../assets/three-r164/build/three.module.min.js',import.meta.url).href,ctx);
  if(id.startsWith('three/addons/'))return next(new URL('../assets/three-r164/examples/jsm/'+id.slice(13),import.meta.url).href,ctx);
  return next(id,ctx);
}});

const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}})},{
  get:(target,k)=>target[k]??(()=>{})
});
globalThis.document={createElement:()=>({getContext:()=>ctx})};
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const {makeJumper}=await import('../src/jumper.js');
const {makeCanopy}=await import('../src/canopy.js');
const {Glide}=await import('../src/glide.js');
const rig=new THREE.Group(),jumper=makeJumper(rig),wing=makeCanopy(rig),g=new Glide();
const lines=rig.getObjectByName('Suspension lines'),slider=rig.getObjectByName('Slider');
const geometry=lines.geometry,vertex=new THREE.Vector3(),mat=new THREE.Matrix4();
const ends=geometry.attributes.position;
const canopy=rig.getObjectByName('Ram air canopy');
const {position:cloth,panel}=canopy.children.find(o=>o.material.bumpMap).geometry.attributes;
const half=cloth.count/2;
function brakeLoad(side){
  let total=0;
  for(let i=0;i<5;i++)total+=panel.getY((side*5+i)*12*21+20);
  return total/5;
}
const tabs=canopy.getObjectByName('Rib attachments');
const links=slider.children.find(o=>o.isInstancedMesh);
assert.equal(links.count,4);
function attached(v){
  for(let i=0;i<geometry.drawRange.count*2/3;i+=2)
    if(vertex.fromBufferAttribute(ends,i).distanceToSquared(v)<1e-10)return true;
  return false;
}
const flat=()=>0;
function draw(settle=0,impact,ground=flat){
  jumper.update(g,settle,settle>0,settle?0:600,null);
  wing.update(g,jumper,settle,ground,settle>0,1,1,impact);
  if(canopy.visible){
    assert.ok(cloth.array.every(Number.isFinite));
    for(let i=20;i<half;i+=21)for(let j=0;j<3;j++)
      assert.equal(cloth.array[i*3+j],cloth.array[(i+half)*3+j],'split trailing seam');
  }
  if(!lines.visible)return;
  const n=geometry.drawRange.count;
  assert.ok(n>0&&n<=geometry.index.count&&n%6===0);
  for(const a of Object.values(geometry.attributes))
    assert.ok(a.array.subarray(0,n*2/3*a.itemSize).every(Number.isFinite));
  if(slider.visible){
    for(let i=0;i<4;i++){
      links.getMatrixAt(i,mat);
      assert.ok(attached(new THREE.Vector3().setFromMatrixPosition(mat)),'slider guide separated');
    }
    // Each sewn tab straddles its attachment at the end of a branch.
    assert.equal(tabs.count,30);
    for(let i=0;i<tabs.count;i++){
      tabs.getMatrixAt(i,mat);
      const rib=Math.floor(i/3)*12,station=[5,11,20][i%3];
      const anchor=new THREE.Vector3().fromBufferAttribute(cloth,rib*21+station);
      assert.ok(attached(anchor),'upper line detached from canopy');
      assert.ok(vertex.setFromMatrixPosition(mat).distanceTo(anchor)<.025,'tab detached');
    }
    for(const side of jumper.sides){
      for(const end of side.ends)assert.ok(attached(end),'riser link separated');
      assert.ok(attached(side.brakeGuide),'brake guide separated');
      assert.ok(side.brakeGuide.distanceTo(side.ends[1])>.05,'brake guide collapsed onto link');
      if(side.toggle.visible){
        assert.ok(attached(side.brakeEye),'toggle separated');
        assert.ok(side.handle.position.distanceTo(side.grip)<1e-6,'grip separated');
        const bar=new THREE.Vector3(1,0,0).applyQuaternion(side.handle.quaternion);
        const knuckles=new THREE.Vector3().setFromMatrixColumn(side.hand.matrixWorld,0).normalize();
        assert.ok(bar.dot(knuckles)>.999,'toggle rotated through glove');
      }
    }
  }
}
draw();assert.ok(!lines.visible);
g.open();
for(let i=0;i<780;i++){
  const rel=i<138?{x:0,y:-48,z:-34}:{x:1,y:-5,z:-14};
  g.step(1/60,rel,i<230?0:i<340?1:i<445?-1:0,i<445?0:i<600?-1:i<710?1:0);
  if(i%6===0)draw();
  if(i===96)assert.ok(panel.getY(48*21+5)>.3,'missing line stretch load during opening');
  if(i===306)assert.ok(brakeLoad(1)>brakeLoad(0)+.15,'right brake did not load');
  if(i===378)assert.ok(brakeLoad(0)>brakeLoad(1)+.15,'brake load did not reverse');
  if(i>170)assert.ok(lines.visible&&slider.visible);
}
rig.position.y=1;
function landing(wind,ground=flat,wet=false,hz=60){
  draw();
  const impact={velocity:new THREE.Vector3(0,-4,-10),wind:new THREE.Vector3(wind,0,0),wet};
  const stats=[];
  for(let i=1;i<=5*hz;i++){
    const t=i/hz;
    draw(t,impact,ground);
    assert.ok(lines.visible&&slider.visible);
    if(i%(hz/2)!==0)continue;
    let x=0,y=0,z=0,low=100,high=-100,spread=0;
    for(let k=0;k<cloth.count;k++){
      vertex.fromBufferAttribute(cloth,k);
      const h=vertex.y+rig.position.y-ground(vertex.x,vertex.z);
      low=Math.min(low,h);high=Math.max(high,h);
      x+=vertex.x;y+=h;z+=vertex.z;spread=Math.max(spread,vertex.length());
    }
    const n=cloth.count;
    let flatRuns=0;
    for(let j=0;j<geometry.drawRange.count*2/3;j+=2){
      vertex.fromBufferAttribute(ends,j);
      if(vertex.y+rig.position.y-ground(vertex.x,vertex.z)<.06)flatRuns++;
    }
    stats.push({t,x:x/n,y:y/n,z:z/n,low,high,spread,flatRuns});
  }
  assert.ok(wing.touched,'ground contact missing');
  assert.ok(stats[0].y>2&&stats[3].y<.6,'canopy must fall progressively');
  assert.ok(stats.every(s=>s.low>.01&&s.spread<7.5),'cloth penetrated terrain or escaped its tethers');
  assert.ok(stats[4].flatRuns>30,'no loose runs resting on ground');
  assert.ok(panel.getX(54*21+10)<.04,'trapped air after collapse');
  return stats;
}
const east=landing(2.4),west=landing(-2.4),still=landing(0);
landing(3,(x,z)=>.16*x+.1*z);
const wet=landing(2.4,flat,true),lowFPS=landing(2.4,flat,false,30);
assert.ok(east[9].x-east[3].x>.45&&west[9].x-west[3].x<-.45,'wind must drag the collapsed cloth');
assert.ok(Math.abs(still[9].x-still[3].x)<.25,'unforced drift');
assert.ok(wet[9].x<east[9].x*.5,'splashdown must damp wind drag');
assert.ok(Math.abs(lowFPS[9].x-east[9].x)<.4,'drag varies with frame rate');

function deployment(speed,hz){
  g.reset();draw();g.open();
  const v={x:0,y:-speed,z:-6};
  let stretch=0,bloom=0,partial=false;
  for(let i=1;i<=4*hz;i++){
    const prev=g.fill;
    g.step(1/hz,v,0,0);
    assert.ok(g.fill>=prev&&g.fill<=1);
    if(g.stretch>.5)stretch=Math.max(stretch,g.shock);
    if(g.bloom>.5)bloom=Math.max(bloom,g.shock);
    if(g.fill>.08&&g.slider===0)partial=true;
    if(g.fill===1){
      assert.ok(stretch>0&&bloom>stretch&&partial,'missing staged opening');
      assert.equal(g.slider,1);
      return i/hz;
    }
  }
  assert.fail('slider stalled');
}
const fastTime=deployment(54,60);
assert.ok(deployment(16,60)>fastTime+.1);
assert.ok(Math.abs(deployment(54,120)-fastTime)<.04);

// Simulate the handoff to an independently moving ragdoll at low altitude.
g.reset();draw();g.open();
const fall={x:0,y:-46,z:-12};
for(let i=0;i<78;i++){g.step(1/60,fall,0,0);draw();}
assert.ok(g.fill>0&&g.fill<.5);
for(const s of jumper.sides)s.tape.visible=s.toggle.visible=false;
for(let i=0;i<100;i++){
  jumper.harness.position.x=.6*i/100;
  jumper.followShoulders();
  wing.update(g,jumper,i/60,flat,true,1,1);
  assert.ok(lines.visible&&cloth.array.every(Number.isFinite));
  for(const s of jumper.sides)assert.ok(attached(s.riser),'loose harness disconnected');
}

// Fast skid, including repeated changes of the local floor cache origin.
const scene=new THREE.Scene();
scene.add(rig);
scene.attach(jumper.harness);
for(let i=0;i<160;i++){
  jumper.harness.position.x+=.6*Math.max(0,1-i/130);
  if(jumper.harness.position.x-rig.position.x>1)rig.position.x=jumper.harness.position.x;
  jumper.followShoulders();
  wing.update(g,jumper,(100+i)/60,flat,true,1,2+Math.floor(rig.position.x));
  for(const s of jumper.sides)assert.ok(attached(s.riser),'sliding harness disconnected');
  for(let k=0;k<cloth.count;k+=9)assert.ok(vertex.fromBufferAttribute(cloth,k).length()<10);
}
rig.attach(jumper.harness);
rig.position.x=0;jumper.harness.position.x=0;
wing.reset();g.reset();draw();assert.ok(!lines.visible&&!wing.touched);
for(const duration of [0,.16,.51]){
  wing.reset();g.reset();
  if(duration)g.open();
  for(let t=0;t<duration;t+=1/60)g.step(1/60,{x:0,y:-52,z:-15},0,0);
  draw();
  wing.update(g,jumper,0,flat,true,1,1);
  assert.ok(!canopy.visible&&!slider.visible&&!lines.visible,'ghost rig on packed impact');
}
wing.reset();
function inflatedCell(airspeed){
  g.reset();draw();
  Object.assign(g,{fill:1,inflation:1,unfurl:1,lines:1,slider:1,opening:4,deployTime:3.4,load:1,extraction:1,airspeed});
  for(let i=0;i<=36;i++){g.clock=i/30;draw();}
  const k=54*21+10;
  const thickness=vertex.fromBufferAttribute(cloth,k).distanceTo(new THREE.Vector3().fromBufferAttribute(cloth,k+half));
  return {pressure:panel.getX(k),thickness};
}
const slow=inflatedCell(5),fast=inflatedCell(27);
assert.ok(fast.pressure>slow.pressure+.05&&fast.thickness>slow.thickness+.06,'airflow did not inflate the cell');
assert.deepEqual(inflatedCell(5),slow,'stale fabric after reset');
wing.release(scene,jumper,new THREE.Vector3(0,-4,12));
const loose=scene.getObjectByName('Released main');
assert.ok(loose&&!canopy.visible&&!lines.visible);
rig.position.x=30;
for(let i=0;i<180;i++)wing.driftAway(1/60,new THREE.Vector3(2,0,0),()=>0,rig.position);
assert.ok(loose.position.x>0&&loose.position.x<8&&loose.position.y>=0);
assert.ok(loose.geometry.attributes.position.array.every(Number.isFinite));
assert.ok(loose.children[0].geometry.attributes.position.array.every(Number.isFinite));
wing.reset();assert.equal(loose.parent,null);
console.log('Fabric pressure, seam continuity, line loads, deployment, steering, dive, braking, slider and riser attachment, wind drag, terrain, splashdown, low exit and reset passed');
