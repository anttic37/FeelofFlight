import * as T from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {ATMO} from './atmosphere.js';

// Same optics on the volumetric and plain Three paths. Composite in the
// existing final pass, before ACES. The HUD is drawn separately.
export const optics=/* glsl */`
uniform highp sampler2D filmDepth;
uniform sampler2D exposureMap;
uniform sampler2D cloudVeil;
uniform vec4 flashView;
uniform vec2 flashRay;
uniform mat4 previousClip;
uniform vec4 filmParams; // near, far, shutter, sun power
uniform vec4 subject; // projected centre, radius, eye distance
uniform vec4 scatter; // sun UV, forward scatter, cloud map available
uniform vec2 pixel;
uniform vec4 exhaustA;
uniform vec4 exhaustB; // nozzle position and projected wake vector
uniform vec4 exhaustData; // width, power, time, depth
float plume(vec4 ray,vec2 p,vec2 aspect){
  vec2 rel=(p-ray.xy)*aspect,dir=ray.zw*aspect;
  float t=clamp(dot(rel,dir)/max(.000001,dot(dir,dir)),0.,1.);
  vec2 delta=rel-dir*t;
  float width=exhaustData.x*(.47+1.6*t);
  return (1.-smoothstep(0.,width*width,dot(delta,delta)))*(1.-t*t);
}
void mainImage(const in vec4 inputColor,const in vec2 uv,out vec4 outputColor){
  vec2 r=uv*2.-1.;
  float edge=smoothstep(.15,2.,dot(r,r));
  vec2 p=uv-r*edge*.0027;
  vec3 original=texture2D(inputBuffer,uv).rgb;
  vec3 base=texture2D(inputBuffer,p).rgb;
  vec2 spread=r*pixel*.58*edge;
  vec3 outer=texture2D(inputBuffer,p+spread).rgb;
  vec3 inner=texture2D(inputBuffer,p-spread).rgb;
  vec3 color=mix(base,vec3(outer.r,.5*(inner.g+outer.g),inner.b),.68);
  float z=texture2D(filmDepth,p).r;
  float metres=filmParams.x/(1.-z+z*filmParams.x/filmParams.y);
  float day=filmParams.w;
  vec2 aspect=vec2(pixel.y/pixel.x,1.);
  if(exhaustData.y>.01 && metres>exhaustData.w){
    float heat=max(plume(exhaustA,p,aspect),plume(exhaustB,p,aspect))*exhaustData.y;
    if(heat>.004){
      float t=exhaustData.z;
      vec2 m=p*aspect*337.;
      vec2 wave=sin(m.xy+vec2(13.,-11.)*t+1.8*sin(m.yx*.57+t*7.));
      wave+=.56*cos(m.yx*2.9+t*16.+sin(m.xy*1.17));
      color=mix(color,texture2D(inputBuffer,p+pixel*wave*2.45*heat).rgb,.88);
    }
  }
  // Reproject static scenery. Near the followed subject, reject samples
  // at its depth too, so no wing or line leaves a coloured streak.
  float radius=length((p-subject.xy)*aspect);
  float mask=1.-smoothstep(subject.z,subject.z*1.16+.001,radius);
  float farSide=subject.w;
  float subjectDepth=(1.-filmParams.x/max(filmParams.x,farSide))/(1.-filmParams.x/filmParams.y);
  float protect=mask*(1.-smoothstep(farSide,farSide*1.1+.05,metres));
  vec4 past=previousClip*vec4(p*2.-1.,z*2.-1.,1.);
  vec2 travel=(past.xy/max(.01,past.w)*.5+.5-p)*filmParams.z*(1.-protect);
  float n=length(travel/pixel);
  if(n>.7 && past.w>0.){
    vec2 stepUV=travel*(.2*min(1.,9./n));
    vec3 sum=color*2.;
    float weight=2.;
    for(int i=1;i<=4;i++){
      vec2 q=p+stepUV*float(i);
      if(mask>.001 && texture2D(filmDepth,q).r<=subjectDepth)continue;
      sum+=texture2D(inputBuffer,q).rgb;
      weight+=1.;
    }
    color=mix(color,sum/weight,.9*smoothstep(.7,2.4,n));
  }
  vec3 rgb=max(vec3(0.),color+inputColor.rgb-original);
  float distanceFade=smoothstep(530.,7700.,metres)*(1.-smoothstep(.99998,1.,z))
    * (1.-smoothstep(12000.,20800.,metres));
  float forwardGlow=scatter.z*exp(-5.*length((p-scatter.xy)*aspect));
  vec3 veil=mix(vec3(.22,.34,.49),vec3(.69,.61,.48),forwardGlow);
  rgb=mix(rgb,veil,day*distanceFade*.115);
  if(scatter.w>.5 && forwardGlow>.015 && metres>120.){
    float cloud=texture2D(cloudVeil,p).a;
    rgb+=vec3(1.,.88,.69)*cloud*(1.-cloud)*forwardGlow*.37*day;
  }
  const vec3 luma=vec3(.2126,.7152,.0722);
  float y=dot(rgb,luma);
  float green=smoothstep(.015,.14,(rgb.g-max(rgb.r,rgb.b))/(y+.04));
  rgb=mix(rgb,vec3(y),day*(.068+.151*green));
  float shadow=1.-smoothstep(.035,.26,y);
  float sunlit=smoothstep(.22,.85,y);
  rgb*=1.+day*(vec3(-.049,.005,.081)*shadow+vec3(.033,.014,-.023)*sunlit);
  float curve=.792+.274*smoothstep(.053,.42,y)+.142*(1.-smoothstep(.0,.052,y));
  rgb*=texture2D(exposureMap,vec2(.5)).r*mix(1.,curve,day)*(1.-.088*edge);
  float excess=max(0.,dot(rgb,luma)-.74);
  rgb*=1.-day*(.36*excess/(excess+1.45));
  // Light the reconstructed landscape, including objects behind the camera's
  // subject. Sky and distant cloud light are a broad directional afterglow.
  if(flashView.w>.0001){
    vec3 ray=vec3((p*2.-1.)*flashRay,-1.);
    vec3 here=ray*metres;
    vec3 delta=flashView.xyz-here;
    // OutputPass also compiles as GLSL ES 1.00 without derivatives.
    vec2 depths=vec2(texture2D(filmDepth,p+vec2(pixel.x,0.)).r,texture2D(filmDepth,p+vec2(0.,pixel.y)).r);
    vec2 diff=filmParams.x/(1.-depths+depths*filmParams.x/filmParams.y)-metres;
    vec2 spacing=2.*pixel*flashRay*metres;
    vec3 normal=cross(ray*diff.x+vec3(spacing.x,0.,0.),ray*diff.y+vec3(0.,spacing.y,0.));
    normal*=inversesqrt(max(1.e-20,dot(normal,normal)));
    float facingLight=max(0.,dot(normal,delta)/max(1.,length(delta)));
    float localLight=(.27+1.6*facingLight)/(1.+dot(delta,delta)*.00000056);
    float facingEye=max(0.,dot(normalize(ray),flashView.xyz)/max(1.,length(flashView.xyz)));
    float halo=facingEye*facingEye;
    float air=(.062+.22*halo+.86*pow(halo,12.))/(1.+dot(flashView.xyz,flashView.xyz)*.000000067);
    float bounce=localLight*(1.-smoothstep(.999999,1.,z));
    vec3 light=mix(vec3(1.,.43,.17),vec3(1.,.91,.73),smoothstep(.12,1.,flashView.w));
    rgb+=light*flashView.w*(air*(.34+.66*smoothstep(0.,500.,metres))+bounce*(.43+.75*sqrt(max(rgb,vec3(0.)))));
  }
  outputColor=vec4(rgb,inputColor.a);
}`;

// Two 1x1 targets, no synchronous CPU readback. Log metering excludes
// extreme glints and adapts more slowly when leaving the bright sky.
export function makeLens(){
  const target=()=>new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false});
  let front=target(),back=target(),last=0,lastShot;
  const meter=new T.ShaderMaterial({
    depthTest:false,depthWrite:false,
    uniforms:{image:{value:null},history:{value:null},adapt:{value:new T.Vector3()}},
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`
      uniform sampler2D image,history;
      uniform vec3 adapt;
      void main(){
        float mean=0.;
        for(int i=0;i<9;i++)for(int j=0;j<7;j++){
          vec2 uv=(vec2(float(i),float(j))+.5)/vec2(9.,7.);
          vec3 c=texture2D(image,uv).rgb;
          mean+=log2(clamp(dot(c,vec3(.2126,.7152,.0722)),.035,1.8));
        }
        float goal=1.+adapt.y*clamp((log2(.27)-mean/63.)*.105-adapt.z,-.24,.19);
        float old=texture2D(history,vec2(.5)).r;
        float gain=1.-exp(-adapt.x*(goal<old?2.45:1.55));
        gl_FragColor=vec4(vec3(adapt.x>1.?goal:mix(old,goal,gain)),1.);
      }`
  });
  const quad=new FullScreenQuad(meter);
  const u={flashView:{value:new T.Vector4(0,0,0,0)},flashRay:{value:new T.Vector2()},filmDepth:{value:null},exposureMap:{value:null},cloudVeil:{value:null},
    exhaustA:{value:new T.Vector4()},exhaustB:{value:new T.Vector4()},exhaustData:{value:new T.Vector4(0,0,0,0)},
    previousClip:{value:new T.Matrix4()},filmParams:{value:new T.Vector4()},
    subject:{value:new T.Vector4()},scatter:{value:new T.Vector4()},pixel:{value:new T.Vector2()}};
  const prev=new T.Matrix4(),rotation=new T.Quaternion(),location=new T.Vector3();
  const v=new T.Vector3(),forward=new T.Vector3();
  function frame(camera,sun,depth,overlay){
    const data=camera.userData;
    const age=data.wave?.age;
    u.flashView.value.w=0;
    if(age>=0&&age<3){
      const proj=camera.projectionMatrix.elements;
      u.flashRay.value.set(1/proj[0],1/proj[5]);
      v.copy(data.wave.center);v.y+=90;
      v.applyMatrix4(camera.matrixWorldInverse);
      const pulse=T.MathUtils.smoothstep(age,0,.065)*Math.exp(-2.7*Math.max(0,age-.12));
      u.flashView.value.set(v.x,v.y,v.z,pulse*(data.dimFlash?.1:1.55));
    }
    u.exhaustData.value.y=0;
    if(data.heat){
      u.exhaustA.value.copy(data.heat.left);
      u.exhaustB.value.copy(data.heat.right);
      u.exhaustData.value.copy(data.heat.params);
    }
    const now=performance.now(),dt=(now-last)*.001;
    const cut=!last||lastShot!==data.shot||dt>.15||rotation.angleTo(camera.quaternion)>.24||
      location.distanceToSquared(camera.position)>30**2;
    const shutter=cut||!data.moving?0:Math.min(.62,.0065/Math.max(.004,dt));
    u.previousClip.value.copy(prev).multiply(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
    prev.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    rotation.copy(camera.quaternion);
    location.copy(camera.position);
    const day=ATMO.uAtmSunPower.value;
    u.filmParams.value.set(camera.near,camera.far,shutter,day);
    u.filmDepth.value=depth;
    u.cloudVeil.value=overlay||depth;
    const facing=camera.getWorldDirection(forward).dot(sun);
    const glare=T.MathUtils.smoothstep(facing,.45,.98);
    v.copy(sun).add(camera.position).project(camera);
    u.scatter.value.set(facing>.1?v.x*.5+.5:0,facing>.1?v.y*.5+.5:0,glare,overlay?1:0);
    const size=data.radius;
    v.copy(data.focus).applyMatrix4(camera.matrixWorldInverse);
    const d=-v.z;
    v.applyMatrix4(camera.projectionMatrix);
    if(d<=size||data.helmet)u.subject.value.set(.5,.5,4,size*1.6);
    else u.subject.value.set(v.x*.5+.5,v.y*.5+.5,.57*size*camera.projectionMatrix.elements[5]/(d-size*.55),d+size);
    meter.uniforms.adapt.value.set(last?Math.min(.1,dt):2,day,.06*glare);
    last=now;lastShot=data.shot;
    data.capture=shutter;
  }
  function measure(renderer,input){
    const previous=renderer.getRenderTarget();
    meter.uniforms.image.value=input.texture;
    meter.uniforms.history.value=back.texture;
    renderer.setRenderTarget(front);
    quad.render(renderer);
    renderer.setRenderTarget(previous);
    u.exposureMap.value=front.texture;
    u.pixel.value.set(1/input.width,1/input.height);
    const tmp=front;front=back;back=tmp;
  }
  function dispose(){quad.dispose();meter.dispose();front.dispose();back.dispose();}
  return {u,frame,measure,dispose};
}

// Plain renderer uses Three's OutputPass, which already owns the tone map.
export function attachLens(output,camera,sun){
  const film=makeLens(),material=output.material;
  Object.assign(output.uniforms,film.u);
  material.fragmentShader=material.fragmentShader
    .replace('void main()',optics.replaceAll('inputBuffer','tDiffuse')+'\nvoid main()')
    .replace('gl_FragColor = texture2D( tDiffuse, vUv );',
      'mainImage(texture2D(tDiffuse,vUv),vUv,gl_FragColor);');
  const render=output.render.bind(output),dispose=output.dispose.bind(output);
  output.render=(renderer,write,read)=>{
    film.frame(camera,sun,read.depthTexture,null);
    film.measure(renderer,read);
    render(renderer,write,read);
  };
  output.dispose=()=>{film.dispose();dispose();};
  return output;
}
