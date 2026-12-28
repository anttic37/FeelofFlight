import * as THREE from 'three';
import { SURFACE_TINT } from './atmosphere.js';

// Wingtip vortex ribbons: camera-facing tapered triangle strips, additive.
// Intensity comes from G-load / near-stall AoA, so hard pulls draw the air.
// The vertex shader expands each history point ±width/2 along
// cross(viewDir, segDir) using the built-in cameraPosition uniform; segment
// directions are computed CPU-side into a 'dir' attribute every frame.

const N = 86, STEP = 1/50; // 1.7 seconds at every render rate

const VERT = `
attribute float side;
attribute float age;
attribute float intensity;
attribute vec3 dir;
varying float vAlpha,vSide,vFade,vPhase;
uniform float clock,spin,substep;
void main() {
  vec3 wp = position;
  vec3 perp = cross(cameraPosition - wp, dir);
  float pl = length(perp);
  perp = pl > 1e-4 ? perp / pl : vec3(0.0, 1.0, 0.0);
  vSide=side;
  // Advect structure with the air parcel, with opposite swirl at each tip.
  // The head moves every frame. All other samples belong to the fixed clock.
  float life=max(0.,age-substep);
  float born=clock-life*1.7;
  float phase=born*8.6+life*4.4+spin*1.94+sin(born*4.1);
  float breakup=smoothstep(.008,.22,life);
  float curl=born*19.7+spin*2.35+life*7.+.75*sin(born*7.9);
  vec3 lateral=cross(dir,vec3(0.,1.,0.));
  vec3 up=cross(lateral,dir);
  wp+=breakup*spin*((.17*sin(curl)+.28*sin(phase))*lateral+
    up*(.14*cos(curl)+.18*cos(phase*1.36)));
  float width=mix(.082,1.21,sqrt(life))*(.61+.56*intensity);
  width*=1.+breakup*(.24*cos(phase*2.)+.16*sin(phase*3.1));
  wp+=perp*(side*.5*width);
  vPhase=phase+.62*curl;
  vFade=breakup;
  vAlpha=intensity*pow(1.-life,1.76)*(.62+.16*sin(curl)+.12*sin(phase*1.8))
    *smoothstep(.85,3.8,distance(cameraPosition,wp));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

// THE COLOUR IS NOT A CONSTANT ANY MORE. It used to be a flat cool white baked into the
// shader, which is right at midday and wrong at every other hour — a vortex is condensed
// water, the same stuff as a cloud, so it takes the colour of whatever is lighting it. Flying
// into a sunset the whole sky went orange and two ice-white streaks stayed exactly as they
// were. uTint holds the shared SURFACE_TINT object by reference, so daynight writing it once
// reaches this without trails.js knowing daynight exists.
const FRAG = `
uniform vec3 uTint;
varying float vAlpha,vSide,vFade,vPhase;
void main() {
  float thread=abs(vSide+.31*vFade*sin(vPhase*2.7));
  float core=exp(-thread*thread*19.);
  float veil=(1.-smoothstep(.0,1.,abs(vSide)))*(.6+.17*cos(vPhase+vSide*4.));
  float holes=mix(1.,.28+.72*smoothstep(-.8,.58,sin(vPhase*1.63)+.4*cos(vPhase*3.1)),vFade);
  float filament=vFade*exp(-52.*pow(abs(vSide-.55*cos(vPhase*1.4)),2.));
  float feather=1.-smoothstep(.73,1.,abs(vSide));
  gl_FragColor=vec4(uTint*vec3(.87,.94,1.),vAlpha*holes*feather*(core*.32+veil*.57+filament*.19));
}`;

function getRibbonMat(spin) {
    return new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { spin:{value:spin},clock:{value:0},substep:{value:0},uTint: { value: SURFACE_TINT } },
      // Depth is off entirely. depthWrite must stay off or the ribbon occludes
      // ITSELF — a faint near segment writes depth and rejects the bright far
      // segments behind it, and the strip folds over itself constantly in a turn
      // (measured: trail coverage collapsed from 313k pixels to 3.3k). depthTest is
      // off because this draws in an overlay pass AFTER the cloud composite, which
      // runs against a buffer whose depth is stale; not testing is at least
      // deterministic. Cost: a hill directly between camera and ribbon will not hide
      // it, which is rare — the ribbon streams from the wingtips toward the camera.
      transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, // strip winding flips as the plane maneuvers
    });
}

class Ribbon {
  constructor(scene,spin) {
    this.centers = new Float32Array(N * 3); // world-space history, newest first
    this.intens = new Float32Array(N);
    const V = N * 2;
    const geo = new THREE.BufferGeometry();
    this.posA = new THREE.BufferAttribute(new Float32Array(V * 3), 3);
    this.dirA = new THREE.BufferAttribute(new Float32Array(V * 3), 3);
    this.intA = new THREE.BufferAttribute(new Float32Array(V), 1);
    const side = new Float32Array(V);
    const age = new Float32Array(V);
    for (let i = 0; i < N; i++) {
      side[i * 2] = 1;
      side[i * 2 + 1] = -1;
      age[i * 2] = age[i * 2 + 1] = i / (N - 1);
    }
    const idx = new Uint16Array((N - 1) * 6);
    for (let i = 0, k = 0; i < N - 1; i++) {
      const a = i * 2;
      idx[k++] = a; idx[k++] = a + 1; idx[k++] = a + 2;
      idx[k++] = a + 1; idx[k++] = a + 3; idx[k++] = a + 2;
    }
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setAttribute('position', this.posA);
    geo.setAttribute('dir', this.dirA);
    geo.setAttribute('intensity', this.intA);
    geo.setAttribute('side', new THREE.BufferAttribute(side, 1));
    geo.setAttribute('age', new THREE.BufferAttribute(age, 1));
    this.mesh = new THREE.Mesh(geo, getRibbonMat(spin));
    this.mesh.frustumCulled = false; // verts are world-space, bounds never updated
    this.mesh.renderOrder = 4;
    this.mesh.visible=false;
    this.mesh.material.forceSinglePass=true;
    this.phase=this.ttl=0;
    for(const a of [this.posA,this.dirA,this.intA])a.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
  }

  reset(p) {
    for (let i = 0; i < N; i++) {
      const ci = i * 3;
      this.centers[ci] = p.x;
      this.centers[ci + 1] = p.y;
      this.centers[ci + 2] = p.z;
      this.intens[i] = 0;
    }
    this.phase=this.ttl=0;
    this.mesh.visible=false;
  }

  push(p,val,dt,wind) {
    const c=this.centers,w=this.intens;
    this.mesh.material.uniforms.clock.value+=dt;
    if(dt>.25||(p.x-c[0])**2+(p.y-c[1])**2+(p.z-c[2])**2>2500)this.reset(p);
    if(val>.004){
      if(this.ttl<=0)this.reset(p);
      this.ttl=N*STEP;
    }else if((this.ttl-=dt)<=0){
      this.mesh.visible=false;
      return;
    }
    this.mesh.visible=true;
    // Index zero stays attached to the live wing. Commit every time boundary
    // crossed since the previous frame, including multiple samples on slow frames.
    const wx=(wind?.x||0)*.62,wz=(wind?.z||0)*.62;
    for(let i=3;i<c.length;i+=3){
      c[i]+=wx*dt;c[i+1]-=.72*dt;c[i+2]+=wz*dt;
    }
    this.phase+=Math.min(.25,dt);
    while(this.phase+1e-9>=STEP){
      this.phase-=STEP;
      const t=1-this.phase/dt;
      c.copyWithin(6,3,(N-1)*3);
      w.copyWithin(2,1,N-1);
      c[3]=c[0]+(p.x-c[0])*t+wx*this.phase;
      c[4]=c[1]+(p.y-c[1])*t-.72*this.phase;
      c[5]=c[2]+(p.z-c[2])*t+wz*this.phase;
      w[1]=w[0]+(val-w[0])*t;
    }
    this.mesh.material.uniforms.substep.value=(STEP-this.phase)/((N-1)*STEP);
    c[0]=p.x;c[1]=p.y;c[2]=p.z;w[0]=val;
    const pos = this.posA.array, dir = this.dirA.array, inten = this.intA.array;
    let dx = 0, dy = 0, dz = 1; // carried into degenerate (stationary) segments
    for (let i = 0; i < N; i++) {
      const ci = i * 3, vi = i * 6;
      const j = i < N - 1 ? ci + 3 : ci;
      const a = i ? ci-3 : ci;
      const ex = c[a] - c[j], ey = c[a+1] - c[j+1], ez = c[a+2] - c[j+2];
      const len = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (len > 1e-5) { dx = ex / len; dy = ey / len; dz = ez / len; }
      pos[vi] = pos[vi + 3] = c[ci];
      pos[vi + 1] = pos[vi + 4] = c[ci + 1];
      pos[vi + 2] = pos[vi + 5] = c[ci + 2];
      dir[vi] = dir[vi + 3] = dx;
      dir[vi + 1] = dir[vi + 4] = dy;
      dir[vi + 2] = dir[vi + 5] = dz;
      inten[i * 2] = inten[i * 2 + 1] = w[i];
    }
    this.posA.needsUpdate = true;
    this.dirA.needsUpdate = true;
    this.intA.needsUpdate = true;
  }
}

export class WingTrails {
  constructor(scene, tipL, tipR) {
    this.tipL = tipL;
    this.tipR = tipR;
    this.l = new Ribbon(scene,-1);
    this.r = new Ribbon(scene,1);
    this.smoothed = 0;
    this.crashStrength = 0;
    this.wasCrashed = false;
    this._p = new THREE.Vector3();
  }

  reset() {
    this.l.mesh.material.uniforms.clock.value=this.r.mesh.material.uniforms.clock.value=0;
    this.l.reset(this.tipL.getWorldPosition(this._p));
    this.r.reset(this.tipR.getWorldPosition(this._p));
    this.smoothed = 0;
    this.crashStrength = 0;
    this.wasCrashed = false;
  }

  update(dt, phys) {
    if(dt<=0)return;
    if(phys.crashed){
      if(!this.wasCrashed)this.crashStrength=this.smoothed;
      this.wasCrashed=true;
      for(const [tip,ribbon] of [[this.tipL,this.l],[this.tipR,this.r]]){
        const body=tip.crashBody,speed=body?body.vel.length():phys.speed;
        const fade=Math.exp(-Math.max(0,phys.wreckAge||0)/.53);
        // Let existing condensation dissipate. A tumbling tip can only shed
        // a short new thread while clear of the surface.
        tip.getWorldPosition(this._p);
        let strength=0;
        if(!body?.asleep && speed>12 && fade>.01){
          const gap=this._p.y-Math.max(0,phys.surfaceAt(this._p.x,this._p.z).h);
          strength=Math.max(body?.28:0,this.crashStrength)*THREE.MathUtils.smoothstep(speed,12,52)
            *THREE.MathUtils.smoothstep(gap,.35,3.8)*fade;
        }
        ribbon.push(this._p,strength,dt,phys.wind);
      }
      return;
    }
    this.wasCrashed=false;
    const speed=phys.airspeed||phys.speed;
    const pressure=THREE.MathUtils.smoothstep(speed,25,61);
    const load=Math.abs(phys.gLoad);
    const angle=Math.abs(phys.aoa);
    const vortices=THREE.MathUtils.smoothstep(load,1.17,2.7);
    const highAlpha=THREE.MathUtils.smoothstep(angle,.115,.268);
    const target=phys.grounded||phys.isX15&&phys.pos.y>9500?0:pressure*Math.max(vortices,highAlpha*.89,phys.stalled?.76:0);
    this.smoothed+=(target-this.smoothed)*(1-Math.exp(-dt*(target>this.smoothed?12:5.7)));
    const bias=THREE.MathUtils.clamp((phys.angVel?.z||0)*.24,-.36,.36);
    for(const [tip,ribbon] of [[this.tipL,this.l],[this.tipR,this.r]]){
      const body=tip.crashBody;
      const side=ribbon===this.l?-1:1;
      const clock=ribbon.mesh.material.uniforms.clock.value+dt;
      const pulses=.93+.085*Math.sin(7.46*clock+side*1.2)+.066*Math.cos(13.45*clock+side*3.7);
      const attached=side<0?phys.surfaces.wingPort:phys.surfaces.wingStarboard;
      const strength=body?(body.asleep?0:.55*THREE.MathUtils.smoothstep(body.vel.length(),8,45)*Math.exp(-body.age/1.1))
        :attached?Math.min(1,this.smoothed*pulses*(1-side*bias)):0;
      ribbon.push(tip.getWorldPosition(this._p),strength,dt,phys.wind);
    }
  }
}
