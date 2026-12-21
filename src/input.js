// Keyboard + gamepad. Raw targets are smoothed here (the surfaces follow these),
// and the airframe's angular inertia adds the rest of the weight.

// How long you have to keep pushing the throttle past its stop before the engine gives you
// the last 40%, and how fast that intent bleeds away when you stop asking.
const OD_ARM_SECONDS = 1.0;
const OD_DROP_SECONDS = 0.45;
const isControl = target => target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target?.tagName || '');

// Shared by the input router and the flight guide. Aircraft without a
// special action also accept Space for the normal brake / hover control.
export function flightActions(id) {
  const primary = ({a10:'fire', b17:'drop', harrier:'vector'})[id] || 'assist';
  const assist = id==='xe285' ? 'Hover assist' : id==='harrier' ? 'Hover / brake' : 'Brake';
  const exit = ({xe285:'Side exit',flyer:'Roll out',b17:'Belly exit'})[id] || 'Eject';
  return {primary, assist, exit, label:({fire:'Fire',drop:'Drop bombs',vector:'Hover / flight',assist})[primary]};
}

// A tap moves the virtual cyclic just off centre. Continuing to press
// builds travel, independently per axis. Reversals start a new stroke.
function stroke(t,key,dt){
  return key?key*Math.min(.65,dt+(key*t>0?Math.abs(t):0)):0;
}
function travel(t){
  const u=Math.abs(t)/.65;
  return Math.sign(t)*(.19+.81*u*(1.55-.55*u));
}
function stick(v){
  const u=Math.max(0,Math.abs(v)-.075)/.925;
  return Math.sign(v)*u*(.65+.35*u*u);
}

export class Input {
  constructor(aircraft) {
    this.action = flightActions(aircraft).primary;
    this.primary = this.secondary = this._tap = false;
    this._padHeld = this._padBlocked = 0;
    this._focused = true;
    this.keys = new Set();
    this.pitchHold=this.rollHold=this.yawHold=this.liftHold=0;
    this.pitch = 0; this.roll = 0; this.yaw = 0;          // targets [-1, 1]
    this.pitchSm = 0; this.rollSm = 0; this.yawSm = 0;     // smoothed (drives surfaces + physics)
    this.wingFlexSm = 0;                                   // G-load wing bend, written by main from physics
    this.throttle = 0.65;
    this.overdrive = 0;   // spooled 0..1, what the engine and the airframe actually feel
    this.odCharge = 0;    // 0..1 build-up while forcing the lever, for the HUD
    this._odOn = false;
    this.invertY = false;
    this.brake = false;
    this.onReset = null;
    this.onMute = null;
    this.onGear = null;
    this.onFlaps = null;
    this.onCamera = null;
    this.onView = null;
    this.onRunwaySpawn = null;
    this.onFreeCam = null;
    this.onTweak = null;
    this.onPause = null;
    this.paused = false;   // set by main; holds the controls still so nothing drifts
    this.freeCam = false;   // set by main; suppresses flight input while the camera flies

    window.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isControl(e.target)) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      if(e.key==='/'||e.key==='?'||(!e.key&&e.code==='Slash')){
        // On some layouts slash needs Shift. Release the secondary action.
        e.preventDefault();
        if(e.shiftKey){this.keys.delete('ShiftLeft');this.keys.delete('ShiftRight');}
        this.onHelp?.();return;
      }
      if(e.code==='Space'||e.code==='KeyY'){
        if(this.paused||this.freeCam||!this._focused)return;
        if(e.code==='KeyY'){
          if(!this.jumping)this.onJump?.();
        }else if(!this.keys.has('Space')){
          this.keys.add('Space');
          this.pressPrimary();
        }
        return;
      }
      this.keys.add(e.code);
      if(this.jumping){
        if(!['KeyR','KeyT','KeyL','KeyM','KeyV','KeyC','KeyK','KeyJ','KeyH','Escape','Pause'].includes(e.code))return;
      }
      if(e.code==='KeyO')this.onFollowDrop?.();
      if (e.code === 'KeyR' && this.onReset) this.onReset();
      if (e.code === 'KeyI') this.invertY = !this.invertY;
      if (e.code === 'KeyM' && this.onMute) this.onMute();
      if (e.code === 'KeyG' && this.onGear) this.onGear();
      if (e.code === 'KeyF' && this.onFlaps) this.onFlaps();
      if (e.code === 'KeyC' && this.onCamera) this.onCamera();
      if (e.code === 'KeyV' && this.onView) this.onView();
      if (e.code === 'KeyT' && this.onRunwaySpawn) this.onRunwaySpawn();
      if (e.code === 'KeyL') this.onApproach?.();
      if(e.code==='KeyJ')this.onDisplay?.();
      if(e.code==='KeyK')this.onGroundCamera?.();
      if (e.code === 'KeyH') this.onCleanView?.();
      if (e.code === 'KeyB' && this.onFreeCam) this.onFreeCam();
      if (e.code === 'KeyP' && this.onTweak) this.onTweak();
      if ((e.code === 'Escape' || e.code === 'Pause') && this.onPause) this.onPause();
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => {this._focused=false;this.clearActions();});
    window.addEventListener('focus', () => {this._focused=true;});
    globalThis.document?.addEventListener('focusin', e => { if (isControl(e.target)) this.clearActions(); });
  }

  pressPrimary() {
    if(this.jumping)this.onDeploy?.();
    else if(this.action==='fire')this._tap=true; // keep short taps between rendered frames
    else if(this.action!=='assist')this.onPrimary?.();
  }

  clearActions() {
    this.keys.clear();
    this._padBlocked |= this._padHeld;
    this.primary = this.secondary = this._tap = this.brake = false;
  }

  resetFlight(throttle = 0.65) {
    this.clearActions();
    this.pitchHold=this.rollHold=this.yawHold=this.liftHold=0;
    this.pitch = this.roll = this.yaw = 0;
    this.pitchSm = this.rollSm = this.yawSm = this.wingFlexSm = 0;
    this.throttle = throttle;
    this.overdrive = this.odCharge = 0;
    this._odOn = false;
    this.brake = false;
  }

  _key(...codes) { return codes.some(c => this.keys.has(c)) ? 1 : 0; }

  update(dt) {
    // keyboard: flight-sim convention — S/Down = pull up, W/Up = nose down (flip with I)
    // FREE CAMERA TAKES THE STICK. It flies on the same WASD/QE keys, so without this
    // every camera move also feeds the aeroplane — pressing W to fly forward would put
    // the nose down and you would come back from admiring the sky to a smoking hole.
    // Paused counts as free-cam here for the same reason: the smoothed control targets
    // keep integrating from held keys even with physics stopped, so a key resting on the
    // stick during a pause would be waiting at full deflection when you unpause.
    const fc = this.freeCam || this.paused || !this._focused || isControl(globalThis.document?.activeElement);
    const pads = navigator.getGamepads?.();
    let gp;
    if (pads) for (const pad of pads) {
      if (pad && pad.connected !== false) { gp = pad; break; }
    }
    // Standard face buttons: X primary, A secondary, B exit, Y gear.
    // Quarantine held buttons through a reset, pause or aircraft exit.
    const buttons=gp?.buttons;
    const held=(buttons?.[0]?.pressed?1:0)|(buttons?.[1]?.pressed?2:0)|
      (buttons?.[2]?.pressed?4:0)|(buttons?.[3]?.pressed?8:0);
    const pressed=held & ~this._padHeld;
    this._padHeld=held;
    this._padBlocked=fc?held:this._padBlocked&held;
    if(!fc){
      if(!this.jumping && (pressed&2))this.onJump?.();
      else if((pressed&4)&&!this.keys.has('Space'))this.pressPrimary();
      if(!this.jumping && (pressed&8))this.onGear?.();
    }
    const active=held & ~this._padBlocked;
    this.primary=!!(!fc&&!this.jumping&&(this._tap||this.keys.has('Space')||(active&4)));
    this._tap=false;
    this.secondary=!!(!fc&&(this._key('ShiftLeft','ShiftRight')||(active&1)));
    this.brake=!this.jumping&&(this.secondary||(this.primary&&this.action==='assist'));
    let pitch = fc ? 0 : this._key('KeyS', 'ArrowDown') - this._key('KeyW', 'ArrowUp');
    let roll = fc ? 0 : this._key('KeyD', 'ArrowRight') - this._key('KeyA', 'ArrowLeft');
    let yaw = fc ? 0 : this._key('KeyE') - this._key('KeyQ');
    let lift = fc ? 0 : this._key('KeyX') - this._key('KeyZ');
    let thrRate = lift * 0.55;

    const rotor=this.isHeli&&!this.jumping;
    const vectorJet=this.isHarrier&&!this.jumping;
    this.vector=vectorJet&&!fc?this._key("Period")-this._key("Comma"):0;
    if(rotor||vectorJet){
      const rate=rotor?1.32:1;
      pitch=travel(this.pitchHold=stroke(this.pitchHold,pitch,dt*rate));
      roll=travel(this.rollHold=stroke(this.rollHold,roll,dt*rate));
      this.liftHold=stroke(this.liftHold,Math.sign(thrRate),dt);
      thrRate*=.37+.89*Math.min(1,Math.abs(this.liftHold)/.42);
    }

    if (gp && !fc) {
      const dz = rotor||vectorJet?stick:v => Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88;
      roll += dz(gp.axes[0] || 0);
      pitch += dz(gp.axes[1] || 0); // stick back = pull up
      yaw += (gp.buttons[5]?.value || 0) - (gp.buttons[4]?.value || 0);
      const triggers=(gp.buttons[7]?.value || 0) - (gp.buttons[6]?.value || 0);
      lift+=triggers;
      thrRate+=triggers*.9;
    }
    if(this.jumping&&this.secondary)pitch=1;
    if(rotor||vectorJet){
      const pedals=travel(this.yawHold=stroke(this.yawHold,Math.sign(yaw),dt));
      yaw=pedals*Math.abs(yaw)+(!fc&&gp?.mapping==='standard'?stick(gp.axes[2]||0):0);
    }
    this.lift=Math.max(-1,Math.min(1,lift));
    if(vectorJet&&this.brake)thrRate=0;

    // Keep spool, charge and control deflection frozen along with the airplane.
    if (this.paused || this.freeCam) return;

    if (this.invertY && !this.jumping) pitch = -pitch;
    this.pitch = Math.max(-1, Math.min(1, pitch));
    this.roll = Math.max(-1, Math.min(1, roll));
    this.yaw = Math.max(-1, Math.min(1, yaw));
    this.throttle = Math.max(0, Math.min(1, this.jumping ? 0 : this.throttle + thrRate * dt));

    // OVERDRIVE: keep asking for more once the lever is already against the stop.
    //
    // There is no spare axis for it and no new key to learn — the gesture IS the throttle
    // input, held past the point where it stops doing anything. That reads as forcing the
    // engine rather than switching a mode on: full power is still full power, and this is
    // the bit beyond it you have to lean on to get.
    //
    // IT LATCHES. Once lit it stays lit on its own, and the only thing that puts it out is
    // pulling the power back off the gate. Requiring the key to stay held would make it a
    // "hold to boost" button, and then the throttle no longer means what it says — you would
    // be at 100% with the engine quietly dropping to 100% behind your back. Off the gate and
    // back on costs the full second again, so there is a real price to touching the throttle.
    const atMax = this.throttle >= 0.999;
    // charge only accumulates while ACTIVELY pushing, so it cannot arm by parking at 100%
    const pushing = this.allowOverdrive!==false && !fc && thrRate > 0.01 && atMax;
    this.odCharge = pushing
      ? Math.min(1, this.odCharge + dt / OD_ARM_SECONDS)
      : Math.max(0, this.odCharge - dt / OD_DROP_SECONDS);
    if (this.odCharge >= 1) this._odOn = true;
    if (!atMax) { this._odOn = false; this.odCharge = 0; }
    // hold the arming bar full while it is lit, so the HUD reads "in" rather than draining
    if (this._odOn) this.odCharge = 1;
    const want = this._odOn ? 1 : 0;
    // spools in slower than it drops, so backing off is immediate and winding up is not
    this.overdrive += (want - this.overdrive) * Math.min(1, dt * (want ? 1.8 : 4.5));

    if(rotor||vectorJet){
      const follow=(v,target)=>v+(target-v)*(1-Math.exp(-dt*(target===0?(rotor?17:8.6):target*v<0?16:13)));
      this.pitchSm=follow(this.pitchSm,this.pitch);
      this.rollSm=follow(this.rollSm,this.roll);
      this.yawSm=follow(this.yawSm,this.yaw);
      return;
    }
    const s = Math.min(1, dt * 7);
    this.pitchSm += (this.pitch - this.pitchSm) * s;
    this.rollSm += (this.roll - this.rollSm) * s;
    this.yawSm += (this.yaw - this.yawSm) * s;
  }
}
