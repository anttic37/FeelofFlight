import * as T from 'three';

// One byte per 2 m cell, allocated in 128 m squares. The first strip of
// the same texture is the address table. One sampler, no per-impact draw.
const tile=64,stride=tile+2,cols=32,size=stride*cols,span=8192,side=128;
// A single large bowl is analytic. No atlas allocation, CPU raster pass
// or texture upload on the frame the special payload lands.
const bowl=new T.Vector4(0,0,0,0);
export const bowlRadius=156;
export function excavateBowl(x,z,seed){
  bowl.set(x,z,1/bowlRadius,seed);
  craterVersion++;
}
function basin(x,z){
  const u=(x-bowl.x)*bowl.z,v=(z-bowl.y)*bowl.z;
  if(u*u+v*v>2.25)return 0;
  const r=Math.sqrt(u*u+v*v)*(1+.036*Math.sin(6*u+bowl.w)*Math.sin(7*v-bowl.w)+.024*Math.sin(11*u+9*v));
  const lip=Math.max(0,1-Math.abs(r-.96)/.34);
  return -38*(1-T.MathUtils.smoothstep(r,.18,.94))+10*lip*lip*(3-2*lip);
}
const bounds=new T.Vector4();
export const craterUniforms={uBowl:{value:bowl},uCraters:{value:null},uCraterBounds:{value:bounds}};
export let craterVersion=0;
let image,used=0;
const patch=new T.DataTexture(null,1,1,T.RedFormat),offset=new T.Vector2();
const region=new Uint8Array(stride*stride);
const address=(x,z)=>2*(x+z*side);
const clamp=T.MathUtils.clamp;
function page(x,z){
  const k=address(x,z);
  return (image[k]+image[k+1]*size)*stride;
}
function upload(renderer,x,z,w,h){
  const data=region.subarray(0,w*h);
  for(let i=0;i<h;i++){
    const start=(z+i)*size+x;
    data.set(image.subarray(start,start+w),i*w);
  }
  patch.image={data,width:w,height:h};
  renderer.copyTextureToTexture(offset.set(x,z),patch,craterUniforms.uCraters.value);
}
export function initCraters(){
  if(image)return;
  image=new Uint8Array(size*size);
  const t=new T.DataTexture(image,size,size,T.RedFormat);
  t.minFilter=t.magFilter=T.LinearFilter;t.needsUpdate=true;
  craterUniforms.uCraters.value=t;
}
export function clearCraters(){
  if(bowl.z){bowl.z=0;craterVersion++;}
  if(!used)return;
  used=0;image.fill(0);bounds.set(0,0,0,0);
  craterUniforms.uCraters.value.needsUpdate=true;craterVersion++;
}
// Keep a one-sample border on both sides so a bowl crossing two pages
// reads the same height in both tiles, at every terrain LOD.
export function excavate(x,z,radius,seed,renderer){
  const cx=(x+span)*.5-.5,cz=(z+span)*.5-.5,r=radius*.5;
  const reach=r*2.45+2,turn=Math.cos(seed),tilt=Math.sin(seed);
  if(!image||cx<0||cz<0||cx>=span||cz>=span)return;
  if(!used)bounds.set(x,z,x,z);
  bounds.x=Math.min(bounds.x,x-2*reach);bounds.y=Math.min(bounds.y,z-2*reach);
  bounds.z=Math.max(bounds.z,x+2*reach);bounds.w=Math.max(bounds.w,z+2*reach);
  const depth=clamp(radius*.29,2.4,4.7);
  for(let j=Math.max(0,Math.floor((cz-reach)/tile));j<=Math.min(side-1,Math.floor((cz+reach)/tile));j++)
  for(let i=Math.max(0,Math.floor((cx-reach)/tile));i<=Math.min(side-1,Math.floor((cx+reach)/tile));i++){
    const key=address(i,j);
    if(!image[key+1]){
      if(used>=cols*(cols-1))continue;
      image[key]=used%cols;image[key+1]=1+Math.floor(used++/cols);
      if(renderer)upload(renderer,key%size,Math.floor(key/size),2,1);
    }
    const a=page(i,j),u=cx-i*tile+1,v=cz-j*tile+1;
    const left=Math.max(0,Math.floor(u-reach)),right=Math.min(stride-1,Math.ceil(u+reach));
    const top=Math.max(0,Math.floor(v-reach)),bottom=Math.min(stride-1,Math.ceil(v+reach));
    for(let b=top;b<=bottom;b++)for(let c=left;c<=right;c++){
      const dx=(c-u)/r,dz=(b-v)/r;
      const along=dx*turn+dz*tilt,cross=dx*tilt-dz*turn;
      const rough=Math.sin(dx*5+seed)*Math.cos(dz*6-seed)+.55*Math.cos(along*11+seed);
      const d=Math.sqrt((.84+.13*tilt)*along*along+(1.12-.12*tilt)*cross*cross)*(1+.12*rough);
      if(d>1.58)continue;
      const k=a+b*size+c;
      // Coverage, raised lip and depression occupy successive parts of
      // the range. A later overlapping rim never fills an existing pit.
      const value=d>.89?(91+rough*9)*(1.58-d)/.69:97+31*Math.min(1,(.89-d)*6)+depth*26*Math.max(0,1-1.82*d*d);
      image[k]=Math.max(image[k],Math.round(value));
    }
    if(renderer)upload(renderer,image[key]*stride+left,image[key+1]*stride+top,right-left+1,bottom-top+1);
  }
  if(!renderer)craterUniforms.uCraters.value.needsUpdate=true;
  craterVersion++;
}
function relief(x,z){
  return (bowl.z?basin(x,z):0)+smallPit(x,z);
}
function smallPit(x,z){
  if(x<bounds.x||z<bounds.y||x>bounds.z||z>bounds.w)return 0;
  const px=(x+span)*.5,pz=(z+span)*.5;
  const i=Math.floor(px/tile),j=Math.floor(pz/tile);
  if(i<0||j<0||i>=side||j>=side)return 0;
  const a=page(i,j);
  if(!a)return 0;
  const u=px-i*tile+.5,v=pz-j*tile+.5,b=Math.floor(u),c=Math.floor(v),k=a+c*size+b;
  const h=T.MathUtils.lerp(T.MathUtils.lerp(image[k],image[k+1],u-b),
    T.MathUtils.lerp(image[k+size],image[k+size+1],u-b),v-c);
  return .031*Math.max(0,35-Math.abs(h-93))-Math.max(0,h-128)/26;
}
// Match the diagonal and spacing used for nearby terrain and tree roots.
export function craterHeight(x,z){
  const inside=bowl.z&&Math.abs(x-bowl.x)<240&&Math.abs(z-bowl.y)<240;
  if(!inside&&(!used||x<bounds.x-5||z<bounds.y-5||x>bounds.z+5||z>bounds.w+5))return 0;
  const a=Math.floor(x/5)*5,b=Math.floor(z/5)*5,u=(x-a)/5,v=(z-b)/5;
  const l=relief(a+5,b),r=relief(a,b+5);
  return u+v<=1?relief(a,b)*(1-u-v)+u*l+v*r:relief(a+5,b+5)*(u+v-1)+(1-u)*r+(1-v)*l;
}

export const craterGLSL=`
uniform highp sampler2D uCraters;
uniform vec4 uCraterBounds,uBowl;
varying vec3 vBasin;
float bowlRange(vec2 p){
  vec2 q=(p-uBowl.xy)*uBowl.z;
  if(uBowl.z==0.||dot(q,q)>2.25)return 2.;
  return length(q)*(1.+.036*sin(6.*q.x+uBowl.w)*sin(7.*q.y-uBowl.w)+.024*sin(11.*q.x+9.*q.y));
}
float bowlHeight(float r){
  float lip=max(0.,1.-abs(r-.96)/.34);
  return -38.*(1.-smoothstep(.18,.94,r))+10.*lip*lip*(3.-2.*lip);
}
float pitSample(vec2 p){
  if(p.x<uCraterBounds.x||p.y<uCraterBounds.y||p.x>uCraterBounds.z||p.y>uCraterBounds.w)return 0.;
  vec2 site=(p+8192.)/128.;
  if(any(lessThan(site,vec2(0.)))||any(greaterThanEqual(site,vec2(128.))))return 0.;
  float k=2.*dot(floor(site),vec2(1.,128.));
  ivec2 addr=ivec2(mod(k,${size}.),floor(k/${size}.));
  vec2 page=floor(.5+255.*vec2(texelFetch(uCraters,addr,0).r,texelFetch(uCraters,addr+ivec2(1,0),0).r));
  if(page.y<.5)return 0.;
  return textureLod(uCraters,(page*${stride}.+1.+fract(site)*${tile}.)/${size}.,0.).r*255.;
}
float pitHeight(float h){
  return .031*max(0.,35.-abs(h-93.))-max(0.,h-128.)/26.;
}
`;
export const craterPaint=`
float craterR=vBasin.x;
if(craterR<1.5){
  vec2 q=(vGWPos.xz-uBowl.xy)*uBowl.z;
  float noiseA=gnoise(vGWPos.xz*.093),noiseB=gnoise(vGWPos.zx*.41);
  float ray=gnoise(q/max(.13,length(q))*24.+noiseA*.83);
  float d=craterR+.066*(noiseA-.5)+.026*(noiseB-.5);
  float band=smoothstep(.22,.73,d)*(1.-smoothstep(.9,1.22,d));
  float layer=.5+.5*sin(77.*d+noiseB*2.);
  vec3 rock=mix(vec3(.053,.038,.029),vec3(.195,.126,.075),band*(.71+.29*layer));
  rock=mix(rock,vec3(.255,.199,.142),smoothstep(.79,.99,d)*(.23+.62*ray));
  rock*=.42+.61*noiseA+.55*noiseB+.22*layer*ray;
  float cover=1.-smoothstep(1.,1.24+.24*ray,d);
  diffuseColor.rgb=mix(diffuseColor.rgb,rock,cover);
}
float pit=pitSample(vGWPos.xz);
if(pit>1.){
  float grain=gnoise(vGWPos.xz*2.1);
  float dirt=gnoise(vGWPos.zx*.39);
  float clod=gnoise(vGWPos.xz*.78+3.1*dirt);
  float h=pit+54.*(dirt-.5)+38.*(clod-.5)+15.*(grain-.5);
  float edge=smoothstep(44.,85.,h)*(1.-smoothstep(95.,163.,h));
  // Scattered clods in a darker apron, with exposed soil inside the lip.
  vec3 soil=mix(vec3(.046,.032,.022),vec3(.143,.087,.048),edge*(.5+.61*dirt));
  soil*=.91+clamp(diffuseColor.g,.0,.35);
  soil=mix(soil,vec3(.018,.012,.009),smoothstep(135.,225.,h));
  soil*=.31+.64*clod+.34*grain+.5*dirt;
  float debris=smoothstep(.55,.78,.62*grain+.38*clod);
  float cover=max(smoothstep(4.,94.,h),debris*smoothstep(0.,15.,pit));
  diffuseColor.rgb=mix(diffuseColor.rgb,soil,cover);
}
`;
export const craterNormals=`
if(craterR<1.4){
  normal=normalize(normal-mat3(viewMatrix)*vec3(vBasin.y,0.,vBasin.z));
}
if(pit>15.){
  vec2 uv=vGWPos.xz,d=vec2(1.7,0.);
  vec2 grade=vec2(pitHeight(pitSample(uv+d))-pitHeight(pitSample(uv-d)),
    pitHeight(pitSample(uv+d.yx))-pitHeight(pitSample(uv-d.yx)));
  normal=normalize(normal-mat3(viewMatrix)*vec3(grade.x,0.,grade.y)*.32);
}
`;
