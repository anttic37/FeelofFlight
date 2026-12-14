import * as T from 'three';
import {assembly,paint,rings} from './aircraft-art.js';
const {smoothstep,clamp}=T.MathUtils;
const down=new T.Vector3(0,-1,0);
// Standing pose is 1.723 m from boot to helmet in model space.
const suitScale=1.80/1.723, hipToSole=.962;
export const HIP_HEIGHT=hipToSole*suitScale;

export function makeJumper(rig){
  const {part,mesh,box,sphere,rod,finish}=assembly({group:rig});
  const harness=part(rig,'Pilot'),body=part(harness,'Flight suit'),head=part(body,'Helmet',0,.57,-.036);
  const gold=paint(0xf87a23,.03,.73),ink=paint(0x304058,.02,.78),slate=paint(0x536378,.06,.74);
  const web=paint(0x13181e,.04,.69),trim=paint(0xf5ebd3,.1,.56),steel=paint(0x888e91,.82,.22);
  const visor=paint(0x39657c,.71,.084),shell=paint(0xf9edcf,.29,.25),sole=paint(0x141619,.01,.9);
  // A shared textile swatch keeps the jumpsuit matte at a distance.
  const swatch=document.createElement('canvas');swatch.width=swatch.height=128;
  const ctx=swatch.getContext('2d'),image=ctx.createImageData(128,128);
  for(let i=0;i<128*128;i++){
    const x=i%128,y=i>>7;
    const v=235+9*Math.sin((x+y)*Math.PI/2)+6*Math.cos((y-x)*Math.PI/4)+5*Math.sin(i*53);
    image.data.set([v,v,v,255],i*4);
  }
  ctx.putImageData(image,0,0);
  const weave=new T.CanvasTexture(swatch);
  weave.wrapS=weave.wrapT=T.RepeatWrapping;weave.repeat.set(3,2);
  for(const mat of [ink,gold,slate]){mat.map=mat.bumpMap=weave;mat.bumpScale=.0008;}
  // Cross sections follow the shoulders, tapered waist, seat and fabric cuffs.
  function suit(node,m,rows,wrinkles=0){
    // Sample extra sections only around soft panels. Diagonal creases
    // fade into the seam at each end, so the cuffs stay closed.
    const profile=[];
    for(let i=1;i<rows.length;i++){
      const lo=rows[i-1],hi=rows[i];
      const steps=wrinkles ? Math.ceil((hi[0]-lo[0])/.013) : 1;
      for(let j=0;j<steps;j++)profile.push([0,1,2,3].map(k=>T.MathUtils.lerp(lo[k]||0,hi[k]||0,j/steps)));
    }
    profile.push(rows[rows.length-1]);
    return mesh(node,rings(profile,28,([y,w,d,z=0],a)=>{
      const phase=117*y+2.8*Math.sin(a+.7)+Math.cos(a*3+9*y)+node.position.x*24;
      const soft=wrinkles*Math.sin(Math.PI*(y-rows[0][0])/(profile[profile.length-1][0]-rows[0][0]));
      const fold=1+.016*Math.cos(8*a+y*34)+.009*Math.sin(13*a-y*52)
        +soft*(.041*Math.sin(phase)+.022*Math.cos(1.7*phase+3*a)+.025*Math.cos(5*a+11*y));
      return [fold*w*Math.cos(a),y,z+fold*d*Math.sin(a)];
    },true),m);
  }
  // Flat woven strips with a small thickness, batched into the parent.
  function ribbon(node,m,start,end,width,depth=.006){
    const p=new T.Vector3(...start),q=new T.Vector3(...end),delta=q.clone().sub(p);
    const band=box(node,m,0,0,0,width,delta.length(),depth);
    band.position.lerpVectors(p,q,.5);
    band.rotation.set(Math.atan2(delta.z,Math.hypot(delta.x,delta.y)),0,Math.atan2(-delta.x,delta.y),'ZXY');
  }
  suit(body,ink,[[-.158,.02,.02],[-.125,.152,.094],[-.053,.188,.132],[.05,.159,.124],
    [.109,.166,.115],[.15,.158,.121],[.243,.183,.129],[.347,.21,.139,-.016],
    [.398,.207,.122,-.012],[.438,.166,.094],[.467,.08,.082],[.47,.012,.014]],.65);
  suit(body,web,[[.419,.106,.106],[.493,.09,.092],[.575,.076,.078]]);
  suit(body,gold,[[.406,.137,.107],[.449,.145,.116],[.474,.096,.088]]);
  // Low-cut rear rim, moulded shell and inset vent surround.
  sphere(head,web,0,.033,0,.133,.146,.143);
  suit(head,shell,[[-.033,.115,.118,.008],[-.008,.134,.139,.009],[.055,.141,.15,.008],
    [.104,.135,.14,.006],[.15,.117,.124],[.188,.081,.09],[.206,.045,.054],[.213,.004,.004]]);
  suit(head,ink,[[-.048,.107,.112,.009],[-.036,.12,.124,.009],[-.023,.124,.128,.01]]);
  for(const s of [-1,1]){
    const line=[[.011,.149],[.056,.16],[.104,.149],[.15,.127],[.188,.091],[.207,.052],[.214,0],[.206,-.055],[.188,-.092],[.149,-.126]];
    for(let i=1;i<line.length;i++)ribbon(head,s<0?gold:ink,[s*.011,...line[i-1]],[s*.011,...line[i]],.018);
    for(let i=0;i<3;i++)box(head,web,s*(.033+.013*i),.016,.148-i*.005,.008,.022,.005).rotation.y=s*.34;
  }
  box(head,ink,0,.055,.16,.086,.035,.005);
  box(head,trim,0,.055,.164,.065,.009,.003);
  sphere(head,web,0,.032,-.062,.147,.112,.14);
  sphere(head,visor,0,.035,-.069,.145,.099,.141);
  visor.roughness=.12;visor.metalness=.8;
  sphere(head,ink,0,-.049,-.08,.12,.064,.109);
  for(let i=-1;i<=1;i++)box(head,web,i*.018,-.047,-.189,.012,.032,.006);
  for(const s of [-1,1]){
    rod(head,ink,[s*.125,.089,-.091],[s*.14,.048,-.037],.009);
    rod(head,gold,[s*.126,.084,.067],[s*.083,.051,.132],.006);
    rod(head,slate,[s*.058,.186,-.014],[s*.064,.171,.083],.009);
    sphere(head,slate,s*.135,.031,-.018,.017,.041,.045);
    sphere(head,steel,s*.15,.031,-.021,.008,.023,.022);
    rod(head,web,[s*.116,.089,-.094],[s*.105,-.039,-.118],.011);
  }
  // Two contoured pack flaps, webbing, routing loops and hardware.
  const pack=part(body,'Container',0,.224,.117);
  suit(pack,web,[[-.215,.107,.04],[-.182,.159,.082],[.174,.161,.079],[.222,.12,.041]]);
  for(const s of [-1,1]){
    sphere(pack,slate,s*.079,.005,.056,.091,.203,.07);
    ribbon(pack,ink,[s*.144,.174,.091],[s*.063,.038,.132],.056,.016);
    ribbon(pack,gold,[s*.144,.174,.102],[s*.063,.038,.143],.021);
    ribbon(pack,web,[s*.064,.04,.135],[s*.119,-.164,.109],.048,.018);
    ribbon(pack,gold,[s*.065,.04,.147],[s*.12,-.164,.121],.013);
    for(let i=0;i<3;i++){
      const y=.004-i*.045;
      box(pack,web,s*.128,y,.112,.073,.024,.016);
      box(pack,slate,s*.132,y,.122,.03,.015,.008);
    }
    box(pack,steel,s*.097,-.082,.141,.048,.045,.009).rotation.z=s*.28;
    box(pack,web,s*.097,-.082,.147,.036,.023,.006).rotation.z=s*.28;
    rod(pack,web,[s*.15,-.161,.076],[s*.155,.164,.073],.013);
    for(const z of [-1,1]){
      rod(body,web,[s*.143,.427,z*.082],[s*.103,.157,z*.115],.026);
      rod(body,web,[s*.103,.157,z*.115],[s*.161,.007,z*.091],.025);
    }
    rod(body,web,[s*.143,.427,.094],[s*.143,.427,-.094],.036);
    box(body,steel,s*.118,.221,-.141,.053,.063,.015);
    box(body,web,s*.118,.221,-.15,.039,.037,.008);
  }
  suit(pack,ink,[[-.128,.01,.013,.124],[-.082,.054,.028,.115],[.039,.077,.034,.119],
    [.092,.096,.027,.111],[.13,.061,.021,.106],[.138,.009,.008,.098]]);
  box(pack,web,0,.035,.151,.085,.051,.008);
  box(pack,trim,0,.039,.157,.062,.007,.004);
  box(pack,gold,0,.026,.157,.038,.006,.004);
  for(let i=0;i<3;i++)box(pack,slate,0,-.013-i*.026,.147,.062-i*.009,.013,.009);
  suit(pack,ink,[[-.209,.067,.036,.065],[-.191,.125,.043,.082],[-.151,.13,.057,.086],[-.13,.098,.033,.075]]);
  rod(pack,gold,[.117,-.158,.106],[.179,-.158,.109],.023);
  for(const s of [-1,1]){
    rod(pack,web,[0,.134,.137],[s*.128,.178,.094],.013);
    rod(pack,trim,[0,-.076,.134],[s*.128,-.129,.097],.006);
    rod(body,slate,[s*.102,.295,-.143],[s*.159,.411,-.097],.013);
    for(let i=0;i<3;i++){
      const loop=mesh(body,new T.TorusGeometry(.025-i*.005,.004,5,14),steel,s*.133,.365-i*.031,-.132-i*.009);
      loop.rotation.y=s*.19;
    }
  }
  for(let i=0;i<3;i++)box(pack,trim,0,.069+.019*i,.151-i*.006,.044+.009*i,.006,.005);
  box(body,web,0,.255,-.153,.295,.042,.022);
  box(body,steel,0,.255,-.169,.067,.041,.009);
  suit(body,web,[[-.012,.186,.139],[.053,.179,.137]]);
  box(body,steel,0,.014,-.138,.077,.055,.014);
  const sides=[];
  for(const sign of [-1,1]){
    const s=sign;
    const arm=part(body,'Sleeve',s*.202,.366,0);
    suit(arm,gold,[[-.305,.058,.06],[-.26,.072,.077],[-.238,.066,.071],[-.215,.076,.08],
      [-.184,.071,.074],[-.106,.078,.085],[-.045,.084,.092],[.011,.079,.084],
      [.046,.057,.063],[.069,.017,.024],[.07,.002,.003]],1.15);
    suit(arm,ink,[[-.162,.08,.085],[-.14,.083,.086]]);
    suit(arm,trim,[[-.151,.083,.088],[-.142,.084,.089]]);
    box(arm,ink,s*.073,-.075,.012,.017,.081,.105).rotation.z=-s*.065;
    for(let j=0;j<3;j++)box(arm,j===1?gold:trim,s*.084,-.057-j*.014,.015,.006,.009,.07);
    ribbon(arm,ink,[-s*.051,.023,.069],[s*.018,-.13,.088],.016);
    ribbon(arm,slate,[s*.018,-.13,.088],[s*.027,-.258,.071],.013);
    const fore=part(arm,'Forearm',0,-.293,0);
    sphere(fore,ink,0,0,0,.064,.07,.07);
    suit(fore,ink,[[-.243,.047,.045],[-.216,.056,.056],[-.196,.051,.056],
      [-.132,.065,.067],[-.097,.072,.071],[-.058,.073,.072],[.005,.06,.06]],1.15);
    sphere(fore,slate,0,-.021,.055,.057,.078,.027);
    suit(fore,gold,[[-.217,.059,.059],[-.183,.058,.06]]);
    if(s<0){
      box(fore,web,-.012,-.14,-.066,.099,.09,.036);
      sphere(fore,trim,-.012,-.14,-.089,.04,.04,.009);
      rod(fore,web,[-.012,-.14,-.1],[.005,-.121,-.1],.004);
    }
    suit(fore,web,[[-.265,.051,.05],[-.242,.057,.053],[-.224,.052,.049]]);
    sphere(fore,web,0,-.283,-.014,.051,.061,.044);
    for(let j=0;j<4;j++){
      const x=s*(j-1.5)*.021;
      rod(fore,web,[x,-.307,-.031],[x,-.351+Math.abs(j-1)*.006,-.011],.012);
      sphere(fore,slate,x,-.304,.019,.009,.017,.007);
    }
    sphere(fore,ink,-s*.039,-.287,-.045,.027,.049,.023);
    const hand=part(fore,'Toggle',0,-.302,-.014);
    const thigh=part(body,'Thigh',s*.096,-.085,.004);
    sphere(thigh,ink,0,0,0,.105,.116,.111);
    suit(thigh,ink,[[-.412,.071,.085],[-.357,.081,.088],[-.33,.086,.093],[-.30,.078,.094],
      [-.235,.097,.097],[-.138,.102,.107],[-.077,.105,.111],[.013,.09,.103]],1.06);
    suit(thigh,web,[[-.134,.109,.114],[-.08,.111,.117]]);
    box(thigh,steel,s*.106,-.106,0,.014,.046,.057);
    box(thigh,slate,s*.089,-.219,0,.025,.113,.139);
    box(thigh,web,s*.103,-.187,0,.013,.041,.14);
    box(thigh,slate,s*.065,-.223,.075,.069,.105,.028).rotation.y=s*.51;
    box(thigh,web,s*.065,-.186,.087,.078,.032,.017).rotation.y=s*.51;
    box(thigh,steel,s*.068,-.193,.096,.012,.016,.009);
    ribbon(thigh,slate,[s*.089,-.085,.075],[s*.015,-.149,.11],.036);
    ribbon(thigh,web,[s*.085,-.085,.081],[s*.009,-.149,.117],.023);
    rod(thigh,gold,[s*.087,-.161,.057],[s*.076,-.355,.042],.009);
    const shin=part(thigh,'Shin',0,-.401,0);
    sphere(shin,slate,0,0,-.023,.081,.104,.073);
    sphere(shin,web,0,-.02,-.056,.073,.08,.049);
    rod(shin,slate,[s*.073,-.066,.028],[s*.058,-.219,.04],.011);
    suit(shin,ink,[[-.367,.051,.061],[-.291,.057,.068],[-.273,.062,.07],
      [-.246,.056,.066],[-.158,.078,.088,.016],[-.083,.076,.083],[0,.074,.078]],1.2);
    suit(shin,slate,[[-.278,.062,.071],[-.241,.065,.075],[-.216,.072,.082]]);
    suit(shin,gold,[[-.245,.067,.076],[-.222,.073,.083]]);
    suit(shin,web,[[-.085,.081,.09],[-.056,.081,.087]]);
    ribbon(shin,slate,[s*.044,-.1,.08],[s*.032,-.215,.077],.022);
    const shoe=part(shin,'Boot',0,-.359,0);
    sphere(shoe,web,0,-.019,-.041,.071,.083,.127);
    sphere(shoe,slate,0,-.058,-.118,.073,.046,.095);
    sphere(shoe,sole,0,-.093,-.061,.079,.031,.156);
    suit(shoe,web,[[-.04,.07,.078],[.018,.066,.074],[.062,.07,.079],[.071,.058,.067]]);
    box(shoe,slate,0,-.044,.078,.105,.057,.014);
    box(shoe,trim,0,-.081,.081,.116,.012,.012);
    box(shoe,gold,0,.016,.079,.022,.082,.009);
    for(let i=0;i<4;i++)rod(shoe,slate,[-.043,-.004-i*.007,-.083-i*.016],[.043,-.004-i*.007,-.083-i*.016],.005);
    for(let i=0;i<5;i++)box(shoe,web,0,-.114,-.172+.05*i,.115,.016,.018);
    const link=part(body,'Shoulder strap',s*.148,.43,-.033);
    const riser=new T.Vector3(),grip=new T.Vector3();
    const tape=mesh(rig,new T.BoxGeometry(.035,1,.014),web);
    const toggle=mesh(rig,new T.BoxGeometry(.018,1,.014),gold);
    sides.push({sign,arm,fore,thigh,shin,shoe,hand,link,riser,grip,tape,toggle});
  }
  finish();
  harness.scale.setScalar(suitScale);
  const a=new T.Vector3(),dir=new T.Vector3();
  const inv=new T.Matrix4(),suspension=new T.Euler();
  const packPoint=new T.Vector3(),pose=new T.Quaternion(),lower=new T.Quaternion();
  function strap(obj,p,q,visible){
    obj.visible=visible;
    if(!visible)return;
    obj.position.copy(p).lerp(q,.5);
    dir.subVectors(p,q);obj.scale.y=dir.length();
    obj.quaternion.setFromUnitVectors(down,dir.normalize());
  }
  function update(g,settle,ended,height,slope){
    const t=g.clock,f=g.fill,open=g.lines;
    const land=smoothstep(settle,0,.69),hang=smoothstep(f,0,.76)*(1-land);
    const flying=ended?1-land:1;
    // Late line stretch picks the shoulders up first. The legs trail
    // through the first pull and swing forward as the wing catches air.
    const deployment=g.deployTime;
    const seat=g.seated*flying,hatch=g.hatch*flying;
    const air=(1-seat-hatch)*(1-.64*smoothstep(deployment,.55,.99)-.36*smoothstep(deployment,.99,1.72))*flying;
    const snap=g.stretch*g.ram*flying, surge=g.bloom*g.ram*flying;
    const track=g.track,deploy=smoothstep(g.opening,-.01,.19)*(1-smoothstep(g.opening,.22,.52));
    const brace=g.catch*flying;
    const tuck=hang*smoothstep(height,1,7);
    const crouch=ended ? Math.sin(Math.PI*smoothstep(settle,0,.86)):0;
    const breath=Math.sin(settle*2.35),shift=.026+.011*Math.sin(settle*1.6);
    const rest=smoothstep(settle,.02,.36);
    const pitchSlope=slope?clamp(-slope.z,-.4,.4):0,rollSlope=slope?clamp(slope.x,-.4,.4):0;
    const dip=.027+.105*crouch+.003*breath+Math.abs(.154*rollSlope+.088*pitchSlope);
    const sway=clamp(g.torso*.79+.09*g.steer,-.96,.96)*hang;
    const lean=clamp(.19+.76*g.lean-.085*g.front,-.93,.84)*hang;
    const trail=g.legTrail*tuck;
    const lag=clamp(g.legSwing,-.44,.44)*tuck*(1-.63*trail);
    const kick=clamp(g.torsoRate,-1,1)*tuck;
    const loose=flying*smoothstep(height,.65,4);
    const drift=clamp(g.legDrift,-.32,.32)*loose;
    const scissor=clamp(g.scissor,-.29,.29)*loose;
    const tumble=air*(.06*g.gust-g.fallBank);
    const out=g.tipOut*flying;
    body.rotation.set((-1.34-.23*track+.042*g.gust+.13*g.brake)*air+lean+.21*brace+.24*snap-.13*surge,
      -.19*g.steer*flying+.11*kick+.7*g.twist*flying,-sway+tumble,'ZXY');
    body.rotation.x+=.12*seat-.22*hatch-.20*out;
    // Roll around the prone torso's long axis. Complete the turn instead
    // of playing it backwards when the exit pose blends into freefall.
    if(g.tipOut>0&&!ended)body.rotation.y+=2*Math.PI*smoothstep(t,0,1.04);
    harness.position.set(.21*(g.swing-g.torso)*hang+rest*shift,-rest*dip+.09*brace+.095*snap+.075*surge,.18*(g.pitch-g.lean)*hang+rest*.06*crouch).multiplyScalar(suitScale);
    body.rotation.x-=rest*(.095+.28*crouch+.016*breath);
    body.rotation.y+=rest*(.125+.025*breath);
    body.rotation.z+=rest*(.036+.018*breath);
    head.rotation.set(.76*air-.61*lean+.04*Math.cos(t*2.7)-.16*brace-.23*snap+.18*surge+rest*(.09+.18*crouch+.054*breath),
      -.54*g.steer*flying-.24*deploy+rest*(.31*Math.sin(settle*.97)-.13),.43*sway-.047*rest);
    for(const side of sides){
      const {sign:s,arm,fore,thigh,shin,shoe}=side;
      const pull=s<0?g.left:g.right;
      const reach=smoothstep(deployment,.55,1.18)*flying;
      const front=g.front*reach*(1-pull);
      arm.rotation.set(.06+.36*air+.23*reach+.47*front,0,
        s*(.135+1.24*air+reach*(2.03-1.94*pull)-.27*front),'ZXY');
      fore.rotation.set(.43+.54*air+.23*front,.15*s,s*(.42*air+.79*reach+1.06*front-.44*pull));
      arm.rotation.x+=rest*(-.16+.105*s+.052*Math.sin(2.1*settle+s));
      arm.rotation.z+=s*rest*(.085+.28*crouch+.04*s);
      fore.rotation.x+=rest*(.13-.1*s+.2*crouch);
      fore.rotation.z-=s*rest*.16;
      if(seat+hatch>0){
        const compact=seat+hatch;
        arm.rotation.x+=.29*compact;
        arm.rotation.z+=s*.12*compact;
        fore.rotation.x+=1.46*compact;
        fore.rotation.z-=s*.59*compact;
      }
      if(air>0){
        // Belly-to-earth box position. Elbows lead a turn and the hands
        // sweep back during tracking. Aim forearms in torso space.
        const throwHand=s>0?deploy:0,turn=s*g.steer;
        dir.set(s*(.96-.55*track-.69*throwHand),.14-.92*track-throwHand-.24*turn,
          .27+.16*turn+.13*g.gust+.33*throwHand).normalize();
        pose.setFromUnitVectors(down,dir);
        arm.quaternion.slerp(pose,air);
        dir.set(s*(.15-.62*throwHand),.94-1.92*track-1.57*throwHand,
          .29+.21*turn+.09*Math.sin(3*t+s)+.69*throwHand).normalize();
        // Solve in the elbow frame. A world-space up vector here flips
        // the wrist as the hands pass through vertical during tracking.
        lower.setFromUnitVectors(down,dir.applyQuaternion(pose.invert()));
        fore.quaternion.slerp(lower,air);
      }
      thigh.rotation.set(.09+(-.26+.18*track+.14*g.brake)*air+.82*tuck+.32*crouch+.21*hang*g.brake+lag+.1*s*kick+s*scissor+.24*brace-.42*snap+.53*surge,
        -.22*drift,s*(.086+(.4-.31*track)*air+.126*tuck)-.18*kick-drift);
      shin.rotation.set(-.14-(.88-.77*track+.25*g.brake)*air-.65*tuck-.64*crouch-.68*lag+.18*s*kick-.4*brace-.31*snap+.19*surge
        +s*(.47*scissor-.13*g.scissorRate*loose),0,-.41*drift+.08*g.driftRate*loose);
      // Local -Z is forward. Let the thigh extend with the torso and
      // fold the calf behind the knee, keeping the ankle below the hip.
      const hip=clamp(-.19-.53*lean+.05*s*scissor,-.33,.36);
      thigh.rotation.x+=(hip-thigh.rotation.x)*trail+1.24*seat+.46*hatch;
      shin.rotation.x+=(-.79+.31*lean+.09*s*scissor-shin.rotation.x)*trail;
      shin.rotation.x-=1.04*seat+.62*hatch;
      shoe.rotation.set(.06-.18*air+.23*trail+.32*crouch+.14*s*scissor+.08*g.legRate*loose,.33*drift,0);
      if(rest>0){
        // Solve each leg to its own staggered footprint, including hip
        // displacement during compression. Relaxed knees, level boot soles.
        const x=s*.154-shift,z=-s*.088-.06*crouch;
        const rise=s*(.154*rollSlope+.088*pitchSlope);
        const hip=a.copy(thigh.position).applyQuaternion(body.quaternion);
        dir.set(x-hip.x,-hipToSole+.122+rise+dip-hip.y,z-hip.z);
        const length=clamp(dir.length(),.14,.7599);
        const flex=Math.acos(clamp((length*length-.401**2-.359**2)/(2*.401*.359),-1,1));
        const bend=Math.atan2(.359*Math.sin(flex),.401+.359*Math.cos(flex));
        pose.setFromUnitVectors(down,dir.normalize()).multiply(lower.setFromAxisAngle(dir.set(1,0,0),bend));
        lower.copy(body.quaternion).invert().multiply(pose);
        thigh.quaternion.slerp(lower,rest);
        shin.quaternion.slerp(lower.setFromAxisAngle(dir.set(1,0,0),-flex),rest);
        pose.multiply(lower).invert().multiply(lower.setFromEuler(suspension.set(pitchSlope,-s*.145,rollSlope,'ZXY')));
        shoe.quaternion.slerp(pose,rest);
      }
    }
    rig.updateWorldMatrix(true,false);harness.updateWorldMatrix(false,true);
    inv.copy(rig.matrixWorld).invert();
    packPoint.set(.114,-.142,.112).applyMatrix4(pack.matrixWorld).applyMatrix4(inv);
    for(const {hand,link,sign:s,riser,grip,tape,toggle} of sides){
      a.setFromMatrixPosition(link.matrixWorld).applyMatrix4(inv);
      grip.setFromMatrixPosition(hand.matrixWorld).applyMatrix4(inv);
      riser.set(s*.315,.971,-.035).multiplyScalar(suitScale).applyEuler(suspension.set(g.pitch+g.sweep,0,-g.swing,'ZXY'));
      riser.lerp(a,1-open*flying);
      strap(tape,a,riser,open>0&&land<.98);
      strap(toggle,grip,riser,f>.35&&land<.98);
    }
  }
  return {sides,update,packPoint};
}
