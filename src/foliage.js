import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {ATMO} from './atmosphere.js';
import {forestUniforms,forestFadeGLSL} from './woodland-coverage.js';
import {treeGeometry,bendShader} from './tree-wash.js';

// Cutout branch fans on the outside of each crown. One reusable texture
// per species, no sorting, no shadow pass and no per-tree animation on CPU.
function canopy(species){
 const pine=species===1||species===3;
 const canvas=document.createElement('canvas');canvas.width=canvas.height=192;
 const c=canvas.getContext('2d');
 let seed=pine?77:121;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 function line(x,y,u,v,w){
  c.strokeStyle='#655d40';c.lineWidth=w;c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke();
 }
 line(96,192,96,12,5);
 for(let i=0;i<32;i++){
  const y=188-i*5.2,x=96+(i%2?-1:1)*(pine?y*.39:65)*(.57+.5*rand());
  line(96,y,x,y-25,3);
  for(let j=0;j<28;j++){
   const k=rand(),u=96+(x-96)*k,v=y-25*k;
   const shade=(.58+rand()*.36)*(.77+.24*k+.18*(1-y/192));
   c.fillStyle='rgb('+[pine?81:117,pine?118:147,pine?78:66].map(x=>Math.round(x*shade)).join(',')+')';
   c.beginPath();c.ellipse(u+(rand()-.5)*23,v+(rand()-.5)*22,pine?3:6,pine?14:9,(rand()-.5)*2,0,Math.PI*2);c.fill();
  }
 }
 const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;
 const cards=[];
 for(let i=0;i<25;i++){
  const k=i/25,a=i*2.39996,r=pine?3.84-k*2.93:3.74-Math.pow(k,4)*2;
  const scots=species===3;
  const g=scots?new T.PlaneGeometry(3.62,3.23):new T.PlaneGeometry(pine?3.8-k*1.6:3.4,pine?3.6:3.5);
  // A shallow fold keeps the silhouette readable even side-on.
  const pos=g.attributes.position;
  pos.setZ(0,.68);pos.setZ(3,.58);
  // Taper the outer sprays and break up the formerly rectangular edges.
  pos.setX(0,pos.getX(0)*.74);pos.setX(1,pos.getX(1)*.86);
  pos.setY(0,pos.getY(0)+.29*Math.sin(a*7));
  g.computeVertexNormals();
  if(scots){
   // Match the broad, high Scots pine crown. Wrap its sides and cap the
   // dome with oblique sprays that also read from a steep flight angle.
   const band=i<10?0:i<19?1:2;
   const radius=[2.78,2.75,1.37][band]+.38*(rand()-.5);
   const y=[9.38,11.12,12.66][band]+.75*(rand()-.5);
   g.rotateZ(.95*(rand()-.5)).rotateX([2.76,-.38,1.15][band]+.54*(rand()-.5))
     .rotateY(a).translate(Math.sin(a)*radius,y,Math.cos(a)*radius);
  }else g.rotateZ(.6*(rand()-.5)).rotateX((pine?2.12:.45)+rand()*.83).rotateY(a).translate(Math.sin(a)*r,(pine?3.3+k*8:6.1+k*5.8),Math.cos(a)*r);
  cards.push(g);
 }
 const geometry=mergeGeometries(cards);
 if(species===2)geometry.scale(.67,1.16,.67).translate(0,-1.2,0);
 cards.forEach(g=>g.dispose());
 return {geometry,tex};
}
// Tile branch sprays into a mipmapped light/dark pattern for the solid
// crown behind them. Wrap across all four edges when baking the texture.
export function crownDetail(){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
 const c=canvas.getContext('2d');
 c.fillStyle='#414141';c.fillRect(0,0,256,256);
 let seed=501;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 for(let i=0;i<320;i++){
  const x=rand()*256,y=rand()*256,angle=rand()*Math.PI*2;
  const shade=58+rand()*105;
  for(let j=0;j<20;j++){
   const a=angle+(j%2?1:-1)*(.42+rand()*.53),t=j*.96;
   const u=x+t*Math.cos(angle)+5*Math.cos(a),v=y+t*Math.sin(angle)+5*Math.sin(a);
   const tone=Math.floor(shade+rand()*55);
   c.fillStyle='rgb('+tone+','+tone+','+tone+')';
   const px=(u+256)%256,py=(v+256)%256;
   const w=4+rand()*4,h=1+rand()*1.8;
   for(let p=px>248?px-256:px;p<264;p+=256)for(let q=py>248?py-256:py;q<264;q+=256){
    c.beginPath();c.ellipse(p,q,w,h,a,0,Math.PI*2);c.fill();
   }
  }
 }
 const tex=new T.CanvasTexture(canvas);
 tex.wrapS=tex.wrapT=T.RepeatWrapping;
 return tex;
}
export function foliage(clock){
 const wind={value:new T.Vector3()},models=[0,1,2,3].map(canopy);
 for(const m of models){
  m.material=new T.MeshStandardMaterial({map:m.tex,alphaTest:.43,side:T.DoubleSide,roughness:1});
  m.material.onBeforeCompile=s=>{
   bendShader(s,clock,true);
   Object.assign(s.uniforms,ATMO,forestUniforms,{breeze:wind});
   s.vertexShader=forestFadeGLSL+'uniform vec3 breeze; varying float vLeafWeight;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    vec3 base=instanceMatrix[3].xyz;
    float phase=dot(base.xz,vec2(.07,.1))+breeze.z*1.8;
    transformed.xz+=breeze.xy*uv.y*(.11*sin(phase)+.045*sin(phase*2.3+position.y));
    float d=distance(base,uForestEye);
    vLeafWeight=forestReady(base.xz)*(1.-smoothstep(250.,414.,d));
    transformed.xz*=1.-.43*smoothstep(220.,408.,d);`);
   s.fragmentShader='varying float vLeafWeight;\n'+s.fragmentShader.replace('#include <alphatest_fragment>',`
    if(vLeafWeight<=fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))))discard;
    #include <alphatest_fragment>`).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
    totalEmissiveRadiance+=diffuseColor.rgb*uAtmSunPower*(.035+.48*pow(max(0.,vFogMu),5.));`);
  };
 }
 function attach(group){
  const out=new T.Group();out.name='Wind in the crowns';
  for(const trees of group.children){
   const {geometry,material}=models[trees.userData.species];
   const mesh=new T.InstancedMesh(treeGeometry(geometry,trees.geometry.attributes.aBend),material,trees.count);
   mesh.instanceMatrix=trees.instanceMatrix;mesh.instanceColor=trees.instanceColor;
   mesh.receiveShadow=true;mesh.boundingSphere=trees.boundingSphere.clone();
   mesh.boundingSphere.radius+=geometry.boundingSphere?.radius??20;out.add(mesh);
  }
  return out;
 }
 return {attach,wind,update(t,w){
  const scale=1/Math.max(5,Math.hypot(w?.x??0,w?.z??0));
  wind.value.set((w?.x??0)*scale,(w?.z??0)*scale,t);
 },dispose(){for(const m of models){m.geometry.dispose();m.material.dispose();m.tex.dispose();}}};
}
