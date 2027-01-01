import * as T from 'three';
import {makeCanopy} from './canopy.js';
import {makeJumper,HIP_HEIGHT} from './jumper.js';
import {createOccupant} from './occupant.js';
import {createCockpit} from './cockpit.js';
import {makeExit} from './exit.js';
import {densityRatio} from './physics.js';
import {Glide,CANOPY_LIMIT_PA} from './glide.js';
import {CameraMotion,clearSight,lens} from './flight-camera.js';
import {SUN_DIR} from './atmosphere.js';
import {strikeWater} from './water-disturbance.js';
const {clamp,smoothstep,damp}=T.MathUtils;
const UP=new T.Vector3(0,1,0);

export function createBailout(scene,camera,plane,phys,input,sound,surfaceAt,obstacles,fx,chase,onExit){
  const pos=new T.Vector3(),vel=new T.Vector3(),rel=new T.Vector3(),fwd=new T.Vector3(),wind=new T.Vector3();
  const eye=new T.Vector3(),aim=new T.Vector3(),initial=new T.Vector3(),from=new T.Quaternion();
  const previous=new T.Vector3(),foot=new T.Vector3(),limb=new T.Vector3(),firstContact=new T.Vector3();
  const jumpCandidates=[];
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
  const readout=document.createElement('span');
  bar.append(readout);
  document.body.append(bar);
  let lastCue='';
  function cue(key,label){
    if(lastCue===key+label)return;
    lastCue=key+label;
    clearTimeout(cue.timer);
    bar.replaceChildren(readout);
    if(!key)return;
    const hint=document.createElement('span'),cap=document.createElement('kbd');
    cap.textContent=key;
    hint.append(cap,label);
    bar.append(hint);
    cue.timer=setTimeout(()=>hint.remove(),4500);
  }
  const entry=document.documentElement.dataset.plane;
  const escape=makeExit(scene,plane,phys,entry,sound,fx,surfaceAt);
  // Retain the wing's momentum even once the boots have stopped.
  const touchdown={velocity:new T.Vector3(),wind:new T.Vector3(),wet:false};
  const upright=new T.Quaternion();
  const carrier=new T.Vector3(),swingVelocity=new T.Vector3();
  const spin=new T.Vector3(),strike=new T.Vector3(),surfaceNormal=new T.Vector3();
  let queued=false,spent=false;
  let cutAt=-1,cutPitch=0,cutRoll=0;
  const releasePose={};
  function poseState(){
    if(cutAt<0||g.clock-cutAt>=.52)return g;
    const k=1-smoothstep(g.clock-cutAt,0,.52);
    Object.assign(releasePose,g);
    releasePose.fill=Math.max(g.fill,k);
    releasePose.deployTime=Math.max(g.deployTime,1.72*k);
    releasePose.lean+=cutPitch*k;
    releasePose.torso+=cutRoll*k;
    return releasePose;
  }
  const leftTip=new T.Vector3(),rightTip=new T.Vector3();
  const swingOffset=new T.Vector3(),lastOffset=new T.Vector3();
  let span=0;
  let exitTime=0,state='',end='',settle=0,height=0,display='';
  let azimuth=0,elevation=0,zoomLog=0,yaw=0,tilt=0,range=0,follow=0,blendTime=0;
  let landingView=0,arcView=0,landingSpeed=0,manualOrbit=false,offsetYaw=0,offsetPitch=0,framing=1;
  const centre=new T.Vector3(),offset=new T.Vector3(),groundFocus=new T.Vector3();
  const motion=new CameraMotion(),tripod=new T.Vector3();
  const helmet=pilot.head;
  plane.cabin=createCockpit(plane,phys);
  const occupant=createOccupant(scene,plane,pilot,phys,input,surfaceAt,obstacles);
  // During extraction, leg position changes much faster than cell pressure.
  // Match the collision spheres that will take over from this exact pose.
  const probes=[[pilot.body,.166],[pilot.body,.19,.37],[pilot.head,.163,.04,-.024]];
  for(const s of pilot.sides)probes.push([s.arm,.096],[s.fore,.077],[s.hand,.062],
    [s.thigh,.11],[s.shin,.095],[s.shoe,.118]);
  function bodyGap(){
    rig.position.copy(pos);
    escape.pose(rig,g,false);
    pilot.update(poseState(),0,false,Math.max(0,height),null);
    let min=Infinity;
    for(const [joint,radius,yOffset=0,zOffset=0] of probes){
      limb.set(0,yOffset,zOffset).applyMatrix4(joint.matrixWorld);
      const y=terrain(limb.x,limb.z),gap=limb.y-radius-y;
      if(gap<min){min=gap;firstContact.copy(limb);firstContact.y=y;}
    }
    return min;
  }
  const terrain=(x,z)=>Math.max(0,surfaceAt(x,z).h);
  let view=0,shot=-1,filmTime=0;
  function setView(next){
    view=next;shot=-1;filmTime=0;
    recenter();yaw=tilt=range=0;
    offsetYaw=offsetPitch=0;
    motion.reset();
  }
  function orbit(dx,dy){
    if(!manualOrbit&&view===0&&chase.director==='off'){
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
    escape.reset();spent=queued=false;cutAt=-1;wing.reset();g.reset();
    contact.visible=rig.visible=false;bar.hidden=true;state=end=display='';input.jumping=false;
    document.getElementById('ui').classList.remove('jumping');
    occupant.reset();
    sound.jumpSpeed=null;
  }
  function exit(){
    if(state||phys.grounded||phys.crashed)return;
    onExit?.();
    // All aircraft use metres. Keep the jumper at the same scale,
    // even during the handoff from the much larger aircraft camera.
    span=plane.tipL.getWorldPosition(leftTip).distanceTo(plane.tipR.getWorldPosition(rightTip));
    span=clamp(span,10,32);
    lastOffset.set(0,0,0);stamp='';patch.length=0;version++;
    fwd.set(0,0,-1).applyQuaternion(phys.quat);
    g.reset(Math.atan2(-fwd.x,-fwd.z));
    escape.begin(pos,vel,g);carrier.copy(vel);swingVelocity.set(0,0,0);
    azimuth=elevation=zoomLog=yaw=tilt=range=blendTime=landingSpeed=0;
    manualOrbit=false;landingView=arcView=offsetYaw=offsetPitch=0;framing=1;
    follow=g.heading;
    setView(chase.view);
    initial.copy(camera.position).sub(pos);from.copy(camera.quaternion);
    exitTime=phys.time;onSoil=false;groundCheck=0;
    settle=0;height=pos.y-floor();state=escape.label;
    rig.visible=true;bar.hidden=false;input.jumping=true;
    occupant.depart(rig);
    rig.position.copy(pos);
    escape.pose(rig,g,false);
    const ui=document.getElementById('ui');
    cue('','');
    ui.classList.add('jumping');
    sound.pulseTone(false);
    input.resetFlight(0);
  }
  function deploy(){
    if(!state||spent||g.opening>=0||end)return;
    if(!escape.clear){queued=true;return;}
    queued=false;
    g.open();state=cutAt<0?'OPENING':'OPENING RESERVE';
  }
  function cutaway(){
    if(!state||end||cutAt>=0||g.fill<.9)return;
    detach(false);
  }
  function detach(torn){
    wing.release(scene,pilot,carrier,torn);
    spent=cutAt>=0;
    cutAt=g.clock;cutPitch=g.lean;cutRoll=g.torso;
    const spin=g.turn,bank=g.bank;
    // The jumper keeps the full velocity at release, including pendulum
    // motion. There is no longer a suspension offset to differentiate.
    carrier.copy(vel);lastOffset.setScalar(0);swingVelocity.setScalar(0);
    g.reset(g.heading);g.clock=cutAt;g.spin=spin;g.fallBank=bank*.65;
    state=torn?(spent?'RESERVE TORN':'MAIN TORN'):'FREEFALL';queued=false;
    sound.cue(torn?'rip':'release');
  }
  function tumble(point,n){
    // Capture the last flying pose before any landing animation or velocity reset.
    rig.position.copy(pos);
    escape.pose(rig,g,false);
    pilot.update(poseState(),0,false,Math.max(0,height),null);
    spin.set(g.leanRate,g.spin+g.turn,-g.fallRoll-g.torsoRate);
    occupant.land(rig,{point,normal:n,normalSpeed:Math.max(0,-vel.dot(n))},vel,spin);
    escape.dropSeat(vel);
    for(const side of pilot.sides)side.tape.visible=side.toggle.visible=false;
    // Keep the yaw frame for the cloth solver even while the body rolls.
    rig.quaternion.setFromAxisAngle(UP,g.heading);
    if(view===3)setView(0);
    // A very low exit can hit before the aircraft-to-jumper camera blend finishes.
    blendTime=Math.max(blendTime,1.08);
    pos.copy(pilot.harness.position);
    onSoil=false;queued=false;
  }
  function advance(h,remaining){
    if(end){
      escape.advance(h,g,pos,carrier,wind,true,remaining);
      settle+=h;
      return;
    }
    phys.sampleWind(height,wind,exitTime+g.clock);
    escape.advance(h,g,pos,carrier,wind,false,remaining);
    height=pos.y-floor();
    if(escape.attached){vel.copy(carrier);g.clock+=h;return;}
    if(escape.clear&&state===escape.label)state='FREEFALL';
    if(cutAt<0&&g.opening<0&&(queued||height<65+Math.max(0,-carrier.y)*2.7))deploy();
    rel.copy(carrier).sub(wind);
    const before=g.deployTime,priorSlider=g.slider;
    g.step(h,rel,input.rollSm,input.pitchSm,wind.x*Math.cos(g.heading)-wind.z*Math.sin(g.heading),densityRatio(pos.y));
    // Trigger once per threshold, even if a frame spans several substeps.
    if(before<.19&&g.deployTime>=.19)sound.cue('pilotChute');
    if(before<.65&&g.deployTime>=.65)sound.cue('silk',0,.45+.5*g.ram);
    if(priorSlider<.3&&g.slider>=.3)sound.cue('canopy',0,.42+.54*g.ram);
    if(g.torn){
      // Capture the streaming cloth before clearing the harness. Preserve
      // the jumper's momentum, including any pre-existing swing.
      rig.position.copy(pos);
      escape.pose(rig,g,false);
      wing.update(g,pilot,0,clothFloor,false,1,version,touchdown,wind);
      carrier.copy(rel).add(wind);
      vel.copy(carrier).add(swingVelocity);
      detach(true);
      rel.copy(carrier).sub(wind);
    }
    const fill=g.fill;
    if(fill===1)state=cutAt<0?'UNDER CANOPY':'UNDER RESERVE';
    previous.copy(pos);
    // Integrate flight and pendulum separately. The harness velocity
    // includes the rotating suspension; don't feed it into drag a second time.
    carrier.copy(rel).add(wind);
    const reach=5.74*(.33*g.lines+.67*fill);
    swingOffset.set(-Math.sin(g.swing)*Math.cos(g.pitch),1-Math.cos(g.swing)*Math.cos(g.pitch),
      -Math.sin(g.pitch)).multiplyScalar(reach).applyAxisAngle(UP,g.heading);
    swingVelocity.subVectors(swingOffset,lastOffset).divideScalar(h);
    lastOffset.copy(swingOffset);
    vel.copy(carrier).add(swingVelocity);
    pos.addScaledVector(vel,h);
    // Sweep the harness and feet through the same scenery as the aircraft.
    const nearby=obstacles.near(previous,pos,1.3,jumpCandidates);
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
        touchdown.velocity.copy(carrier);touchdown.wet=false;
        landingSpeed=-vel.y;
        if(end==='HARD LANDING')tumble(hit.point,hit.normal);
        height=0;vel.set(0,0,0);sound.cue('land');return;
      }
    }
    const ground=surfaceAt(pos.x,pos.z),y=Math.max(0,ground.h),type=ground.type;
    // A prone jumper meets the ground chest first, well below standing hip height.
    const hard=fill<.9||-vel.y>7||Math.abs(g.bank)>.55;
    const checkBody=hard&&pos.y-y<1.6;
    height=checkBody?bodyGap():pos.y-y-(hard?.26:HIP_HEIGHT);
    if(height<=0){
      // Resolve penetration as a pose correction. Feeding it into the
      // first Verlet step would launch limbs out of the ground.
      pos.y-=height;
      touchdown.velocity.copy(carrier);touchdown.wet=type==='water';
      landingSpeed=-vel.y;
      end=type==='water'?'SPLASHDOWN':hard?'HARD LANDING':'LANDED';
      height=0;if(!hard&&type==='water')pos.y=y+.23;
      if(type==='water')strikeWater(pos,vel,.18);
      onSoil=type==='grass';
      if(checkBody)strike.copy(firstContact);
      else {strike.copy(pos);strike.y=y;}
      fx.touchdown(strike,type,-vel.y,.33,true,true);
      if(hard){
        surfaceNormal.copy(UP);
        if(type!=='water')surfaceNormal.set(
          terrain(pos.x-.5,pos.z)-terrain(pos.x+.5,pos.z),1,
          terrain(pos.x,pos.z-.5)-terrain(pos.x,pos.z+.5)).normalize();
        tumble(strike,surfaceNormal);
      }
      vel.set(0,0,0);
      sound.cue(type==='water'?'splash':'land');
    }
  }
  function update(dt){
    if(!state)return;
    const duration=Math.min(dt,.1),steps=Math.ceil(duration*120);
    let looseTime=0;
    for(let i=0;i<steps;i++){
      const h=duration/steps;
      if(occupant.loose)looseTime+=h;
      advance(h,(steps-i)*h);
    }
    if(end)queued=false;
    if(occupant.loose){
      if(looseTime>0)occupant.update(looseTime,wind);
      pos.copy(pilot.harness.position);
    }else{
      if(!onSoil)rig.position.copy(pos);
      else if(settle>=groundCheck){
        rig.position.copy(pos);groundBoots();groundCheck=settle+(settle<3 ? .33 : 1.5);
      }
      escape.pose(rig,g,!!end);
      pilot.update(poseState(),settle,!!end,height,onSoil?slope:null);
    }
    if(end&&g.lines>0){
      phys.sampleWind(2,touchdown.wind,exitTime+g.clock+settle);
      upright.copy(rig.quaternion).invert();
      touchdown.wind.applyQuaternion(upright);
      if(occupant.loose){
        // Rebase in short increments to keep the terrain cache local.
        if(rig.position.distanceToSquared(pos)>1){rig.position.copy(pos);version++;}
        pilot.followShoulders();
      }
    }
    const wasDown=wing.touched;
    wing.update(g,pilot,settle,clothFloor,!!end,smoothstep(SUN_DIR.y,-.12,.34),version,touchdown,wind);
    if(cutAt>=0)wing.driftAway(dt,wind,terrain,pos);
    if(!wasDown&&wing.touched&&!touchdown.wet)sound.cue('silk',0,.23+.17*g.fill);
    frame(dt);
    sound.jumpSpeed=end?0:vel.distanceTo(wind);
    const waiting=g.opening<0&&!spent;
    const warning=spent?' · NO CANOPY':queued?' · OPEN QUEUED':
      waiting&&g.pressure>CANOPY_LIMIT_PA?' · HIGH LOAD':'';
    const text=end||state+' · '+Math.round(Math.max(0,height))+' M AGL · '+
      Math.abs(vel.y).toFixed(1)+' M/S '+(vel.y>0?'↑':'↓')+' · '+Math.round(g.airspeed*3.6)+' KM/H'+warning;
    if(text!==display){readout.textContent=text;display=text;}
    if(end)cue('R','Restart');
    else if(waiting&&!queued)cue('Space',cutAt<0?'Open parachute':'Open reserve');
    else if(g.fill>=.9)cue('Shift','Hold to flare');
    else cue('','');
  }
  function frame(dt){
    blendTime+=dt;
    const kick=!end&&!input.reduceMotion&&input.flightMotion?escape.shock:0;
    const director=chase.director;
    bar.hidden=director!=='off'||chase.hideJump;
    motion.track(input.paused?0:dt,vel,vel.length(),g.gust+g.shock*2,
      !end&&input.flightMotion!==0&&!input.reduceMotion,.85+.15*chase.mode);
    const flyer=entry==='flyer',belly=entry==='b17';
    const sideExit=entry==='xe285';
    const blend=smoothstep(blendTime,0,belly?.57:flyer?.48:sideExit?.34:.46);
    // Frame the deploying fabric as the lines extend, before it inflates.
    const a=g.deployTime;
    const impulse=g.shock*(1-smoothstep(settle,0,.4));
    const focusBody=occupant.loose?smoothstep(settle,0,.42):0;
    const departing=cutAt<0?0:1-smoothstep(g.clock-cutAt,0,.78);
    const hanging=Math.max(departing,.72*smoothstep(a,.09,.89)+.28*g.fill)*(1-smoothstep(settle,.1,2.4))*(1-focusBody);
    const stretch=smoothstep(a,.12,.77)*(1-smoothstep(a,1.04,2.71))*(1-focusBody);
    yaw=damp(yaw,azimuth,17,dt);tilt=damp(tilt,elevation,17,dt);range=damp(range,zoomLog,10,dt);
    const mode=chase.mode;
    follow+=Math.atan2(Math.sin(g.heading-follow),Math.cos(g.heading-follow))*(1-Math.exp(-(6-mode*1.35)*dt));
    // Stay centred on the pilot at close range. At normal zoom compose
    // around the whole system, including the offset of a banking wing.
    const wide=view===1&&director==='off'?0:view===5||director!=='off'?1:smoothstep(range,-1.09,-.04),fit=Math.max(1,1.17/camera.aspect);
    const roll=g.swing;
    const lineAngle=g.pitch+g.sweep;
    centre.set(3.35*Math.sin(roll)*Math.cos(lineAngle),2.63*Math.cos(roll)*Math.cos(lineAngle),3.35*Math.sin(lineAngle));
    centre.multiplyScalar(wide*(hanging+.58*stretch)).applyQuaternion(rig.quaternion);
    // Hold a little space around the landed jumper so wind-dragged
    // fabric stays in the chase shot. Manual orbit retains full control.
    const landingTarget=end&&!occupant.loose&&!manualOrbit&&view===0&&director==='off'
      ?wide*g.unfurl*smoothstep(settle,.2,1.8):0;
    landingView=damp(landingView,landingTarget,8,dt);
    const watch=landingView>.001?landingView:0;
    if(watch){
      groundFocus.copy(wing.centre);groundFocus.y=0;
      centre.addScaledVector(groundFocus.applyQuaternion(rig.quaternion),.34*watch);
    }
    centre.y+=.16;
    const subject=occupant.loose?pos:rig.position;
    aim.copy(subject).add(centre);
    if(view===3&&director==='off'){
      helmet.getWorldPosition(camera.position);
      camera.quaternion.setFromAxisAngle(UP,g.heading+yaw);
      camera.rotateX(clamp(-.16+tilt+.45*g.pitch-.18*(1-g.fill)*(end?0:1),-1.42,1.36));
      camera.rotateZ(-.35*g.swing-.12*g.bank);
      camera.position.y+=.07;
      camera.translateZ(-.19);
      camera.position.y=Math.max(camera.position.y,terrain(camera.position.x,camera.position.z)+.4);
      motion.air(camera,1.25);
      camera.rotateX(-.028*kick);
      lens(camera,clamp(77+range*24,34,98));
      return;
    }
    if(director!=='off'){
      if(shot<0||shot===4)filmTime=0;
      if(!input.paused&&!end)filmTime+=dt;
      const current=director==='ground'?4:Math.floor(filmTime/6)%3;
      if(current!==shot){
        shot=current;
        tripod.set(shot===4?clamp(height*1.35,18,1400):13,0,-28).applyAxisAngle(UP,follow).add(pos);
        const base=terrain(tripod.x,tripod.z);
        tripod.y=shot===4?base+1.85:Math.max(base+2,pos.y-6);
      }
      const age=filmTime%6;
      if(shot===4||shot===1){
        eye.copy(tripod);
      }else{
        const side=shot===0?1:-1;
        const bearing=follow+side*(.56+.156*age);
        eye.set(Math.sin(bearing),shot===0?.34:-.16,Math.cos(bearing))
          .multiplyScalar((7+10*hanging+4*stretch)*fit).add(aim);
      }
      clearSight(eye,aim,terrain);
      camera.position.copy(eye);camera.up.copy(UP);camera.lookAt(aim);
      const extent=(2.1+4*hanging+2.7*stretch)*fit;
      lens(camera,clamp(114.59*Math.atan2(extent,eye.distanceTo(aim)),.08,80));
      return;
    }
    shot=-1;
    // See the deployment from the quarter instead of staring straight
    // down the bridle. Give the orbit back to the player when dragging.
    const quarter=(.42+.63*smoothstep(a,0,.81))*(1-smoothstep(g.opening,1.45,3.8));
    framing=damp(framing,1,13,dt);
    offsetYaw=manualOrbit?0:quarter*wide*framing;
    offsetPitch=manualOrbit?0:.32*framing*(1-smoothstep(g.opening,0,.86))*(1-smoothstep(settle,0,1));
    if(occupant.loose){
      offsetPitch=0;
      offsetYaw=manualOrbit?0:.78;
    }else if(!manualOrbit&&flyer){
      // Stay outside the port wing and below the lower fabric as he rolls off.
      const clear=(1-smoothstep(blendTime,1.08,2.1))*framing;
      offsetPitch-=1.03*clear;offsetYaw-=1.94*clear;
    }else if(!manualOrbit&&sideExit){
      // Move around the open side, clear of the rotor and the tail boom.
      const side=(1-smoothstep(blendTime,.62,1.63))*framing;
      offsetYaw-=2.04*side;offsetPitch-=.64*side;
    }else if(!manualOrbit&&belly){
      const under=(1-smoothstep(blendTime,.62,1.82))*framing;
      offsetPitch-=1.12*under;offsetYaw+=.69*under;
    }else if(!manualOrbit){
      const side=(1-smoothstep(blendTime,.62,1.53))*framing;
      // Keep the lens on the opposite side to the departing canopy.
      offsetYaw+=(1.38*escape.cameraSide-.42)*side;offsetPitch-=.23*side;
    }
    // Reveal the fore/aft separation at steep pitch without moving the
    // player's manual orbit. Ease the chase view towards a rear quarter.
    const arc=occupant.loose?0:smoothstep(Math.abs(lineAngle),.13,1.14)*wide*g.fill*(1-smoothstep(settle,0,1));
    arcView=damp(arcView,arc,arc>arcView?3.7:1.55,dt);
    if(!manualOrbit){
      offsetYaw+=.77*arcView*framing;
      offsetPitch+=clamp(-lineAngle*.55,-.48,.16)*arcView*framing;
    }
    const preset=view===1?.92:view===2?1.54:view===4?-1.07:view===5?1.18:offsetYaw;
    const angle=follow+yaw+preset;
    const fallDistance=3.75+span*.14*(1-smoothstep(blendTime,.62,2.85));
    const base=fallDistance+2.55*watch+(11.4-fallDistance)*hanging+3.46*stretch+1.32*Math.abs(roll)*hanging;
    const dist=view===5?base*3*fit:clamp((view===1?2.85:base*(view===4?1.25:1))*Math.exp(range)*fit,1.28,48);
    // Ease around the trailing edge when zooming down from overhead.
    // A hard change in orbit radius here would pop through the canopy.
    const avoid=hanging*smoothstep(dist,2.9,5.4)*(1-smoothstep(dist,7.2,10.6));
    const pitch=clamp((view===0?.39-.17*hanging+.13*watch+offsetPitch:view===4?.31:.075)+tilt-.044*impulse*wide,-1.35,1.48-1.23*avoid);
    offset.set(Math.sin(angle)*Math.cos(pitch),Math.sin(pitch),Math.cos(angle)*Math.cos(pitch)).multiplyScalar(dist);
    eye.copy(offset).add(centre).lerp(initial,1-blend);
    // Dip under the tail on the way from chase view to the open doors.
    if(!occupant.loose&&(belly||flyer))eye.y-=(belly?6:3.3)*4*blend*(1-blend);
    if(eye.lengthSq()<1.4)eye.y=Math.sqrt(1.4-eye.x*eye.x-eye.z*eye.z);
    eye.add(subject);
    motion.compose(eye,aim,Math.min(.52,dist*.037),manualOrbit?.24:blend,.05);
    clearSight(eye,aim,terrain,.42);
    camera.position.copy(eye);camera.up.copy(UP);camera.lookAt(aim);
    camera.quaternion.slerp(from,1-smoothstep(blendTime,0,.32));
    motion.air(camera,view===5?.18:1);
    if(kick){
      camera.rotateX(-.023*kick);
      camera.rotateZ(.012*kick);
    }
    const target=view===5?clamp(19+range*10,8,36):53+4*(1-hanging)+2.4*impulse*wide;
    lens(camera,view===5||camera.fov<38?target:damp(camera.fov,target,5,dt));
  }
  // Exercise the real render passes during loading, including the lines
  // composited after clouds. Keep the pilot in the cockpit throughout.
  const preflight=[];
  function prime(frame){
    rig.traverse(o=>{
      if(!o.isMesh)return;
      preflight.push([o,o.frustumCulled]);
      o.frustumCulled=false;
    });
    const full=frame>0;
    rig.visible=true;
    rig.position.set(0,-2,-11).applyQuaternion(camera.quaternion).add(camera.position);
    Object.assign(g,{clock:full?3+frame/24:1,lines:1,extraction:1,unfurl:full?1:.7,
      slider:full?1:.1,fill:full?1:.12,bank:.6,airspeed:22});
    wing.update(g,pilot,0,clothFloor,false,1,version,touchdown,wind);
  }
  function endPrime(){
    for(const [mesh,cull] of preflight)mesh.frustumCulled=cull;
    preflight.length=0;
    rig.visible=false;wing.reset();g.reset();
  }
  return {prime,endPrime,exit,deploy,cutaway,reset,update,occupant,pos,vel,orbit,zoom,recenter,frame,get active(){return !!state;},
    setView,get view(){return view;},get focus(){return aim;},
    get radius(){return 1.4+5.4*Math.max(g.lines,g.fill);},
    stats:()=>({state,end,opening:g.opening,height,spent,pressure:g.pressure,span,queued,cut:cutAt>=0,seat:escape.seatAttached,exitPhase:state?escape.phase:'',fallBank:g.fallBank,spin:g.spin,
      swingRate:g.swingRate,sideG:g.sideG,swingSpeed:swingVelocity.length(),fill:g.fill,turn:g.turn,bank:g.bank,speed:g.speed,swing:g.swing,torso:g.torso,pitch:g.pitch,
      pitchRate:g.pitchRate,stroke:g.stroke,airspeed:g.airspeed,front:g.front,foilPitch:g.foilPitch,sink:g.sink,heading:g.heading,landingSpeed,range,yaw,tilt,
      left:g.left,right:g.right,slider:g.slider,lines:g.lines,flare:g.flare})};
}
