// Web Audio synth: engine (detuned saws through a lowpass) + wind (filtered noise).
// Pitch and volume track throttle and airspeed; wind pulses during stall buffet.
// The looped noise buffer also feeds ground-roll rumble and brake-squeal paths.

// Camera-space listener: nearby panels matter, distant clatter fades away.
export function impactLevel(hit, listener) {
  const distance = Math.hypot(hit.pos.x-listener.x, hit.pos.y-listener.y, hit.pos.z-listener.z);
  const range = Math.max(0, 1-distance/220);
  const attenuation = range*range/(1+(distance/24)**2);
  const weight = Math.min(1, Math.sqrt(Math.max(0,hit.mass ?? 40)/40));
  return Math.min(1,Math.max(0,(hit.mag-1.8)/4.2))*weight*attenuation;
}

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.braking = false;
    this.time = 0;
    this.nextImpact = -Infinity;
    this.nextThunder = 0;
    this.impactVoices = new Set();
  }

  init() {
    if (this.ctx) return;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.35;
    if(this.isB52||this.isHarrier||this.isX15){
      // Catch overlapping reflected wash, nozzle transients and impacts.
      const limiter=ctx.createDynamicsCompressor();
      limiter.threshold.value=-7;limiter.knee.value=6;limiter.ratio.value=12;
      limiter.attack.value=.003;limiter.release.value=.15;
      this.master.connect(limiter).connect(ctx.destination);
    }else this.master.connect(ctx.destination);

    // engine
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 600;
    this.engFilter.connect(this.engGain);
    this.engGain.connect(this.master);
    this.oscs = [];
    if(this.engines)this.radials=this.engines.map(e=>{
      const tone=ctx.createOscillator(),gain=ctx.createGain(),pan=ctx.createStereoPanner();
      pan.pan.value=e.s*(e.inner ? .27 : .62);
      tone.type=e.inner?'triangle':'sawtooth';
      gain.gain.value=0;
      tone.connect(gain).connect(pan).connect(this.engFilter);
      tone.start();
      return {e,tone,gain};
    });
    for (const detune of this.isJet||this.engines?[]:this.isHeli?[0]:[-7, 6]) {
      const o = ctx.createOscillator();
      o.type = this.isFlyer ? 'triangle' : 'sawtooth';
      o.frequency.value = 80;
      o.detune.value = detune;
      o.connect(this.engFilter);
      o.start();
      this.oscs.push(o);
    }

    if(this.isHeli){
      // A blade passage twice per revolution: modulate a low harmonic
      // and filtered air noise at audio rate so the beat survives low fps.
      const beat=ctx.createOscillator(),depth=ctx.createGain(),chop=ctx.createGain();
      // Several in-phase harmonics give each blade pass a short pulse
      // followed by a quiet interval. Keep the engine note independent.
      beat.setPeriodicWave(ctx.createPeriodicWave(
        new Float32Array([0,1,.65,.36,.15,.07]),new Float32Array(6)));
      beat.frequency.value=590/30;
      depth.gain.value=.86;chop.gain.value=1;
      beat.connect(depth).connect(chop.gain);
      const bass=ctx.createOscillator(),filter=ctx.createBiquadFilter();
      bass.type='triangle';bass.frequency.value=59;
      filter.type='bandpass';filter.frequency.value=360;filter.Q.value=1.2;
      bass.connect(chop);filter.connect(chop);chop.connect(this.engGain);
      bass.start();beat.start();
      const tail=ctx.createOscillator(),tailLevel=ctx.createGain();
      tail.type='triangle';tail.frequency.value=2670/30;
      tailLevel.gain.value=.12;tail.connect(tailLevel).connect(this.engGain);tail.start();
      this.blades={beat,bass,filter,depth,tail,tailLevel};
    }

    // wind: looped noise buffer through a bandpass
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    if(this.blades){
      const air=ctx.createBufferSource();
      air.buffer=buf;air.loop=true;air.connect(this.blades.filter);air.start();
    }
    if(this.isJet){
      // Independent, continuously running voices. Each side follows the
      // corresponding animated fan, including its rundown after separation.
      this.jetVoices=this.turbines.map(side=>{
        const pan=ctx.createStereoPanner(),gain=ctx.createGain();
        pan.pan.value=side.s*.36;gain.gain.value=0;
        gain.connect(pan).connect(this.master);
        const air=ctx.createBufferSource(),roar=ctx.createBiquadFilter();
        air.buffer=buf;air.loop=true;
        roar.type='lowpass';roar.Q.value=1.6;
        air.connect(roar).connect(gain);air.start(0,this.isB52?.39*(side.s+2):side.s<0 ? .21 : 1.04);
        const fan=ctx.createOscillator(),hum=ctx.createOscillator();
        const whistle=ctx.createGain(),bass=ctx.createGain();
        whistle.gain.value=.052;bass.gain.value=.074;
        fan.connect(whistle).connect(gain);hum.connect(bass).connect(gain);
        hum.type='triangle';fan.start();hum.start();
        // A second, higher band opens during spool changes. The two
        // turbines beat against each other even at constant throttle.
        const rush=ctx.createBiquadFilter(),breath=ctx.createGain();
        rush.type='bandpass';rush.Q.value=.72;breath.gain.value=0;
        air.connect(rush).connect(breath).connect(gain);
        // Two slightly different compressor tones per B-52 pylon.
        let twin;
        if(this.isB52){
          twin=ctx.createOscillator();twin.connect(whistle);twin.start();
        }
        return {side,fan,twin,hum,air,roar,gain,rush,breath,bass,whistle};
      });
      if(this.isHarrier){
        // One Pegasus core. Spread the bypass rush left/right, with a
        // low reflected jet rumble which swells near the landing surface.
        const voice=this.jetVoices[0];
        const layer=(filterType,pan,offset)=>{
          const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter();
          const gain=ctx.createGain(),panner=ctx.createStereoPanner();
          panner.pan.value=pan;filter.type=filterType;filter.Q.value=1.35;
          src.buffer=buf;src.loop=true;gain.gain.value=0;
          src.connect(filter).connect(gain).connect(panner).connect(voice.gain);
          src.start(0,offset);
          return {filter,gain,src};
        };
        this.pegasus=[layer('lowpass',0,.19),layer('bandpass',-.85,.48),layer('bandpass',.85,.85)];
        voice.fan.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(6),new Float32Array([0,1,.34,.15,.07,.025])));
      }else if(!this.isX15)this.initBurst();
    }else if(this.isMustang)this.initBurst();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.55;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    src.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);

    // ground-roll rumble: second path off the same noise source
    this.rumbleFilter = ctx.createBiquadFilter();
    this.rumbleFilter.type = 'lowpass';
    this.rumbleFilter.frequency.value = 140;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    src.connect(this.rumbleFilter);
    this.rumbleFilter.connect(this.rumbleGain);
    this.rumbleGain.connect(this.master);

    // airframe creak: very low slow-attack groan off the same noise, under g-load
    this.creakFilter = ctx.createBiquadFilter();
    this.creakFilter.type = 'lowpass';
    this.creakFilter.frequency.value = 90;
    this.creakFilter.Q.value = 4;
    this.creakGain = ctx.createGain();
    this.creakGain.gain.value = 0;
    src.connect(this.creakFilter);
    this.creakFilter.connect(this.creakGain);
    this.creakGain.connect(this.master);
    this._creakPrev = 0;

    // pre-stall burble: separated air off the wing root thumping the tail —
    // a low, ragged rush that rides in over the last few degrees before the
    // break. Same noise source, its own lowpass so it sits under the wind.
    this.burbleFilter = ctx.createBiquadFilter();
    this.burbleFilter.type = 'lowpass';
    this.burbleFilter.frequency.value = 320;
    this.burbleFilter.Q.value = 1.6;
    this.burbleGain = ctx.createGain();
    this.burbleGain.gain.value = 0;
    src.connect(this.burbleFilter);
    this.burbleFilter.connect(this.burbleGain);
    this.burbleGain.connect(this.master);

    // stall horn: the reed warner every light aircraft has. Square wave through
    // a gentle lowpass so it reads as a cheap buzzer, not a synth tone.
    this.hornOsc = ctx.createOscillator();
    this.hornOsc.type = 'square';
    this.hornOsc.frequency.value = 840;
    this.hornFilter = ctx.createBiquadFilter();
    this.hornFilter.type = 'lowpass';
    this.hornFilter.frequency.value = 2400;
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    this.hornOsc.connect(this.hornFilter);
    this.hornFilter.connect(this.hornGain);
    this.hornGain.connect(this.master);
    this.hornOsc.start();

    // brake squeal: narrow bandpass path, driven only via setBrake()
    this.squealFilter = ctx.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.frequency.value = 2300;
    this.squealFilter.Q.value = 14;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    src.connect(this.squealFilter);
    this.squealFilter.connect(this.squealGain);
    this.squealGain.connect(this.master);

    src.start();
  }

  // Reuse a single filtered noise channel, without queuing a voice per contact.
  surfacePop(type,distance){
    const ctx=this.ctx;
    if(!ctx||this.muted||distance>480||ctx.currentTime<(this.popNext||0))return;
    const t=ctx.currentTime;
    if(!this.pop){
      const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
      src.buffer=this.noiseBuf;src.loop=true;filter.type='bandpass';filter.Q.value=.82;
      gain.gain.value=0;src.connect(filter).connect(gain).connect(this.master);src.start();
      this.pop={filter,gain};
    }
    const {gain,filter}=this.pop;
    const hard=type==='runway',water=type==='water';
    filter.frequency.setTargetAtTime(hard?1900:water?940:410,t,.008);
    gain.gain.cancelScheduledValues(t);gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(.48*(1-distance/480)**2,t+.009);
    gain.gain.exponentialRampToValueAtTime(.0001,t+(water ? .34 : .21));
    this.popNext=t+.13;
  }

  // Three voices, allocated once. Fast irregular chatter and a low growl
  // share an envelope. The filtered air layer decays more slowly.
  initBurst(){
    const ctx=this.ctx,rate=ctx.sampleRate;
    const buffer=ctx.createBuffer(1,rate*2,rate);
    const data=buffer.getChannelData(0);
    let rough=0,low=0;
    for(let i=0;i<data.length;i++){
      const a=i*Math.PI/rate;
      if(this.isMustang){
        // A tight, staggered rattle rather than the A-10's continuous growl.
        const u=(i/rate*18)%1,attack=Math.exp(-u*6);
        const grit=Math.random()*2-1;
        rough+=.18*(grit-rough);
        data[i]=Math.tanh(attack*(1.9*grit+Math.sin(52*u+5*(1-attack)))+
          rough*(.7+1.5*Math.exp(-Math.abs(u-.43)*12)))*Math.min(1,i/50,(data.length-1-i)/50);
        continue;
      }
      const phase=84*a+.72*Math.sin(a*7)+.33*Math.sin(a*15);
      const bite=(1-Math.cos(phase))**3*.125;
      const grain=Math.random()*2-1;
      rough+=.32*(grain-rough);low+=.041*(rough-low);
      const body=.39*Math.sin(phase*2+.6*Math.sin(phase))+.22*Math.sin(phase*3)
        +.19*Math.sin(phase*5+.42*Math.sin(3*a));
      const sound=body*(.48+bite)+low*1.6+(.15+1.4*bite)*rough+.19*grain*bite;
      data[i]=Math.tanh(1.6*sound)*Math.min(1,i/96,(data.length-1-i)/96);
    }
    const loop=(buf,type,hz)=>{
      const voice=ctx.createBufferSource(),gain=ctx.createGain(),filter=ctx.createBiquadFilter();
      voice.buffer=buf;voice.loop=true;gain.gain.value=0;filter.type=type;filter.frequency.value=hz;
      voice.connect(filter).connect(gain).connect(this.master);voice.start();
      return {rate:voice.playbackRate,gain:gain.gain};
    };
    this.burst=loop(buffer,'lowpass',5600);
    this.tail=loop(this.noiseBuf,'lowpass',590);
    const thump=ctx.createOscillator(),level=ctx.createGain();
    level.gain.value=0;thump.connect(level).connect(this.master);thump.start();
    this.punch={hz:thump.frequency,gain:level.gain};
  }

  pulseTone(enabled,cut=true) {
    if(!this.burst)return;
    const on=enabled&&!this.muted;
    if(on===!!this.pulseOn&&!(cut&&this.ringing))return;
    this.pulseOn=on;
    this.ringing=!on&&!cut;
    const t=this.ctx.currentTime;
    const set=(param,value,tau)=>{
      if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(t);
      else{
        const valueNow=param.value;
        param.cancelScheduledValues(t);
        param.setValueAtTime(valueNow,t);
      }
      param.setTargetAtTime(value,t,tau);
    };
    set(this.burst.rate,on?(this.isMustang?1:1.06):.68,on ? .063:.087);
    set(this.burst.gain,on ? .81:0,on ? .007:cut ? .006:.041);
    set(this.tail.gain,on ? (this.isMustang?.28:.69):0,on ? .044:cut ? .006:.134);
    set(this.punch.gain,on ? .52:0,.005);
    if(on){
      set(this.punch.hz,172,.002);
      this.punch.hz.setTargetAtTime(54,t+.008,.026);
      this.punch.gain.setTargetAtTime(0,t+.017,.044);
    }
  }

  setBrake(on) {
    this.braking = !!on;
  }

  cue(kind,distance=0,strength=1){
    const ctx=this.ctx;
    const nuclear=kind==='nuclear',heavy=kind==='thunder'||nuclear;
    if(!ctx||this.muted||distance>(nuclear?24000:heavy?5600:1500))return;
    if(heavy){
      // A dense string of hits shares a rumbling tail. Limit overlapping
      // voices when several impacts arrive in the same audio frame.
      if(!nuclear&&ctx.currentTime<this.nextThunder)return;
      this.nextThunder=ctx.currentTime+.12;
    }
    const [duration,hz,cut,gain,body]={
      eject:[.54,131,5400,.85,.39],release:[.23,308,3800,.34,.12],hatch:[.46,155,1210,.41,.19],
      booster:[.39,76,2750,.64,.26],rail:[.18,205,4700,.48,.29],
      squib:[.14,270,9200,.71,.18],charge:[.74,93,3900,1.06,.61],
      exit:[.39,186,3100,.41,.13],silk:[.29,186,5700,.54,.12],
      rip:[.48,370,8500,.99,.24],pilotChute:[.31,243,7600,.27,.03],canopy:[1.05,87,2850,.85,.27],
      land:[.34,97,830,.47,.29],splash:[1.21,76,2900,.74,.18],
      drop:[.26,237,1350,.29,.12],boom:[1.72,119,1200,1.27,.62],
      nuclear:[9,122,4600,1.63,.88],
      thunder:[2.65,89+Math.random()*18,2400,1.18,.49]
    }[kind];
    const t=ctx.currentTime,level=strength/(1+distance/(nuclear?7000:heavy?630:204));
    const src=ctx.createBufferSource(),tone=ctx.createOscillator(),filter=ctx.createBiquadFilter();
    src.buffer=this.noiseBuf;
    if(heavy)src.loop=true;
    filter.type='lowpass';filter.frequency.setValueAtTime(heavy?Math.max(390,cut/(1+distance/500)):cut,t);
    if(nuclear){
      filter.frequency.exponentialRampToValueAtTime(230,t+.24);
      filter.frequency.exponentialRampToValueAtTime(680,t+1.1);
    }else if(heavy)filter.frequency.exponentialRampToValueAtTime(280,t+.15);
    filter.frequency.exponentialRampToValueAtTime(heavy?65:cut*.15,t+duration);
    tone.frequency.setValueAtTime(hz,t);
    if(heavy)tone.frequency.exponentialRampToValueAtTime(47,t+.125);
    tone.frequency.exponentialRampToValueAtTime(33,t+duration*.42);
    const play=(node,volume,len)=>{
      const env=ctx.createGain();
      env.gain.setValueAtTime(0,t);
      env.gain.linearRampToValueAtTime(volume*level,t+(kind==='squib'||kind==='charge'?.003:.014));
      if(nuclear){
        env.gain.exponentialRampToValueAtTime(volume*level*.17,t+.45);
        env.gain.exponentialRampToValueAtTime(volume*level*(node===src?.83:.44),t+1.04);
        env.gain.exponentialRampToValueAtTime(volume*level*.2,t+2.6);
      }
      env.gain.exponentialRampToValueAtTime(.0001,t+len);
      if(node===src)node.connect(filter).connect(env);else node.connect(env);
      env.connect(this.master);
      if(nuclear)this.impactVoices.add(node);
      node.onended=()=>{
        if(nuclear)this.impactVoices.delete(node);
        node.disconnect();env.disconnect();if(node===src)filter.disconnect();
      };
      if(heavy&&node===src)node.start(t,Math.random());else node.start(t);
      node.stop(t+len);
    };
    play(src,gain,duration);play(tone,body,duration*.67);
  }

  update(dt, phys) {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      try { this.ctx.resume().catch(() => {}); } catch (e) {}
    }
    this.time += dt;
    const t = this.ctx.currentTime;
    if(this.jumpSpeed!=null){
      for(const node of [this.hornGain,this.creakGain,this.burbleGain,this.engGain,this.rumbleGain,this.squealGain])
        node.gain.setTargetAtTime(0,t,.15);
      if(this.jetVoices)for(const {gain} of this.jetVoices)gain.gain.setTargetAtTime(0,t,.23);
      this.windGain.gain.setTargetAtTime(this.muted?0:Math.min(.62,this.jumpSpeed*.009),t,.13);
      this.windFilter.frequency.setTargetAtTime(430+this.jumpSpeed*18,t,.09);
      this.windFilter.Q.setTargetAtTime(.61,t,.1);
      return;
    }
    if(this.radials)for(const {e,tone,gain} of this.radials){
      tone.frequency.setTargetAtTime((31+e.spool*69)*(1+e.s*.007+(e.inner?0:.018)),t,.048);
      gain.gain.setTargetAtTime(Math.sqrt(e.spool)*(.63+.054*Math.sin(e.phase*2)),t,.063);
    }
    const thr = phys.crashed ? 0 : phys.throttle*phys.engineHealth, spd = this.isX15?phys.equivalentSpeed:phys.speed;

    // OVERDRIVE lifts the note past where the throttle alone can take it, and opens the
    // filter further than full power does — the engine has to sound like it is being asked
    // for something it does not normally give.
    const od = Math.min(1, Math.max(0, phys.overdrive ?? 0));
    if(this.jetVoices)for(const {side,fan,twin,hum,air,roar,gain,rush,breath,bass,whistle} of this.jetVoices){
      if(this.isX15){
        // XLR-99 combustion roar with a low pulse and broadband crackle.
        const n=side.spool,carrier=phys.attached;
        const pulse=.94+.055*Math.sin(t*46)+.048*Math.sin(t*127);
        roar.frequency.setTargetAtTime(carrier?245:112+96*n*pulse,t,.04);
        roar.Q.value=1.1;
        rush.frequency.setTargetAtTime(660+1490*n*pulse,t,.035);
        breath.gain.setTargetAtTime(.055+.27*n,t,.04);
        whistle.gain.value=carrier?.033:0;
        fan.frequency.setTargetAtTime(338,t,.05);
        hum.frequency.setTargetAtTime(carrier?74:36+22*n*pulse,t,.06);
        bass.gain.setTargetAtTime(.09+.09*n,t,.08);
        gain.gain.setTargetAtTime(this.muted?0:carrier?.38:n*1.46*pulse,t,n>.1?.035:.14);
        continue;
      }
      const n=side.spool;
      const beat=1+side.s*.011+.004*Math.sin(this.time*2.7+side.s)+.002*Math.sin(this.time*13);
      const surge=side.surge;
      const flutter=.93+.045*Math.sin(this.time*(5.2+side.s))+.025*Math.sin(side.phase);
      if(this.isB52){
        const core=(230+675*n**1.7)*beat;
        twin.frequency.setTargetAtTime(core*1.006+side.s*.41,t,.103);
        fan.frequency.setTargetAtTime(core,t,.085);
        whistle.gain.setTargetAtTime(.026+.017*n+.065*surge,t,.068);
        hum.frequency.setTargetAtTime((31+48*n)*beat,t,.09);
        bass.gain.setTargetAtTime(.136+.12*n,t,.08);
        roar.frequency.setTargetAtTime(116+663*n*n+420*surge,t,.08);
        rush.frequency.setTargetAtTime(744+1460*n+905*surge,t,.062);
        breath.gain.setTargetAtTime((.112+.28*n+.68*surge)*flutter,t,.044);
        air.playbackRate.setTargetAtTime((.6+.57*n)*beat,t,.1);
        gain.gain.setTargetAtTime(this.muted?0:Math.sqrt(n)*(.198+.139*n+.16*surge)*flutter,t,.088);
        continue;
      }
      if(this.pegasus){
        const reflection=phys.wash||0;
        const vector=Math.sin(phys.nozzle*Math.PI/180);
        const sweep=(phys.vectorSpeed||0)/52;
        for(let i=0;i<3;i++){
          const {src,filter,gain:band}=this.pegasus[i];
          const pulse=1+.09*Math.sin(this.time*(11+i*2))+.06*Math.sin(side.phase*.61+i);
          const volume=i?(.18+.21*vector+.24*surge)*n*n+.19*sweep:.55*n+2.42*reflection;
          filter.frequency.setTargetAtTime(i?450+1190*n+770*sweep+137*i:92+136*reflection,t,.054);
          src.playbackRate.setTargetAtTime(.48+.56*n+i*.035,t,.052);
          band.gain.setTargetAtTime(volume*pulse,t,.043);
        }
      }
      rush.frequency.setTargetAtTime(660+2290*n+880*surge,t,.052);
      breath.gain.setTargetAtTime((.07+.21*n+.53*surge)*flutter,t,.036);
      bass.gain.setTargetAtTime(.148+.098*n+.14*surge,t,.064);
      whistle.gain.setTargetAtTime(.047+.016*n+.05*surge,t,.068);
      fan.frequency.setTargetAtTime((this.pegasus?143+681*n*n:215+735*n*n)*beat,t,.05);
      hum.frequency.setTargetAtTime((this.pegasus?32+54*n:44+89*n)*beat,t,.065);
      air.playbackRate.setTargetAtTime((.5+.78*n)*beat,t,.08);
      roar.frequency.setTargetAtTime(175+1810*n*n+420*surge,t,.065);
      gain.gain.setTargetAtTime(this.muted?0:Math.sqrt(n)*(this.pegasus?.34+.34*n+.12*surge:.37+.21*n+.14*surge)*flutter*(this.pulseOn ? .72:1),t,.055);
    }
    if(!this.isJet){
      if(this.blades){
        const hz=phys.rotorRPM/30;
        this.blades.beat.frequency.setTargetAtTime(hz,t,.06);
        this.blades.bass.frequency.setTargetAtTime(3*hz,t,.06);
        const load=Math.abs(phys.loadChange);
        const slap=Math.min(1,Math.max(0,-phys.vel.y*.14)+Math.abs(phys.angVel.z)*.26);
        this.blades.filter.frequency.setTargetAtTime(280+thr*510+350*slap+170*load,t,.09);
        this.blades.depth.gain.setTargetAtTime(.58+.42*thr+.68*slap+.28*load,t,.07);
        this.blades.tail.frequency.setTargetAtTime(hz*2670/590,t,.055);
        this.blades.tailLevel.gain.setTargetAtTime((.13+.078*Math.abs(phys.angVel.y))*
          phys.surfaces.rudder*phys.surfaces.fin,t,.06);
      }
      const engFreq = this.isHeli ? phys.rotorRPM/6+.9*Math.sin(this.time*9):this.isFlyer ? phys.flyerRPM/15+.46*Math.sin(this.time*5):42 + thr * 78 + spd * 0.25 + od * 26;
      this.oscs.forEach(o => o.frequency.setTargetAtTime(engFreq, t, 0.06));
      this.engFilter.frequency.setTargetAtTime(300 + thr * 950 + spd * 4 + od * 1100, t, 0.08);
      this.motorPhase=((this.motorPhase||0)+dt*engFreq)%(2*Math.PI);
      const engine=this.isHeli ? (.084+thr*.095)*phys.surfaces.propeller:this.isFlyer ? (.068+thr*.19)*(.84+.16*Math.sin(this.motorPhase))*phys.surfaces.propeller : .045 + thr*.16 + od*.06;
      this.engGain.gain.setTargetAtTime(this.muted || phys.crashed ? 0 : engine*Math.sqrt(phys.engineHealth), t, phys.crashed ? .25 : .08);
    }

    // Wind gain and filter keep rising with overspeed so the
    // scream gets louder, brighter and rougher the deeper into the red you go
    const ovs = Math.min(1, Math.max(0, phys.overspeed ?? 0));
    let wind = Math.min(.50+ovs*.34,Math.pow(spd/165,1.4)*.43);
    if(this.isHeli)wind*=2.6;
    if(this.isFlyer)wind*=3.2+Math.abs(phys.flyerGust||0)*2.5+3*phys.stallMargin;
    if (phys.stalled) wind *= 1 + 0.5 * Math.sin(this.time * Math.PI * 2 * 9); // buffet
    if (ovs > 0) wind *= 1 + 0.18 * ovs * Math.sin(this.time * Math.PI * 2 * 11); // flutter
    this.windGain.gain.setTargetAtTime(this.muted ? 0 : wind, t, 0.05);
    this.windFilter.frequency.setTargetAtTime(280 + spd * 8 + ovs * 950, t, 0.1);
    this.windFilter.Q.setTargetAtTime(0.55 + ovs * 1.5, t, 0.2);

    // airframe creak: sustained g bends the wings — slow attack, slow AM wobble
    const drive = Math.min(1, Math.abs(phys.flyerShear||0)*.62 + (phys.overG ?? 0) + Math.abs((phys.gLoad ?? 1) - 1) / 3);
    const wob = 0.62 + 0.28 * Math.sin(this.time * 2.3) + 0.1 * Math.sin(this.time * 0.83);
    const creak = this.muted ? 0 : drive * 0.05 * wob;
    this.creakGain.gain.setTargetAtTime(creak, t, creak > this._creakPrev ? 0.45 : 0.15);
    this._creakPrev = creak;
    this.creakFilter.frequency.setTargetAtTime(72 + drive * 28 + Math.sin(this.time * 1.7) * 12, t, 0.2);

    // rolling rumble: silent parked, clearly audible around 30 m/s
    const roll = phys.grounded ? Math.min(0.4, Math.pow(spd / 30, 1.4) * 0.34) : 0;
    this.rumbleGain.gain.setTargetAtTime(this.muted ? 0 : roll, t, 0.09);
    this.rumbleFilter.frequency.setTargetAtTime(phys.crashed && phys.onRunwaySurface ? 650 + spd*12 : 90 + spd * 4, t, 0.15);

    // pre-stall burble + horn. The burble is amplitude-modulated at ~14 Hz so
    // it thumps rather than hisses, and it keeps running once fully stalled;
    // the horn comes in over the last third of the margin.
    const sm = Math.min(1, Math.max(0, phys.stallMargin ?? 0));
    const thump = 0.72 + 0.28 * Math.sin(this.time * Math.PI * 2 * 14);
    const burble = this.muted ? 0 : sm * sm * 0.30 * thump;
    this.burbleGain.gain.setTargetAtTime(burble, t, 0.05);
    this.burbleFilter.frequency.setTargetAtTime(220 + sm * 340, t, 0.1);
    const horn = this.muted ? 0 : Math.max(0, (sm - 0.62) / 0.38) * 0.055;
    this.hornGain.gain.setTargetAtTime(horn, t, 0.05);

    const sq = (phys.grounded && spd > 6 && (this.braking || (phys.crashed && phys.onRunwaySurface))) ? Math.min(0.06, 0.018 + spd * 0.0012) : 0;
    this.squealGain.gain.setTargetAtTime(this.muted ? 0 : sq, t, 0.05);
    this.squealFilter.frequency.setTargetAtTime(2200 + Math.sin(this.time * 23) * 260, t, 0.05);
  }

  // ~1.6s servo whir: filtered saw sweeps down then back up, ends with a clunk
  gearMove() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(85, t + 0.8);
    o.frequency.exponentialRampToValueAtTime(145, t + 1.55);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 420;
    f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.045, t + 0.06);
    g.gain.setValueAtTime(0.045, t + 1.45);
    g.gain.linearRampToValueAtTime(0, t + 1.6);
    o.connect(f);
    f.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 1.62);
    const c = ctx.createOscillator();
    c.type = 'sine';
    c.frequency.setValueAtTime(120, t + 1.5);
    c.frequency.exponentialRampToValueAtTime(55, t + 1.62);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.09, t + 1.5);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 1.66);
    c.connect(cg);
    cg.connect(this.master);
    c.start(t + 1.5);
    c.stop(t + 1.68);
  }

  // ~1.2s flap servo: softer, slower and higher-pitched than the gear whir
  flapMove() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(210, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.55);
    o.frequency.exponentialRampToValueAtTime(195, t + 1.12);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 520;
    f.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.026, t + 0.18);
    g.gain.setValueAtTime(0.026, t + 1.0);
    g.gain.linearRampToValueAtTime(0, t + 1.2);
    o.connect(f);
    f.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 1.22);
  }

  // tire chirp + thud; sink ~1 m/s subtle, ~5 m/s heavy
  touchdown(sink) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const k = Math.min(1, Math.max(0.12, (sink - 0.4) / 4.6));
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(2600, t);
    f.frequency.exponentialRampToValueAtTime(1400, t + 0.12);
    f.Q.value = 5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05 + 0.22 * k, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + 0.15);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.22);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.08 + 0.4 * k, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(og);
    og.connect(this.master);
    o.start(t);
    o.stop(t + 0.28);
  }

  // One short clunk for the strongest audible contact; no queued backlog and
  // no tyre chirp on loose metal. The rate and voice caps apply across all parts.
  debrisImpacts(hits, camera) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return false;
    const ctx=this.ctx,t=ctx.currentTime;
    if(t<this.nextImpact || this.impactVoices.size>=2)return false;
    let best=null,level=.025;
    for(const hit of hits){const value=impactLevel(hit,camera.position);if(value>level){best=hit;level=value;}}
    if(!best)return false;
    this.nextImpact=t+.18;
    const dx=best.pos.x-camera.position.x,dy=best.pos.y-camera.position.y,dz=best.pos.z-camera.position.z;
    const distance=Math.hypot(dx,dy,dz),right=camera.matrixWorld.elements;
    const pan=Math.max(-.9,Math.min(.9,(dx*right[0]+dy*right[1]+dz*right[2])/Math.max(1,distance)));
    const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain(),stereo=ctx.createStereoPanner();
    src.buffer=this.noiseBuf;
    const hard=best.type==='runway'||best.type==='obstacle';
    filter.type='lowpass';filter.frequency.value=(hard?1700:best.type==='water'?750:480)/(1+distance/70);filter.Q.value=hard?1.3:.6;
    const duration=hard?.22:.28;
    gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(level*(hard?.19:.14),t+.006);
    gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
    stereo.pan.value=pan;
    src.connect(filter);filter.connect(gain);gain.connect(stereo);stereo.connect(this.master);
    this.impactVoices.add(src);
    src.onended=()=>{src.disconnect();filter.disconnect();gain.disconnect();stereo.disconnect();this.impactVoices.delete(src);};
    src.start(t,Math.random()*(this.noiseBuf.duration-duration));src.stop(t+duration+.01);
    return true;
  }

  resetImpacts() {
    this.nextThunder=0;
    if(this.pop){
      const t=this.ctx.currentTime;
      this.pop.gain.gain.cancelScheduledValues(t);
      this.pop.gain.gain.setValueAtTime(0,t);
      this.popNext=0;
    }
    this.nextImpact=-Infinity;
    for(const source of this.impactVoices)source.stop();
    this.impactVoices.clear();
  }

  crash() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.nextImpact=t+.3; // let the main crash read before the smaller contacts
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.7);
  }

  toggleMute() {
    this.muted = !this.muted;
    if(this.muted)this.pulseTone(false);
    if(this.muted)this.resetImpacts();
    return this.muted;
  }
}
