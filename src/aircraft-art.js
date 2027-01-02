import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Stitch the two skins along the chord. An independent rim gives the end
// rib a flat normal without pulling the wing's smooth normals sideways.
// Matched samples also work on the Flyer's curved fabric sections.
export function closeFoilEnds(pos,uv,indices,n,flip){
  const last=pos.length/3-n-1;
  for(const row of [0,last]){
    const base=pos.length/3;
    for(let i=0;i<n;i++){
      const k=(row+i)*3,a=i*2*Math.PI/n;
      pos.push(pos[k],pos[k+1],pos[k+2]);
      uv.push(.5-.5*Math.cos(a),.5+.5*Math.sin(a));
    }
    const triangle=(a,b,c)=>{
      if((row===0)!==flip)indices.push(base+c,base+b,base+a);
      else indices.push(base+a,base+b,base+c);
    };
    for(let i=0;i<n/2;i++){
      const bottom=(n-i)%n;
      if(i)triangle(i,i+1,bottom);
      if(i+1<n/2)triangle(i+1,n-i-1,bottom);
    }
  }
}

export function rings(rows,n,point,flip=false,closedFoil=false) {
  const pos=[],uv=[],indices=[];
  const station=row=>row[0]??row;
  const span=closedFoil?station(rows.at(-1))-station(rows[0]):0;
  for(let i=0;i<rows.length;i++)for(let j=0;j<=n;j++){
    const u=j/n;
    pos.push(...point(rows[i],u*Math.PI*2));
    // Spanwise joints cross the two skins at the very same station.
    uv.push(u,span?(station(rows[i])-station(rows[0]))/span:i/(rows.length-1));
    if(i&&j){
      const a=i*(n+1)+j,b=a-n-1;
      indices.push(b-1,b,a, b-1,a,a-1);
    }
  }
  if(flip)indices.reverse();
  if(closedFoil)closeFoilEnds(pos,uv,indices,n,flip);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();
  // Weld the duplicated UV seam for lighting.
  const norm=g.attributes.normal,v=new T.Vector3(),w=new T.Vector3();
  for(let i=0;i<rows.length;i++){
    const k=i*(n+1);
    v.fromBufferAttribute(norm,k).add(w.fromBufferAttribute(norm,k+n)).normalize();
    norm.setXYZ(k,v.x,v.y,v.z);norm.setXYZ(k+n,v.x,v.y,v.z);
  }
  return g;
}

export function assembly(plane){
  const root=plane.group;
  const batches=[];
  function part(parent,name,x=0,y=0,z=0){
    const o=new T.Group();o.name=name;o.position.set(x,y,z);parent.add(o);batches.push(o);return o;
  }
  function bind(object,strength,cell,aeroSurface,airborneTier,extra={}){
    plane.breakawayParts.push({object,strength,cell,aeroSurface,airborne:airborneTier!=null,
      airborneTier,label:object.name.toUpperCase(),...extra});
    if(object.parent===root)plane.collisionParts.push(object);
    return object;
  }
  function mesh(parent,g,m,x=0,y=0,z=0){
    const o=new T.Mesh(g,m);o.position.set(x,y,z);parent.add(o);
    o.castShadow=o.receiveShadow=true;return o;
  }
  const box=(o,m,x,y,z,w,h,d)=>mesh(o,new T.BoxGeometry(w,h,d),m,x,y,z);
  function loft(o,m,rows,n=28){
    const g=rings(rows,n,([z,xr,yr,y=0],a)=>[xr*Math.cos(a),y+yr*Math.sin(a),z]);
    if(m.map?.userData.load){
      // Space joints by actual length, not by the number of profile samples
      // used to round the nose. Include the arc around rolled intake lips.
      const distance=[0];
      for(let i=1;i<rows.length;i++){
        const [z,w,h,y=0]=rows[i],[a,b,c,d=0]=rows[i-1];
        distance.push(distance[i-1]+Math.hypot(z-a,y-d,(w-b)*.707,(h-c)*.707));
      }
      const total=distance.at(-1)||1;
      for(let i=0;i<rows.length;i++)for(let j=0;j<=n;j++)
        g.attributes.uv.setY(i*(n+1)+j,distance[i]/total);
    }
    return mesh(o,g,m);
  }
  const tube=(o,m,r,z,length,y=0)=>mesh(o,new T.CylinderGeometry(r,r,length,32),m,0,y,z).rotateX(Math.PI/2);
  // A rounded leading edge and a thin trailing edge. Span sections can
  // change chord, thickness, sweep and dihedral independently.
  const foil=(o,m,sign,sections)=>mesh(o,rings(sections,18,([x,y,f,b,t],a)=>{
    const u=(1-Math.cos(a))*.5;
    return [sign*x,y+t*Math.sin(a)*(1.26-u),f+(b-f)*u];
  },sign<0,true),m);

  // Use the same span stations for the skin and the pin. The axis points
  // toward local +X even on the port wing so both flaps lower together.
  function hingedFoil(o,m,sign,sections){
    const [x,y,z]=sections[0],[end,rise,sweep]=sections[sections.length-1];
    o.hingeAxis=new T.Vector3(end-x,sign*(rise-y),sign*(sweep-z)).normalize();
    return foil(o,m,sign,sections);
  }

  function rod(o,m,a,b,r=.028){
    const from=new T.Vector3(...a),dir=new T.Vector3(...b).sub(from);
    const obj=mesh(o,new T.CylinderGeometry(r,r,dir.length(),8),m);
    obj.position.copy(from).addScaledVector(dir,.5);
    obj.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize());return obj;
  }
  function sphere(o,m,x,y,z,w,h,d){
    const obj=mesh(o,new T.SphereGeometry(1,20,12),m,x,y,z);obj.scale.set(w,h,d);return obj;
  }
  function finish(){
    // Combine fixed fittings locally. Hinges and breakaway roots stay independent.
    for(const parent of batches){
      const groups=new Map();
      for(const o of parent.children)if(o.isMesh){
        if(!groups.has(o.material))groups.set(o.material,[]);
        groups.get(o.material).push(o);
      }
      for(const [m,objects] of groups)if(objects.length>1){
        // Keep shared vertices on curved panels and fittings across the fleet.
        // Mixed batches (e.g. extruded fins) still require a uniform layout.
        const retain=objects.every(o=>o.geometry.index);
        const gs=objects.map(o=>{
          o.updateMatrix();o.removeFromParent();
          const g=!retain&&o.geometry.index?o.geometry.toNonIndexed():o.geometry;
          return g.applyMatrix4(o.matrix);
        });
        mesh(parent,mergeGeometries(gs),m);
      }
    }
  }
  // Reuse the actual upper skin, including its triangulation. Only copy
  // triangles under the badge so we don't submit another complete wing.
  function wingMark(skin,material,x,z,size){
    const g=skin.geometry,{position:p,normal:n}=g.attributes;
    const pos=[],norm=[],uv=[],index=[],used=new Map();
    const u=i=>.5+(p.getX(i)-x)/size,v=i=>.5-(p.getZ(i)-z)/size;
    for(let i=0;i<g.index.count;i+=3){
      const ids=g.index.array.subarray(i,i+3);
      if(ids.every(j=>u(j)<0)||ids.every(j=>u(j)>1)||
         ids.every(j=>v(j)<0)||ids.every(j=>v(j)>1))continue;
      const [a,b,c]=ids;
      if(n.getY(a)+n.getY(b)+n.getY(c)<=0)continue;
      for(const j of ids){
        if(!used.has(j)){
          used.set(j,pos.length/3);
          pos.push(p.getX(j),p.getY(j),p.getZ(j));
          norm.push(n.getX(j),n.getY(j),n.getZ(j));
          uv.push(u(j),v(j));
        }
        index.push(used.get(j));
      }
    }
    const badge=new T.BufferGeometry();
    badge.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    badge.setAttribute('normal',new T.Float32BufferAttribute(norm,3));
    badge.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    badge.setIndex(index);
    mesh(skin.parent,badge,material).castShadow=false;
  }
  return {part,bind,mesh,box,loft,tube,foil,hingedFoil,rod,sphere,finish,wingMark};
}

// One rotor mesh. The blade tips sweep back and pitch flattens outboard.
export function compressorGeometry(count,hub,tip){
  const pos=[],indices=[],pitch=2*Math.PI/count;
  for(let i=0;i<count;i++)for(let row=0;row<=3;row++){
    const t=row/3,r=hub+(tip-hub)*t;
    for(let j=-1;j<=1;j++){
      const a=pitch*(i+j*(.45-.06*t))+.29*t*t;
      const k=pos.length/3;
      pos.push(r*Math.cos(a),r*Math.sin(a),tip*(.048*j*(1.3-.67*t)+.019*j*j));
      if(row&&j>-1)indices.push(k-4,k-3,k-1,k-3,k,k-1);
    }
  }
  const rotor=new T.BufferGeometry();
  rotor.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  rotor.setIndex(indices);rotor.computeVertexNormals();
  return rotor;
}

// Local axle along X. Preserve contact radius and wheel-well clearance.
export function tyreGeometry(radius,width){
  const profile=[[.49,-.38],[.69,-.5],[.86,-.46],[.97,-.34],[1,-.16],
    [1,.16],[.97,.34],[.86,.46],[.69,.5],[.49,.38]];
  return new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(radius*r,width*y)),24);
}

// One live load vector per aircraft shared by all its panel materials.
// xyz = signed wing load, airflow buffet, engine pulse. w = slipstream.
export function updateSkin(signal,input,p,dt){
  if(p.crashed||input.flightMotion===0||!dt){signal.set(0,0,0,0);return;}
  const t=p.time||0,flow=T.MathUtils.smoothstep(p.airspeed||0,9,p.isJet?146:88);
  const power=p.throttle||0;
  const load=T.MathUtils.clamp((p.gLoad??1)-1,-2,3)/3;
  const buffet=(.12+.78*(p.stallMargin||0)+.38*Math.abs(load))*flow;
  signal.set(load*flow,buffet*(.66*Math.sin(16*t)+.34*Math.sin(25*t)),
    power*(.64*Math.sin(49*t)+.36*Math.sin(64*t)),flow);
}

export function paint(color,metalness=.28,roughness=.53,map=null){
  const m=new T.MeshStandardMaterial({color,metalness,roughness,map});
  if(!map)return m;
  m.bumpMap=map;m.bumpScale=.0024;
  // Use the panel grain already fetched by the base coat. The rougher
  // joints break up the glint without making the paint look chromed.
  const compile=m.onBeforeCompile;
  m.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.uniforms.uSheetLoad={value:map.userData.load};
    shader.fragmentShader='uniform vec4 uSheetLoad;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=clamp(roughnessFactor+.38*(.78-sampledDiffuseColor.g),.24,.82);`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        // Oil-canning stays pinned to the panel seams at every airspeed.
        vec2 bay=vMapUv*4.;
        bay.x+=.5*mod(floor(bay.y),2.);
        vec2 ripple=sin(bay*6.283185);
        // Keep both derivatives continuous across staggered rows.
        ripple*=.5-.5*cos(bay.yx*6.283185);
        float fade=1.-smoothstep(.15,.55,length(fwidth(vMapUv))*4.);
        float bend=.012+.004*uSheetLoad.w+.024*uSheetLoad.x+.017*uSheetLoad.y+.004*uSheetLoad.z;
        // Derive both axes from UVs so banking through vertical never flips the glint.
        vec3 px=cross(dFdy(-vViewPosition),normal),py=cross(normal,dFdx(-vViewPosition));
        vec2 du=dFdx(vMapUv),dv=dFdy(vMapUv);
        vec3 panelU=px*du.x+py*dv.x,panelV=px*du.y+py*dv.y;
        float scaleUV=max(max(length(panelU),length(panelV)),1e-8);
        normal=normalize(normal+fade*bend*(panelU*ripple.x+panelV*ripple.y)/scaleUV);`)
      .replace('#include <lights_fragment_maps>',`#include <lights_fragment_maps>
        #if defined(USE_ENVMAP) && defined(USE_FOG)
          vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
          float facing=max(0.,dot(ray,uCsSunDir));
          vec3 pt=(uCsViewInv*vec4(-vViewPosition,1.)).xyz;
          vec2 hit=pt.xz+ray.xz*max(30.,uCsBase-pt.y)/max(.15,ray.y);
          float cover=texture2D(uCsMap,uCsOrigin+hit*vec2(1.,-1.)/uCsTileM).r;
          float cloud=smoothstep(.22,.85,cover)*smoothstep(.0,.16,uCsStrength);
          vec3 light=mix(uAtmHazeAway,uAtmHazeToward,facing*facing);
          vec3 sky=light*(.56+1.42*cloud+1.85*exp(-abs(ray.y)*8.));
          vec3 reflected=mix(light*vec3(.18,.22,.16),sky,smoothstep(-.24,.22,ray.y));
          reflected+=uAtmGlow*(pow(facing,36.)*1.7+pow(facing,142.)*1.45)*uAtmSunPower;
          radiance=mix(radiance,reflected,.80-.49*material.roughness);
        #endif`);
  };
  m.customProgramCacheKey=()=>'satin-airframe-1';
  return m;
}

// Painted skin with staggered panel joints, fasteners and fine machining grain.
export function skin(){
  const c=document.createElement('canvas');c.width=c.height=512;
  const g=c.getContext('2d');
  let seed=384;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let y=0;y<512;y+=128)for(let x=-((y/128)%2)*64;x<512;x+=128){
    const v=231+Math.floor(rand()*13);
    g.fillStyle='rgb('+v+','+v+','+(v+2)+')';g.fillRect(x,y,128,128);
    g.strokeStyle='#1f2c3959';g.lineWidth=1.5;g.strokeRect(x,y,128,128);
    g.strokeStyle='#ffffff85';g.lineWidth=1;g.strokeRect(x+1.5,y+1.5,125,125);
    const bow=g.createLinearGradient(x,y,x+12,y+118);
    bow.addColorStop(0,'#1f262b14');bow.addColorStop(.14,'#fff6d61a');
    bow.addColorStop(.63,'#35404808');bow.addColorStop(1,'#1929380e');
    g.fillStyle=bow;g.fillRect(x+2,y+2,124,124);
    g.fillStyle='#1928337d';
    for(let i=5;i<128;i+=8){
      g.fillRect(x+4,y+i,1.8,1.8);g.fillRect(x+i,y+4,1.8,1.8);
    }
    if(rand()<.09&&x>=0&&x<448){
      g.strokeStyle='#2533449e';g.strokeRect(x+26,y+42,42,35);
      for(let j=0;j<4;j++)g.fillRect(x+34,y+50+j*5,25,2.4);
    }
  }
  const pixels=g.getImageData(0,0,512,512);
  for(let i=0;i<pixels.data.length;i+=4){
    const grain=(rand()-.5)*12+3*Math.sin((i>>11)*2.5);
    for(let j=0;j<3;j++)pixels.data[i+j]+=grain;
  }
  g.putImageData(pixels,0,0);
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;
  map.userData.load=new T.Vector4(0,0,0,0);
  map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(2,2);map.anisotropy=4;
  return map;
}

export function decal(draw){
  const c=document.createElement('canvas');c.width=c.height=512;
  const g=c.getContext('2d');g.textAlign='center';g.textBaseline='middle';
  draw(g);
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return new T.MeshStandardMaterial({map,alphaTest:.47,roughness:.7,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
}

export function insignia(){
  return decal(g=>{
    g.fillStyle='#17293e';g.fillRect(16,202,480,108);g.beginPath();g.arc(256,256,141,0,Math.PI*2);g.fill();
    g.fillStyle='#f7f1df';g.fillRect(29,215,87,82);g.fillRect(396,215,87,82);
    g.beginPath();
    for(let j=0;j<10;j++){
      const a=j*Math.PI/5-Math.PI/2,r=j%2?53:133;
      g.lineTo(256+r*Math.cos(a),256+r*Math.sin(a));
    }
    g.closePath();g.fill();
  });
}

// A hot annulus behind a cooler centerbody. Bake the vane shadows once
// so the two engines only need to animate intensity, not upload textures.
export function heatMap(){
  const c=document.createElement('canvas');c.width=c.height=256;
  const ctx=c.getContext('2d'),im=ctx.createImageData(256,256);
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
    const dx=x-127.5,dy=y-127.5,r=Math.hypot(dx,dy)/128,a=Math.atan2(dy,dx);
    const vane=.24+.76*(.5+.5*Math.cos(a*31+r*8))**.35;
    const heat=Math.exp(-((r-.656)**2)/.024)*(.9+.07*Math.sin(a*7)+.03*Math.sin(a*13))*vane;
    const i=4*(y*256+x);
    im.data[i]=255*Math.min(1,1.52*heat+.21*Math.exp(-((r-.8)**2)/.03));
    im.data[i+1]=163*heat**1.55;
    im.data[i+2]=58*heat**2;
    im.data[i+3]=255;
  }
  ctx.putImageData(im,0,0);
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;
  return map;
}
