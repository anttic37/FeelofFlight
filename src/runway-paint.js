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
  const frames=[],sizes=[],kinds=[];
  strips.forEach((r,i)=>{
    frames.push(new THREE.Vector4(r.x,r.z,r._c,r._s));
    sizes.push(new THREE.Vector4(r.width,r.length,(W*i+B)/width,(W-2*B)/width));
    ctx.clearRect(0,0,W,H);
    ctx.save();
    ctx.translate(W/2,H/2);
    ctx.scale((W-2*B)/r.width,(H-2*B)/r.length);
    ctx.fillStyle='white';
    const rect=(x,z,w,l)=>ctx.fillRect(x-w/2,z-l/2,w,l);
    const military=r.kind==='military',test=r.kind==='test',long=military||test;
    kinds.push(test?2:military?1:0);
    const step=long?48:30,margin=long?110:40;
    const count=Math.floor((r.length-2*margin)/step)+1;
    for(let k=0;k<count;k++)rect(0,(k-(count-1)/2)*step,long?1:.6,long?24:10);
    for(const side of [-1,1]){
      rect(side*(r.width/2-1),0,long?.75:.32,r.length-6);
      if(test)rect(side*(r.width/2-3),0,.45,r.length-6);
      for(const end of [-1,1]){
        rect(side*r.width*.245,end*(r.length/2-(long?310:r.length*.18)),long?4:1.65,long?42:16);
        if(military)for(let band=1;band<=5;band++)for(let j=0;j<4-Math.ceil(band/2);j++)
          rect(side*(8+j*2.7),end*(r.length/2-band*145),1.52,20);
      }
    }
    for(const end of [-1,1]){
      ctx.save();
      if(end<0)ctx.rotate(Math.PI);
      ctx.translate(0,r.length/2);
      const n=long?12:6;
      for(let k=0;k<n;k++)rect((k-(n-1)/2)*r.width/n,long?-24:-10,r.width/(2*n),long?24:9);
      const bearing=Math.atan2(-end*r._s,end*r._c)*180/Math.PI;
      const number=Math.round((bearing+360)/10)%36||36;
      ctx.font=long?'bold 27px Arial, sans-serif':'bold 8px Arial, sans-serif';
      ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(String(number).padStart(2,'0'),0,long?-64:-26,long?19:8);
      if(military){
        rect(0,-6,r.width-2,2);
        for(let i=-3;i<=3;i++){
          ctx.beginPath();ctx.arc(i*6,-400,1.8,0,Math.PI*2);ctx.fill();
        }
      }
      if(test){
        for(let i=0;i<16;i++)rect((i-7.5)*4,-2-4*(i%2),4,4);
        for(let d=500;d<r.length;d+=500){
          rect(21,-d,13,2.4);
          ctx.fillText(String(d),21,-d+18,15);
          for(let k=1;k<5;k++)rect(26,-d+k*100,4,1.7);
        }
      }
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
  return {uStripKind:{value:kinds},uStripPaint:{value:map},uStripFrame:{value:frames},uStripSize:{value:sizes},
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
      // Use the asphalt channel of the existing mipmapped terrain atlas.
      // Rotate the sampling grid off the runway axes, filtering along the
      // actual pixel footprint even when looking straight down the strip.
      float footprint=max(length(px),length(py));
      float grain=0.;
      if(footprint<.42){
        mat2 R=mat2(.8,.6,-.6,.8);
        grain=terrainSample(R*p,R*px,R*py,2.,3.8).a*(1.-smoothstep(.08,.42,footprint));
      }
      float wear=gnoise(p*vec2(.73,.079)+11.)-.5;
      vec3 road=vec3(.074,.078,.084)*(.86+patches+.37*grain+.055*wear
        +.45*pow(abs(uv.x-.5)*2.,5.)-rubber*(.09+.52*zone)*(.32+.68*streak));
      float kind=uStripKind[airfield-1];
      if(kind>.5 && kind<1.5){
        vec2 joint=abs(fract(p/6.+.5)-.5)*6.;
        vec2 seam=1.-smoothstep(vec2(.025),.045+aa,joint);
        float slab=gnoise(floor(p/6.)*3.71);
        road=road*vec3(2.5,2.47,2.22)+.04*slab;
        road*=1.-.33*max(seam.x,seam.y)*(1.-smoothstep(.05,.55,length(aa)));
      }else if(kind>1.5){
        float band=1.-smoothstep(.65-aa.x,.65+aa.x,abs(abs(p.x)-size.x*.5+2.));
        road=mix(road*vec3(.69,.76,.82),vec3(.78,.28,.036),band);
      }
      diffuseColor.rgb=mix(diffuseColor.rgb,mix(road,vec3(.67,.67,.59)*(1.+.14*grain+.04*wear),paint),stripCover);
    }
  }
}
`;
