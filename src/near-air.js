import * as T from 'three';

// Thin translucent objects cannot write opaque depth for the cloud march.
// Keep normal scene rendering until the volumetric composer is available.
const layers=new Map();
export function addNear(parent,object){
  let layer=layers.get(parent);
  if(!layer){
    layer=new T.Group();
    layer.name='Local air';
    parent.add(layer);
    layers.set(parent,layer);
  }
  layer.add(object);
}

function useSceneDepth(mat,depth){
  const compile=mat.onBeforeCompile,key=mat.customProgramCacheKey();
  mat.depthTest=false;
  mat.depthWrite=false;
  mat.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.uAirDepth={value:depth};
    shader.fragmentShader='uniform highp sampler2D uAirDepth;\n'+shader.fragmentShader
      .replace(/void\s+main\s*\(\s*\)\s*\{/, '$&\n'+
        'if(gl_FragCoord.z>texelFetch(uAirDepth,ivec2(gl_FragCoord.xy),0).r+0.0000005)discard;\n');
  };
  mat.customProgramCacheKey=()=>key+'-local-air-1';
  mat.needsUpdate=true;
}

export function syncNear(overlay,depth){
  for(const [parent,layer] of layers){
    if(layer.parent!==overlay){
      overlay.add(layer);
      layer.matrixAutoUpdate=false;
      for(const child of layer.children)useSceneDepth(child.material,depth);
    }
    layer.visible=parent.visible&&layer.children.some(o=>o.visible);
    if(!layer.visible)continue;
    parent.updateWorldMatrix(true,false);
    layer.matrix.copy(parent.matrixWorld);
    layer.matrixWorldNeedsUpdate=true;
  }
}

// Sample both trailing corners in the moving air mass. A turn leaves
// the previous samples behind, even when the harness swings or rolls.
export function makeTipAir(rig){
  const steps=16,interval=1/80,lifetime=steps*interval,vertices=6*(steps+1);
  const {smoothstep,clamp}=T.MathUtils;
  const geo=new T.BufferGeometry(),indices=[];
  const attr=n=>new T.BufferAttribute(new Float32Array(vertices*n),n).setUsage(T.DynamicDrawUsage);
  const pos=attr(3),tint=attr(4),tangent=attr(3),width=attr(1);
  for(let i=0;i<vertices;i+=3){
    if((i/3)%(steps+1)===0)continue;
    for(let k=i;k<i+2;k++)indices.push(k-3,k-2,k,k,k-2,k+1);
  }
  geo.setIndex(indices);geo.setAttribute('position',pos);geo.setAttribute('color',tint);
  geo.setAttribute('wakeAxis',tangent);geo.setAttribute('wakeWidth',width);
  const stream=new T.Mesh(geo,new T.MeshBasicMaterial({transparent:true,side:T.DoubleSide,
    vertexColors:true,depthWrite:false,forceSinglePass:true}));
  stream.name='Tip vortices';stream.frustumCulled=false;stream.visible=false;addNear(rig,stream);
  // Face the camera without rolling the ribbon edge-on. Fade when
  // looking down its length so overlapping segments can't pile up.
  const compile=stream.material.onBeforeCompile;
  stream.material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.vertexShader='attribute vec3 wakeAxis; attribute float wakeWidth;\n'+shader.vertexShader
      .replace('#include <project_vertex>',`#include <project_vertex>
        vec3 axis=mat3(modelViewMatrix)*wakeAxis;
        vec3 side=cross(normalize(-mvPosition.xyz),axis);
        float projected=length(side);
        vColor.a*=smoothstep(.04,.44,projected);
        mvPosition.xyz+=side*(wakeWidth/max(.001,projected));
        gl_Position=projectionMatrix*mvPosition;`);
  };
  stream.material.customProgramCacheKey=()=>'canopy-wake-v1';
  const tracks=[makeTrack(),makeTrack()];
  function makeTrack(){
    return {last:new T.Vector3(),now:new T.Vector3(),strength:0,
      samples:Array.from({length:steps},()=>({point:new T.Vector3(),strength:0}))};
  }
  const drift=new T.Vector3(),origin=new T.Vector3(),inv=new T.Quaternion(),axis=new T.Vector3();
  const path=Array.from({length:steps+1},()=>new T.Vector3());
  let last=-1,head=0,remainder=0;
  return function update(g,skin,left,right,landed,day,wind){
    const time=g.clock,dt=time-last;
    stream.visible=false;
    if(landed||g.fill<.94||g.lines<.99||day<=0){last=-1;return;}
    const effort=.78*Math.abs(g.bank)+.25*Math.abs(g.rollRate)+.36*g.flare
      +.43*Math.max(0,g.load-1)+.26*g.front;
    const power=smoothstep(effort,.14,.95)*smoothstep(g.airspeed,7,14)*smoothstep(g.fill,.94,1);
    if(!power&&(last<0||dt>lifetime)){last=-1;return;}
    const reset=last<0||dt<0||dt>=lifetime;
    if(reset){remainder=0;drift.setScalar(0);}
    else if(wind)drift.addScaledVector(wind,dt);
    origin.subVectors(rig.position,drift);
    inv.copy(rig.quaternion).invert();
    const elapsed=reset?0:dt+remainder,count=Math.floor(elapsed/interval);
    remainder=elapsed-count*interval;
    let i=0;
    for(let n=0;n<2;n++){
      const {now,last:prev,samples}=tracks[n];
      now.fromBufferAttribute(skin,n?right:left).applyQuaternion(rig.quaternion).add(origin);
      const strength=power*clamp(.91+(n?1:-1)*g.bank*.18,.68,1);
      if(reset||now.distanceToSquared(prev)>36){
        for(const sample of samples){sample.point.copy(now);sample.strength=0;}
      }else for(let j=0;j<count;j++){
        const sample=samples[(head+count-j)%steps];
        const f=clamp(1-(remainder+j*interval)/dt,0,1);
        sample.point.lerpVectors(prev,now,f);
        sample.strength=T.MathUtils.lerp(tracks[n].strength,strength,f);
      }
      prev.copy(now);tracks[n].strength=strength;
      path[0].fromBufferAttribute(skin,n?right:left);
      for(let j=1;j<=steps;j++){
        const sample=samples[(head+count+steps+1-j)%steps];
        const age=(j-1)*interval+remainder,f=age/lifetime;
        path[j].subVectors(sample.point,origin).applyQuaternion(inv);
        path[j].y-=.14*f*f;
        const alpha=.175*sample.strength*smoothstep(f,0,.14)*(1-smoothstep(f,.15,.97));
        if(alpha>.003)stream.visible=true;
        tint.setW(i+3*j+1,alpha);
      }
      for(let j=0;j<=steps;j++){
        const v=path[j];
        axis.subVectors(path[Math.min(j+1,steps)],path[Math.max(0,j-1)]).normalize();
        const radius=.012+.066*Math.max(0,(j-1)*interval+remainder)/lifetime;
        for(let k=-1;k<=1;k++){
          pos.setXYZ(i,v.x,v.y,v.z);
          tint.setXYZ(i,.72*day,.85*day,day);
          tangent.setXYZ(i,axis.x,axis.y,axis.z);
          width.setX(i++,k*radius);
        }
      }
    }
    head=(head+count)%steps;
    last=time;
    if(!power&&!stream.visible)last=-1;
    if(stream.visible)pos.needsUpdate=tint.needsUpdate=tangent.needsUpdate=width.needsUpdate=true;
  };
}
