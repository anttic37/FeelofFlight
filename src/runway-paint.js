import * as THREE from 'three';
import {indexAirfields} from './asset-ground.js';

// Each lane is a single channel of paint coverage, including the numbers.
// The border keeps adjacent airfields separate through the useful mip levels.
const W=256,H=4096,B=16;
export function runwayPaint(strips){
  indexAirfields(strips);
  const width=W*strips.length;
  const canvas=document.createElement('canvas');
  canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const pixels=new Uint8Array(width*H);
  const frames=[],sizes=[];
  strips.forEach((r,i)=>{
    frames.push(new THREE.Vector4(r.x,r.z,r._c,r._s));
    sizes.push(new THREE.Vector4(r.width,r.length,(W*i+B)/width,(W-2*B)/width));
    ctx.clearRect(0,0,W,H);
    ctx.save();
    ctx.translate(W/2,H/2);
    ctx.scale((W-2*B)/r.width,(H-2*B)/r.length);
    ctx.fillStyle='white';
    const rect=(x,z,w,l)=>ctx.fillRect(x-w/2,z-l/2,w,l);
    const count=Math.floor((r.length-80)/30)+1;
    for(let k=0;k<count;k++)rect(0,(k-(count-1)/2)*30,.6,10);
    for(const side of [-1,1]){
      rect(side*(r.width/2-.65),0,.32,r.length-6);
      for(const end of [-1,1])rect(side*r.width*.245,end*r.length*.32,1.65,16);
    }
    for(const end of [-1,1]){
      for(let k=0;k<6;k++)rect((k-2.5)*r.width/6,end*(r.length/2-10),r.width/12,9);
      const bearing=Math.atan2(-end*r._s,end*r._c)*180/Math.PI;
      const number=Math.round((bearing+360)/10)%36||36;
      ctx.save();
      ctx.translate(0,end*(r.length/2-26));
      if(end<0)ctx.rotate(Math.PI);
      ctx.font='bold 8px Arial, sans-serif';
      ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(String(number).padStart(2,'0'),0,0,8);
      ctx.restore();
    }
    ctx.restore();
    const rgba=ctx.getImageData(0,0,W,H).data;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++)
      pixels[y*width+i*W+x]=rgba[(y*W+x)*4+3];
  });
  const map=new THREE.DataTexture(pixels,width,H,THREE.RedFormat);
  map.minFilter=THREE.LinearMipmapLinearFilter;map.magFilter=THREE.LinearFilter;
  map.anisotropy=8;map.generateMipmaps=true;map.needsUpdate=true;
  return {uStripPaint:{value:map},uStripFrame:{value:frames},uStripSize:{value:sizes},
    uStripV:{value:new THREE.Vector2(B/H,1-2*B/H)}};
}

// World-space paint on the one visible terrain owner. Take derivatives
// before the page branch, so mip choice is stable at 64 m page boundaries.
export const runwayGLSL=`
float stripCover=0.;
{
  vec2 dx=dFdx(vGWPos.xz),dy=dFdy(vGWPos.xz);
  if(airfield>0 && max(abs(vGWPos.x),abs(vGWPos.z))<8192.){
    vec4 frame=uStripFrame[airfield-1],size=uStripSize[airfield-1];
    mat2 axes=mat2(frame.z,frame.w,-frame.w,frame.z);
    vec2 p=axes*(vGWPos.xz-frame.xy);
    vec2 px=axes*dx,py=axes*dy;
    vec2 aa=clamp(.53*(abs(px)+abs(py)),vec2(.01),vec2(12.));
    vec2 border=abs(p)-size.xy*.5;
    vec2 inside=1.-smoothstep(-aa,aa,border);
    stripCover=inside.x*inside.y;
    if(stripCover>0.){
      vec2 uv=clamp(p/size.xy+.5,0.,1.);
      vec2 scale=vec2(size.w,uStripV.y);
      vec2 st=vec2(size.z,uStripV.x)+uv*scale;
      float paint=textureGrad(uStripPaint,st,px*scale/size.xy,py*scale/size.xy).r;
      float zone=1.-smoothstep(.045,.26,abs(abs(uv.y-.5)-.32));
      float track=abs(uv.x-.5)+.009*(gnoise(vGWPos.xz*.08)-.5);
      float rubber=1.-smoothstep(.008,.066,abs(track-.068));
      float streak=gnoise(uv*vec2(165.,24.));
      float patches=gnoise(vGWPos.xz*.28)*.11+gnoise(vGWPos.xz*.036)*.17;
      float grain=(gnoise(p*15.)-.5)*(1.-smoothstep(.015,.10,length(aa)));
      vec3 road=vec3(.074,.078,.084)*(.86+patches+.44*grain
        +.45*pow(abs(uv.x-.5)*2.,5.)-rubber*(.09+.52*zone)*(.32+.68*streak));
      diffuseColor.rgb=mix(diffuseColor.rgb,mix(road,vec3(.67,.67,.59),paint),stripCover);
    }
  }
}
`;
