import * as T from 'three';
import {makeCanopy} from './canopy.js';
import {makeJumper,HIP_HEIGHT} from './jumper.js';
import {Glide} from './glide.js';
import {SUN_DIR} from './atmosphere.js';
import {strikeWater} from './water-disturbance.js';
const {clamp,smoothstep,damp}=T.MathUtils;
const UP=new T.Vector3(0,1,0);

export function createBailout(scene,camera,plane,phys,input,sound,surfaceAt,obstacles,fx){
  const pos=new T.Vector3(),vel=new T.Vector3(),rel=new T.Vector3(),fwd=new T.Vector3(),wind=new T.Vector3();
  const eye=new T.Vector3(),aim=new T.Vector3(),initial=new T.Vector3(),from=new T.Quaternion();
  const previous=new T.Vector3(),foot=new T.Vector3();
  // The scene shadow bias is scaled for a whole aircraft. Add the much
  // smaller contact shadow under the boots only when resting on a slope.
  const shadowGeo=new T.CircleGeometry(.52,20);
  const shade=[0,0,0,.62];
  for(let i=1;i<shadowGeo.attributes.position.count;i++)shade.push(0,0,0,0);
  shadowGeo.setAttribute('color',new T.Float32BufferAttribute(shade,4));
  const contact=new T.Mesh(shadowGeo,new T.MeshBasicMaterial({
    vertexColors:true,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1
  }));
  const normal=new T.Vector3(0,0,1);
  contact.visible=false;scene.add(contact);
  let onSoil=false,groundCheck=0;
  // Keep the few rendered triangles underneath the resting canopy. The
  // continuous height field can differ by half a metre on a steep bank.
  const patch=[],tri=new T.Triangle(),weights=new T.Vector3();
  let version=0,stamp='';
  function clothFloor(x,z,bootNormal){
    if(!onSoil)return Math.max(0,surfaceAt(x,z).h);
    foot.set(x,0,z);
    for(const face of patch){
      tri.set(face.a,face.b,face.c);
      tri.getBarycoord(foot,weights);
      if(Math.min(weights.x,weights.y,weights.z)>=-1e-5){
        if(bootNormal){
          const h=face.heights;
          tri.a.y=h.x;tri.b.y=h.y;tri.c.y=h.z;
          tri.getNormal(bootNormal);
        }
        return Math.max(0,weights.dot(face.heights));
      }
    }
    return Math.max(0,surfaceAt(x,z).h);
  }
  function collectGround(){
    let key='';
    const tiles=[];
    for(const tile of scene.children){
      if(!tile.visible||!tile.name.startsWith('terrain leaf '))continue;
      const {boundingBox:box,index,attributes}=tile.geometry;
      if(box.max.x<pos.x-8||box.min.x>pos.x+8||box.max.z<pos.z-8||box.min.z>pos.z+8)continue;
      key+=tile.id+':'+attributes.position.version+':'+index.version+';';
      tiles.push(tile);
    }
    if(stamp===key)return;
    stamp=key;patch.length=0;
    for(const tile of tiles){
      const {index,attributes}=tile.geometry;
      const p=attributes.position.array,ix=index.array;
      for(let i=0;i<index.count;i+=3){
        const a=3*ix[i],b=3*ix[i+1],c=3*ix[i+2];
        if(Math.min(p[a],p[b],p[c])>pos.x+8||Math.max(p[a],p[b],p[c])<pos.x-8||
          Math.min(p[a+2],p[b+2],p[c+2])>pos.z+8||Math.max(p[a+2],p[b+2],p[c+2])<pos.z-8)continue;
        patch.push({a:new T.Vector3(p[a],0,p[a+2]),b:new T.Vector3(p[b],0,p[b+2]),
          c:new T.Vector3(p[c],0,p[c+2]),heights:new T.Vector3(p[a+1],p[b+1],p[c+1])});
      }
    }
    version++;
  }
  // The rendered triangle can differ slightly from the continuous heightfield
  // while a nearer tile streams in. Seat the boots on the visible surface.
  const bootNormal=new T.Vector3(),slope=new T.Vector3();
  function groundBoots(){
    collectGround();
    const y=clothFloor(pos.x,pos.z,bootNormal.copy(UP));
    if(bootNormal.y<0)bootNormal.negate();
    slope.copy(bootNormal).applyAxisAngle(UP,-g.heading).multiplyScalar(-1/Math.max(.5,bootNormal.y));
    rig.position.y=y+HIP_HEIGHT;
    contact.position.set(pos.x,y+.016,pos.z);
    contact.quaternion.setFromUnitVectors(normal,bootNormal);
    contact.visible=true;
  }
  const rig=new T.Group(),pilot=makeJumper(rig),wing=makeCanopy(rig),g=new Glide();
  rig.name='Skydiver';
  rig.visible=false;scene.add(rig);
  const bar=document.createElement('div');bar.id='jump-strip';bar.hidden=true;
  document.body.append(bar);
  const entry=document.documentElement.dataset.plane;
  const leftTip=new T.Vector3(),rightTip=new T.Vector3();
  const swingOffset=new T.Vector3(),lastOffset=new T.Vector3();
  let span=0;
  let exitTime=0,state='',end='',settle=0,height=0,display='';
  let azimuth=0,elevation=0,zoomLog=0,yaw=0,tilt=0,range=0,follow=0,blendTime=0;
  let landingSpeed=0,manualOrbit=false,offsetYaw=0,offsetPitch=0,framing=1;
  const centre=new T.Vector3(),offset=new T.Vector3();
  function orbit(dx,dy){
    if(!manualOrbit){
      // Hand over the exact current framing without a yaw or pitch jump.
      yaw+=offsetYaw;azimuth+=offsetYaw;tilt+=offsetPitch;elevation+=offsetPitch;
      manualOrbit=true;
    }
    azimuth-=dx*.006;
    elevation=clamp(elevation-dy*.005,-1.47,1.05);
  }
  function zoom(pixels){zoomLog=clamp(zoomLog+.00142*pixels,-2.36,1.34);}
  function recenter(){
    if(manualOrbit)framing=0;
    manualOrbit=false;
    azimuth=0;elevation=zoomLog=0;
    yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw));
  }
  const floor=()=>Math.max(0,surfaceAt(pos.x,pos.z).h);
  function reset(){
    contact.visible=rig.visible=false;bar.hidden=true;state=end=display='';input.jumping=false;
    document.getElementById('ui').classList.remove('jumping');
    if(plane.pilot)plane.pilot.visible=true;
    sound.jumpSpeed=null;
  }
  function exit(){
    if(state||phys.grounded||phys.crashed)return;
    // All four aircraft use metres. Keep the jumper at the same scale,
    // even during the handoff from the much larger aircraft camera.
    span=plane.tipL.getWorldPosition(leftTip).distanceTo(plane.tipR.getWorldPosition(rightTip));
    span=clamp(span,10,32);
    const door=entry==='flyer'?[-.94,-.35,-1.62]:entry==='b17'?[-1.53,.1,5.6]:
      entry==='a10'?[0,1.98,-4.89]:[-.66,1.33,-.16];
    pos.set(...door).applyQuaternion(phys.quat).add(phys.pos);
    vel.set(entry==='a10'?0:-5,entry==='a10'?13:entry==='flyer'?-1.5:4,entry==='flyer'?-1:0)
      .applyQuaternion(phys.quat).add(phys.vel);
    lastOffset.set(0,0,0);stamp='';patch.length=0;version++;
    fwd.set(0,0,-1).applyQuaternion(phys.quat);
    g.reset(Math.atan2(-fwd.x,-fwd.z));
    azimuth=elevation=zoomLog=yaw=tilt=range=blendTime=landingSpeed=0;
    manualOrbit=false;offsetYaw=offsetPitch=0;framing=1;
    follow=g.heading;
    initial.copy(camera.position).sub(pos);from.copy(camera.quaternion);
    exitTime=phys.time;onSoil=false;groundCheck=0;
    settle=0;height=pos.y-floor();state='FREEFALL';
    rig.visible=true;bar.hidden=false;input.jumping=true;
    if(plane.pilot)plane.pilot.visible=false;
    document.getElementById('ui').classList.add('jumping');
    sound.pulseTone(false);sound.cue('exit');
    input.resetFlight(0);
  }
  function deploy(){
    if(!state||g.opening>=0||end)return;
    g.open();state='OPENING';
  }
  function advance(h){
    if(end){settle+=h;return;}
    height=pos.y-floor();
    if(g.opening<0&&height<65+Math.max(0,-vel.y)*2.7)deploy();
    phys.sampleWind(height,wind,exitTime+g.clock);
    rel.copy(vel).sub(wind);
    const taut=g.lines===1;
    g.step(h,rel,input.rollSm,input.pitchSm,wind.x*Math.cos(g.heading)-wind.z*Math.sin(g.heading));
    if(!taut&&g.lines===1)sound.cue('silk');
    const fill=g.fill;
    if(fill===1)state='UNDER CANOPY';
    previous.copy(pos);
    vel.copy(rel).add(wind);pos.addScaledVector(vel,h);
    // Resolve the displaced harness before sweeping the body. Apply only
    // the change in suspension offset, never add it to the air velocity.
    const reach=3.45*fill*smoothstep(height,1.2,6);
    swingOffset.set(-Math.sin(g.swing)*Math.cos(g.pitch),1-Math.cos(g.swing)*Math.cos(g.pitch),
      -Math.sin(g.pitch)).multiplyScalar(reach).applyAxisAngle(UP,g.heading);
    pos.add(swingOffset).sub(lastOffset);lastOffset.copy(swingOffset);
    // Sweep the harness and feet through the same scenery as the aircraft.
    const nearby=obstacles.near(previous,pos,1.3);
    if(nearby.length){
      const offset=.68*fill;
      previous.y-=offset;foot.copy(pos);foot.y-=offset;
      let hit=obstacles.sweep(previous,foot,.29,nearby);
      if(!hit&&offset>0){
        previous.y+=offset;
        hit=obstacles.sweep(previous,pos,.27,nearby);
      }else if(hit)hit.point.y+=offset;
      if(hit){
        pos.copy(hit.point).addScaledVector(hit.normal,.04);
        end=hit.label.startsWith('tree')?'CAUGHT IN TREE':hit.normal.y>.65&&fill>.9&&vel.y> -8?'LANDED':'HARD LANDING';
        landingSpeed=-vel.y;
        height=0;vel.set(0,0,0);sound.cue('land');return;
      }
    }
    const ground=surfaceAt(pos.x,pos.z),y=Math.max(0,ground.h);
    height=pos.y-y-HIP_HEIGHT;
    if(height<=0){
      landingSpeed=-vel.y;
      end=ground.type==='water'?'SPLASHDOWN':fill<.9||landingSpeed>7||Math.abs(g.bank)>.55?'HARD LANDING':'LANDED';
      height=0;pos.y=y+(ground.type==='water' ? .23:HIP_HEIGHT);
      if(ground.type==='water')strikeWater(pos,vel,.18);
      onSoil=ground.type==='grass';
      foot.copy(pos);foot.y=y;
      fx.touchdown(foot,ground.type,-vel.y,.33,true,true);
      vel.set(0,0,0);
      sound.cue(ground.type==='water'?'splash':'land');
    }
  }
  function update(dt){
    if(!state)return;
    for(let left=Math.min(dt,.1);left>0;){
      const h=Math.min(left,1/120);advance(h);left-=h;
    }

    if(!onSoil)rig.position.copy(pos);
    else if(settle>=groundCheck){
      rig.position.copy(pos);groundBoots();groundCheck=settle+(settle<3 ? .33 : 1.5);
    }
    rig.rotation.y=g.heading;
    pilot.update(g,settle,!!end,height,onSoil?slope:null);
    wing.update(g,pilot,settle,clothFloor,!!end,smoothstep(SUN_DIR.y,-.12,.34),version);
    frame(dt);
    sound.jumpSpeed=end?0:vel.distanceTo(wind);
    const text=end ? end+'   ·   R  RESTART    N  HANGAR'
      : state+'   ·   '+Math.round(Math.max(0,height))+' M AGL   ·   '+Math.abs(vel.y).toFixed(1)+' M/S '+(vel.y>0?'↑':'↓')+'   ·   '+
        (g.opening<0?'SPACE  OPEN':Math.round(g.speed*3.6)+' KM/H   ·   A/D TURN    W DIVE    S BRAKE');
    if(text!==display){bar.textContent=text;display=text;}
  }
  function frame(dt){
    blendTime+=dt;
    const blend=smoothstep(blendTime,0,1.42);
    // Frame the deploying fabric as the lines extend, before it inflates.
    const hanging=(.72*smoothstep(g.opening,.09,.96)+.28*g.fill)*(1-smoothstep(settle,.1,2.4));
    const stretch=smoothstep(g.opening,.12,.87)*(1-smoothstep(g.opening,1.16,2.91));
    yaw=damp(yaw,azimuth,17,dt);tilt=damp(tilt,elevation,17,dt);range=damp(range,zoomLog,10,dt);
    follow+=Math.atan2(Math.sin(g.heading-follow),Math.cos(g.heading-follow))*(1-Math.exp(-4.2*dt));
    // Stay centred on the pilot at close range. At normal zoom compose
    // around the whole system, including the offset of a banking wing.
    const wide=smoothstep(range,-1.09,-.04),fit=Math.max(1,1.17/camera.aspect);
    const roll=g.swing;
    const lineAngle=g.pitch+g.sweep;
    centre.set(3.35*Math.sin(roll)*Math.cos(lineAngle),2.63*Math.cos(roll)*Math.cos(lineAngle),3.35*Math.sin(lineAngle));
    centre.multiplyScalar(wide*(hanging+.58*stretch)).applyQuaternion(rig.quaternion);
    centre.y+=.16;
    aim.copy(rig.position).add(centre);
    // See the deployment from the quarter instead of staring straight
    // down the bridle. Give the orbit back to the player when dragging.
    const quarter=(.42+.69*smoothstep(g.opening,0,.81))*(1-smoothstep(g.opening,1.45,3.8));
    framing=damp(framing,1,13,dt);
    offsetYaw=manualOrbit?0:quarter*wide*framing;
    offsetPitch=manualOrbit?0:.32*framing*(1-smoothstep(g.opening,0,.86))*(1-smoothstep(settle,0,1));
    const angle=follow+yaw+offsetYaw;
    const fallDistance=3.75+span*.14*(1-smoothstep(blendTime,.62,2.85));
    const dist=clamp((fallDistance+(11.4-fallDistance)*hanging+3.46*stretch+1.32*Math.abs(roll)*hanging)*Math.exp(range)*fit,1.28,48);
    // Ease around the trailing edge when zooming down from overhead.
    // A hard change in orbit radius here would pop through the canopy.
    const avoid=hanging*smoothstep(dist,2.9,5.4)*(1-smoothstep(dist,7.2,10.6));
    const pitch=clamp(.39-.17*hanging+tilt+offsetPitch,-1.35,1.48-1.23*avoid);
    offset.set(Math.sin(angle)*Math.cos(pitch),Math.sin(pitch),Math.cos(angle)*Math.cos(pitch)).multiplyScalar(dist);
    eye.copy(offset).add(centre).lerp(initial,1-blend);
    if(eye.lengthSq()<1.4)eye.y=Math.sqrt(1.4-eye.x*eye.x-eye.z*eye.z);
    eye.add(rig.position);
    eye.y=Math.max(eye.y,Math.max(0,surfaceAt(eye.x,eye.z).h)+.42);
    camera.position.copy(eye);camera.up.copy(UP);camera.lookAt(aim);
    camera.quaternion.slerp(from,1-smoothstep(blendTime,0,.53));
    const fov=damp(camera.fov,53+4*(1-hanging),5,dt);
    if(Math.abs(fov-camera.fov)>.0001){camera.fov=fov;camera.updateProjectionMatrix();}
  }
  return {exit,deploy,reset,update,pos,vel,orbit,zoom,recenter,frame,get active(){return !!state;},
    stats:()=>({state,end,height,span,fill:g.fill,turn:g.turn,bank:g.bank,speed:g.speed,swing:g.swing,torso:g.torso,pitch:g.pitch,
      front:g.front,foilPitch:g.foilPitch,sink:g.sink,heading:g.heading,landingSpeed,range,yaw,tilt,
      left:g.left,right:g.right,slider:g.slider,lines:g.lines,flare:g.flare})};
}
