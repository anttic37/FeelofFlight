import * as T from 'three';
import {terrainDetail} from './grounddetail.js';
import {ATMO} from './atmosphere.js';

// Toroidal contact map. Each 320 m cell owns its pixels, including the
// overlapping footprints of stones from adjacent cells. No decal meshes.
const N=320,COUNT=7,W=N*COUNT;
const atlas=new T.DataTexture(new Uint8Array(W*W),W,W,T.RedFormat);
atlas.wrapS=atlas.wrapT=T.RepeatWrapping;
atlas.minFilter=atlas.magFilter=T.LinearFilter;
atlas.needsUpdate=true;
export const stoneUniform={value:atlas};
export const stoneGLSL=`
{
 float range=length(vGWPos-cameraPosition);
 if(range<820. && max(abs(vGWPos.x-uForestEye.x),abs(vGWPos.z-uForestEye.z))<940.){
  float bed=textureLod(uStoneBed,vGWPos.xz/${W}.,0.).r;
  bed*=1.-smoothstep(475.,810.,range);
  bed*=1.-smoothstep(.015,.14,wear);
  if(bed>.01){
   float grit=gnoise(vGWPos.xz*1.76);
   float rim=smoothstep(.035,.62,bed*(.62+grit*.85));
   float bare=smoothstep(.26,.86,bed+.17*(grit-.5));
   vec3 peat=mix(vec3(.067,.081,.034),vec3(.143,.121,.087),bare);
   float snow=smoothstep(368.,454.,vGWPos.y);
   diffuseColor.rgb=mix(diffuseColor.rgb,peat*(.69+.66*grit),rim*.47*(1.-snow));
   diffuseColor.rgb*=1.-.48*smoothstep(.31,.82,bed);
   gCrag=max(gCrag,bare*(1.-snow));
  }
 }
}
`;
export function createStoneBeds(renderer){
 const cells=new Map(),dirty=new Set(),resident=new Map();
 const bytes=new Uint8Array(N*N);
 const patch=new T.DataTexture(bytes,N,N,T.RedFormat),offset=new T.Vector2();
 const key=(x,z)=>x+z*1024;
 const slot=n=>((n%COUNT)+COUNT)%COUNT;
 let lastX,lastZ;
 function invalidate(marks){
  if(!marks)return;
  for(const {x,z,r} of marks){
   for(let i=Math.floor((x-r)/N);i<=Math.floor((x+r)/N);i++)
   for(let j=Math.floor((z-r)/N);j<=Math.floor((z+r)/N);j++)dirty.add(key(i,j));
  }
 }
 function change(group,add){
  const x=Math.floor(group.userData.cx/N),z=Math.floor(group.userData.cz/N);
  const k=key(x,z);
  invalidate(cells.get(k));
  if(add){
   const marks=[];
   for(const layer of [group.userData.mid,group.userData.cover]){
    if(!layer)continue;
    for(const mesh of layer.children){
     const kind=mesh.userData.kind;
     if(!isStone(kind))continue;
     const m=mesh.instanceMatrix.array;
     for(let i=0;i<mesh.count*16;i+=16){
      const size=Math.hypot(m[i],m[i+1],m[i+2]);
      if(size<.52)continue;
      marks.push({x:m[i+12],z:m[i+14],r:size*1.95+.51,weight:kind===10?1:.84});
     }
    }
   }
   if(!marks.length&&!cells.has(k))return;
   cells.set(k,marks);invalidate(marks);
  }else cells.delete(k);
 }
 function paint(x,z){
  bytes.fill(0);
  let used=false;
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
   const marks=cells.get(key(x+i,z+j));
   if(!marks)continue;
   for(const m of marks){
    const u=m.x-x*N-.5,v=m.z-z*N-.5,r=m.r;
    if(u< -r||u>N+r||v< -r||v>N+r)continue;
    used=true;
    const gain=255*m.weight,inv=1/(r*r);
    for(let b=Math.max(0,Math.ceil(v-r));b<=Math.min(N-1,v+r);b++)
    for(let a=Math.max(0,Math.ceil(u-r));a<=Math.min(N-1,u+r);a++){
     const w=1-((u-a)**2+(v-b)**2)*inv;
     if(w>0)bytes[b*N+a]=Math.max(bytes[b*N+a],gain*w*w);
    }
   }
  }
  const id=slot(x)+slot(z)*COUNT;
  if(used||resident.get(id)?.used){
   renderer.initTexture(atlas);
   renderer.copyTextureToTexture(offset.set(slot(x)*N,slot(z)*N),patch,atlas);
  }
  resident.set(id,{key:key(x,z),used});
 }
 function flush(pos){
  if(!renderer)return;
  const cx=Math.floor(pos.x/N),cz=Math.floor(pos.z/N);
  if(cx===lastX&&cz===lastZ&&!dirty.size)return;
  for(let x=cx-3;x<=cx+3;x++)for(let z=cz-3;z<=cz+3;z++){
   if(dirty.has(key(x,z))||resident.get(slot(x)+slot(z)*COUNT)?.key!==key(x,z))paint(x,z);
  }
  dirty.clear();lastX=cx;lastZ=cz;
 }
 return {change,flush,dispose(){patch.dispose();atlas.dispose();}};
}

export const isStone=k=>k===2||k===5||k===10;

// Three broken rings give a broad shoulder and an uneven, buried skirt.
// Keep a little facet definition while softening the silhouette in sunlight.
export function stoneGeometry(kind){
 const vertices=[],colors=[],indices=[],n=8;
 const seed=kind*1.67;
 const ring=[[1.09,-.87],[1,.24],[.62,.65]];
 for(let j=0;j<3;j++)for(let i=0;i<n;i++){
  const a=i*Math.PI*2/n+.12*Math.sin(13*i+seed)+.09*j;
  const radius=ring[j][0]*(1+.145*Math.sin(4*i+seed)+.07*Math.cos(1.7*i+4*j));
  const x=radius*Math.cos(a),z=radius*Math.sin(a);
  const y=ring[j][1]+.081*Math.cos(14*i+seed+j)+.087*x-.075*z;
  vertices.push(x,y,z);
  const light=[.24,.57,1.04][j]+.082*Math.cos(7*i+seed);
  colors.push(light,light*(j===1?1.07:1),light*(j===1?.83:.98));
 }
 vertices.push(.075,.72,-.06);colors.push(1,1,.97);
 for(let i=0;i<n;i++){
  const next=(i+1)%n;
  for(let j=0;j<2;j++){
   const a=j*n+i,b=j*n+next;
   indices.push(a,a+n,b,b,a+n,b+n);
  }
  indices.push(2*n+i,3*n,2*n+next);
 }
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 g.setIndex(indices);g.computeVertexNormals();
 const flat=g.toNonIndexed();
 flat.computeVertexNormals();
 const normal=flat.attributes.normal,smooth=g.attributes.normal;
 for(let i=0;i<indices.length;i++){
  const j=indices[i];
  normal.setXYZ(i,.42*normal.getX(i)+.58*smooth.getX(j),.42*normal.getY(i)+.58*smooth.getY(j),.42*normal.getZ(i)+.58*smooth.getZ(j));
 }
 g.dispose();
 return flat;
}

export function stoneMaterial(){
 const mat=new T.MeshStandardMaterial({roughness:.94,vertexColors:true});
 // Open buried skirts have no underside to cast the usual back-face shadow.
 mat.shadowSide=T.DoubleSide;
 mat.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,ATMO,{stoneTex:terrainDetail});
  shader.vertexShader='varying vec3 stonePos,stoneN;attribute float bend;\n'+shader.vertexShader.replace(
    '#include <begin_vertex>',`#include <begin_vertex>
    vec3 root=instanceMatrix[3].xyz;
    float dist=length(root-cameraPosition);
    float fade=bend<0.?smoothstep(475.,810.,dist):smoothstep(185.,420.,dist);
    transformed*=1.-fade;
    mat3 basis=mat3(instanceMatrix);
    vec3 scaleSq=vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
    stoneN=normalize(basis*(normal/scaleSq));
    stonePos=(instanceMatrix*vec4(transformed,1.)).xyz;`);
  shader.fragmentShader='varying vec3 stonePos,stoneN;uniform highp sampler2DArray stoneTex;\n'+shader.fragmentShader.replace(
    '#include <color_fragment>',`#include <color_fragment>
    vec3 axis=stoneN*stoneN;
    axis*=axis;
    axis/=max(.0001,dot(axis,vec3(1.)));
    vec3 p=abs(fract(stonePos*.044+.371)*2.-1.);
    vec4 chip=axis.x*texture(stoneTex,vec3(p.zy,1.))
             +axis.y*texture(stoneTex,vec3(p.xz,1.))
             +axis.z*texture(stoneTex,vec3(p.xy,1.));
    float veins=chip.g;
    float patina=smoothstep(.46,.61,veins+.42*(chip.b-.5))*(1.-smoothstep(280.,430.,stonePos.y));
    diffuseColor.rgb*=clamp(1.+(chip.b-.5)*1.45+(veins-.5)*.63,.54,1.46);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.086,.098,.046),.39*patina);`);
 };
 return mat;
}
