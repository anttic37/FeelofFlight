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

// Two short, feathered sheets curled around the moving canopy tips.
export function makeTipAir(rig){
  const steps=24,vertices=6*(steps+1);
  const geo=new T.BufferGeometry(),indices=[];
  const attr=n=>new T.BufferAttribute(new Float32Array(vertices*n),n).setUsage(T.DynamicDrawUsage);
  const pos=attr(3),tint=attr(4);
  for(let i=0;i<vertices;i+=3){
    if((i/3)%(steps+1)===0)continue;
    for(let k=i;k<i+2;k++)indices.push(k-3,k-2,k,k,k-2,k+1);
  }
  geo.setIndex(indices);geo.setAttribute('position',pos);geo.setAttribute('color',tint);
  const stream=new T.Mesh(geo,new T.MeshBasicMaterial({transparent:true,side:T.DoubleSide,
    vertexColors:true,depthWrite:false,forceSinglePass:true}));
  stream.name='Tip vortices';stream.frustumCulled=false;stream.visible=false;addNear(rig,stream);
  const origin=new T.Vector3(),v=new T.Vector3(),across=new T.Vector3();
  return function update(g,skin,left,right,rotation,landed,day){
    stream.visible=!landed&&g.fill>.78&&g.lines>.95;
    if(!stream.visible)return;
    const power=T.MathUtils.smoothstep(g.fill,.78,1);
    let i=0;
    for(const sign of [-1,1]){
      origin.fromBufferAttribute(skin,sign<0?left:right);
      const load=Math.min(1,.75*Math.abs(g.bank)+.35*g.brake+.52*Math.abs(g.steer)+.12*Math.abs(g.rollRate));
      const phase=g.clock*9+sign*2;
      for(let j=0;j<=steps;j++){
        const f=j/steps,angle=phase-10*f,r=f*(.074+.128*load);
        v.set(sign*(.18*f+r*Math.cos(angle)),.19*f+r*Math.sin(angle),f*(1.72+1.6*load))
          .applyQuaternion(rotation).add(origin);
        across.set(.052+.058*f,.055*Math.cos(angle),0).applyQuaternion(rotation);
        const alpha=power*(.11+.26*load)*(1-f)*Math.min(1,f*7)*(.8+.2*Math.sin(angle+f*24));
        for(let k=-1;k<=1;k++){
          pos.setXYZ(i,v.x+k*across.x,v.y+k*across.y,v.z+k*across.z);
          tint.setXYZW(i++,.74*day,.87*day,day,k===0?alpha:0);
        }
      }
    }
    pos.needsUpdate=tint.needsUpdate=true;
  };
}
