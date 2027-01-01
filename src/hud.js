import * as THREE from 'three';
import { heightAt } from './world.js';
import { RUNWAYS } from './runways.js';
import { BOOST_GRACE, OD_GAIN } from './physics.js';
import { Gauges, powerPercent } from './gauges.js';

// Minimap projection: north (-Z) is map up, east (+X) is map right — matching
// the out-the-window world. Compass heading = atan2(fx, -fz): right turn counts up.
const MAP_S = 280;      // backing pixels (140 css px at 2x)
const MAP_HALF = 7500;  // meters from map center to edge (island r~7000 fits)
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();

function bakeIslandMap() {
  const N = 140;
  const img = new ImageData(N, N);
  const d = img.data;
  for (let j = 0; j < N; j++) {
    const z = ((j + 0.5) / N * 2 - 1) * MAP_HALF;
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N * 2 - 1) * MAP_HALF;
      const h = heightAt(x, z);
      const o = (j * N + i) * 4;
      let r, g, b, a = 242;
      if (h <= 0.1) {
        const deep = Math.min(1, Math.max(0, -h / 10));
        r = 60 - 22 * deep; g = 116 - 40 * deep; b = 152 - 42 * deep; a = 200;
      } else if (h < 2) { r = 214; g = 196; b = 146; }
      else if (h > 600) { r = 236; g = 240; b = 243; }
      else if (h > 420) { r = 139; g = 136; b = 128; }
      else {
        const k = h / 420;
        r = 111 - 35 * k; g = 165 - 43 * k; b = 82 - 21 * k;
      }
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a;
    }
  }
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = N;
  tmp.getContext('2d').putImageData(img, 0, 0);
  const bake = document.createElement('canvas');
  bake.width = bake.height = MAP_S;
  const g = bake.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.drawImage(tmp, 0, 0, MAP_S, MAP_S);
  const s = MAP_S / (MAP_HALF * 2);
  for (const rw of RUNWAYS) {
    g.save();
    g.translate(MAP_S / 2 + rw.x * s, MAP_S / 2 + rw.z * s);
    g.rotate(-rw.heading);
    const w = Math.max(2.4, rw.width * s), l = Math.max(9, rw.length * s);
    g.fillStyle = rw.kind==='test'?'#ffab43':rw.kind==='military'?'#8be2ba':'rgba(255,255,255,0.92)';
    g.fillRect(-w / 2, -l / 2, w, l);
    g.restore();
  }
  g.font = '600 13px ui-monospace, Consolas, monospace';
  g.textAlign = 'center';
  g.fillStyle = 'rgba(234,244,255,0.65)';
  g.fillText('N', MAP_S / 2, 16);
  return bake;
}

export class HUD {
  constructor(getSites=()=>[]) {
    this.gauges = new Gauges(document.getElementById('gauges'));
    this.gearChip = document.getElementById('gear-chip');
    this.brakeChip = document.getElementById('brake-chip');
    this.gearWarn = document.getElementById('gearwarn');
    this.stall = document.getElementById('stall');
    this.msgEl = document.getElementById('msg');
    this.flapChip = document.getElementById('flap-chip');
    this.overspd = document.getElementById('overspd');
    this.boost = document.getElementById('boost');
    this.gvign = document.getElementById('gvign');
    this.gvignRed = document.getElementById('gvign-red');
    this.map = document.getElementById('minimap');
    this.mapCtx = this.map.getContext('2d');
    this._bake = bakeIslandMap();
    this.getSites=getSites;
    this.readout=['speed','height','power'].map(k=>document.getElementById('mini-'+k));
    this._msgTimer = null;
    if(document.documentElement.dataset.plane==='u2'){
      this.airData=document.createElement('span');
      this.airData.className='chip';
      document.getElementById('chips').prepend(this.airData);
    }
    if(['harrier','x15'].includes(document.documentElement.dataset.plane)){
      this.vector=document.createElement('span');
      this.vector.className='chip';
      document.getElementById('chips').prepend(this.vector);
      this.miniVector=document.createElement('span');
      this.miniVector.style.cssText='font-size:12px;color:#ffd583';
      this.readout[0].parentElement.parentElement.append(this.miniVector);
    }
    if(document.documentElement.dataset.plane==='xe285')this.brakeChip.textContent='HOVER ASSIST';
    if(['xe285','flyer','mustang','b17'].includes(document.documentElement.dataset.plane)){
      this.rpm=document.createElement('span');
      this.rpm.className='chip';
      document.getElementById('chips').prepend(this.rpm);
    }
    this._gearState = '';
    this._brakeOn = false;
    this._gearWarnOn = false;
    this._flapState = '';
    this._overspdOn = false;
    this._vign = 0;
    this._vignRed = 0;
    this._vignShown = -1;
    this._vignRedShown = -1;
    this._pt = 0;
    this._att = { pitchDeg: 0, bank: 0, hdg: 0 };
  }

  // sky is daynight's state: the panel is lit by it, so the instruments belong to the same
  // time of day as everything out the window
  update(phys, input, sky) {
    if(this.rpm&&this._pt>=(this.nextRpm??0)){
      const rpm=phys.crashed?0:phys.isHeli?phys.rotorRPM:phys.isFlyer?phys.flyerRPM:
        600*phys.engineHealth+24*powerPercent(phys);
      const text=(phys.isHeli?'ROTOR ':'')+Math.round(rpm)+' RPM';
      if(this.rpm.textContent!==text)this.rpm.textContent=text;
      this.nextRpm=this._pt+100;
    }
    if(this.airData&&this._pt>=(this.nextAirData??0)){
      this.airData.textContent=Math.round(phys.pos.y/.3048).toLocaleString('en-US')+' FT  ·  M '+(phys.mach||0).toFixed(3)+'  ·  '+Math.round(phys.airspeed*3.6)+' TAS KM/H';
      this.nextAirData=this._pt+100;
    }
    if(this.vector&&this._pt>=(this.nextVector??0)){
      if(phys.isX15){
        const mode=phys.phase+(phys.rcs>.5?' · RCS':'');
        const power=phys.lit?'THR '+Math.round(powerPercent(phys))+'%':phys.fuel&&phys.engineHealth?'SET '+Math.round(100*input.throttle*(1+OD_GAIN*input.overdrive))+'%':'OFF';
        const mach='M '+phys.mach.toFixed(2)+' · '+power;
        const fuel=Math.ceil(phys.fuelFraction*100)+'% FUEL';
        this.vector.textContent=mode+'  ·  '+mach+'  ·  '+fuel+'  ·  '+(phys.pos.y*.001).toFixed(2)+' KM  ·  '+Math.round(phys.vel.y)+' M/S';
        this.miniVector.textContent=mode+' · '+mach+' · '+fuel;
        this.nextVector=this._pt+90;
      }else{
      const mode=phys.hoverAssist?'HOLD':phys.vectorMode.toUpperCase();
      const degrees=Math.round(phys.nozzle);
      const text=mode+'  '+degrees+'°  ·  '+phys.vel.y.toFixed(1)+' M/S';
      this.vector.textContent='NOZ  '+text+'  ·  '+Math.round(phys.clearance)+' M AGL';
      this.miniVector.textContent=text;
      this.brakeChip.textContent=phys.grounded?'BRAKE':'HOVER ASSIST';
      this.nextVector=this._pt+65;
      }
    }
    const stall = !phys.crashed && phys.stalled;
    if (stall !== this._stallOn) {
      this._stallOn = stall;
      this.stall.style.display = stall ? 'block' : 'none';
    }
    const vy = phys.vel.y;

    // north = -Z, heading increases N -> E per contract convention
    _fwd.set(0, 0, -1).applyQuaternion(phys.quat);
    const hdgRad = Math.atan2(_fwd.x, -_fwd.z);

    // attitude for the artificial horizon: pitch from the nose vector, bank
    // from where world-up falls between the wing and cabin axes
    _up.set(0, 1, 0).applyQuaternion(phys.quat);
    _right.set(1, 0, 0).applyQuaternion(phys.quat);
    const att = this._att;
    att.pitchDeg = Math.asin(Math.max(-1, Math.min(1, _fwd.y))) * 180 / Math.PI;
    att.bank = Math.atan2(_right.y, _up.y);
    att.hdg = hdgRad;
    if(this.minimal&&!this.clean&&this._pt>=(this.nextReading??0)){
      const values=[phys.airspeed*3.6,phys.clearance??Math.max(0,phys.altitude),powerPercent(phys)];
      this.readout.forEach((element,i)=>{
        const value=String(Math.round(values[i]));
        if(element.textContent!==value)element.textContent=value;
      });
      this.nextReading=this._pt+70;
    }
    if (!this.clean&&!this.minimal) this.gauges.update(phys, input, att, sky);
    // Keep engine overload distinct from airspeed and structural warnings.
    const remaining=Math.ceil((BOOST_GRACE-phys.boostTime)*10)/10;
    const health=phys.engineHealth>0?Math.max(1,Math.floor(phys.engineHealth*100)):0;
    const hot=phys.boostTime>0;
    const status=phys.crashed?'':!health?'ENGINE OUT':
      (hot?(remaining>0?'EMERGENCY · '+remaining.toFixed(1)+' S':'OVERHEAT · REDUCE POWER'):
       phys.overdrive>=.5?'OVERDRIVE · '+Math.round(powerPercent(phys))+'%':'')+
      (health<100?(hot||phys.overdrive>=.5?'  /  ':'')+'ENGINE '+health+'%':'');
    if(status!==this._boostStatus){
      this._boostStatus=status;
      this.boost.textContent=status;
      this.boost.hidden=!status;
      this.boost.classList.toggle('danger',hot||health<100);
    }

    const gt = phys.gearTransit;
    const gs = (gt > 0.02 && gt < 0.98) ? 'transit' : (phys.gearDown ? 'down' : 'up');
    if (gs !== this._gearState) {
      this._gearState = gs;
      this.gearChip.className = 'chip ' + gs;
      this.gearChip.textContent = (phys.isFlyer||phys.isHeli)?'FIXED SKIDS':gs === 'down' ? 'GEAR ▼' : (gs === 'transit' ? 'GEAR ··' : 'GEAR UP');
    }

    const bk = phys.isX15?phys.brakes>.15:phys.isHeli ? phys.hoverAssist&&!phys.crashed : !!(input && input.brake);
    if (bk !== this._brakeOn) { this._brakeOn = bk; this.brakeChip.className = bk ? 'chip on' : 'chip'; }

    const warn = !phys.crashed && !phys.grounded && !phys.gearDown && phys.speed < (phys.isX15?145:45) && vy < 0 && phys.altitude < 90;
    if (warn !== this._gearWarnOn) { this._gearWarnOn = warn; this.gearWarn.style.display = warn ? 'block' : 'none'; }

    // flaps chip: dim UP / amber 1 / amber 2, blinking while between detents
    const fs = phys.flapSetting ?? 0;
    const ft = phys.flapTransit ?? 0;
    const detent = Math.min(Math.abs(ft), Math.abs(ft - 0.5), Math.abs(ft - 1));
    const fState = phys.isHeli?Math.round(phys.throttle*100):(fs === 0 ? 'up' : 'f' + fs) + (detent > 0.02 ? ' transit' : '');
    if (fState !== this._flapState) {
      this._flapState = fState;
      this.flapChip.className = phys.isHeli?'chip':'chip ' + fState;
      this.flapChip.textContent = phys.isHeli?'COLL '+fState+'%':phys.isFlyer?'WING WARP':fs === 0 ? 'FLAPS UP' : 'FLAPS ' + fs;
    }

    // overspeed banner (small hysteresis vs flicker); the ASI needle and its
    // digital window turn red on their own inside the gauge panel
    const ov = phys.overspeed ?? 0;
    const oOn = !phys.crashed && (phys.engineFire>0 || (this._overspdOn ? ov > .05 : ov >= .13));
    if(oOn){
      const text=phys.engineFire>0?(phys.failedEngine<0?'LEFT':'RIGHT')+' ENGINE FIRE':
        phys.speedStress>.6?'OVERSPEED · STRUCTURE':'OVERSPEED';
      if(this.overspd.textContent!==text)this.overspd.textContent=text;
    }
    if (oOn !== this._overspdOn) {
      this._overspdOn = oOn;
      this.overspd.style.display = oOn ? 'block' : 'none';
    }

    this._updateVignette(phys.gLoad);
    // At island scale even 100 m/s moves under one backing pixel in 50 ms.
    if (!this.clean && (this._pt >= (this._nextMap || 0) ||
        !phys.isX15&&Math.abs(phys.pos.x-this._mapX)+Math.abs(phys.pos.z-this._mapZ)>30)) {
      this._drawMap(phys, hdgRad);
      this._nextMap = this._pt + 50;
      this._mapX = phys.pos.x;
      this._mapZ = phys.pos.z;
    }
  }

  // grey-out toward high positive g, red-out below -0.8 g; wall-clock smoothed
  // (~3/s) because update() gets no dt
  _updateVignette(gLoad) {
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0, (now - (this._pt || now)) / 1000));
    this._pt = now;
    const k = 1 - Math.exp(-3 * dt);
    const vT = Math.min(1, Math.max(0, (gLoad - 3.2) / 2.2)) * 0.85;
    const rT = Math.min(1, Math.max(0, (-0.8 - gLoad) / 2.0)) * 0.8;
    this._vign += (vT - this._vign) * k;
    this._vignRed += (rT - this._vignRed) * k;
    if (this._vign < 0.004) this._vign = 0;
    if (this._vignRed < 0.004) this._vignRed = 0;
    if (Math.abs(this._vign - this._vignShown) > 0.003) {
      this._vignShown = this._vign;
      this.gvign.style.opacity = this._vign.toFixed(3);
    }
    if (Math.abs(this._vignRed - this._vignRedShown) > 0.003) {
      this._vignRedShown = this._vignRed;
      this.gvignRed.style.opacity = this._vignRed.toFixed(3);
    }
  }

  _drawMap(phys, hdgRad) {
    const pos = phys.pos;
    const g = this.mapCtx, s = MAP_S / (MAP_HALF * 2);
    g.clearRect(0, 0, MAP_S, MAP_S);
    g.drawImage(this._bake, 0, 0);
    for(const p of this.getSites()??[]){
      const x=MAP_S/2+p.x*s,y=MAP_S/2+p.z*s;
      g.save();g.translate(x,y);g.rotate(Math.PI/4);g.fillStyle='#ffdb87';g.strokeStyle='#453926';g.lineWidth=2;
      g.fillRect(-4,-4,8,8);g.strokeRect(-4,-4,8,8);g.restore();
    }
    const px = Math.min(MAP_S - 8, Math.max(8, MAP_S / 2 + pos.x * s));
    const py = Math.min(MAP_S - 8, Math.max(8, MAP_S / 2 + pos.z * s));
    g.save();
    g.translate(px, py);
    g.rotate(hdgRad);
    g.fillStyle = 'rgba(255,255,255,0.10)';
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, 46, -Math.PI / 2 - 0.48, -Math.PI / 2 + 0.48);
    g.closePath();
    g.fill();
    g.fillStyle = '#ff5a4d';
    g.strokeStyle = 'rgba(255,240,220,0.95)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(0, -7);
    g.lineTo(5, 6);
    g.lineTo(0, 3);
    g.lineTo(-5, 6);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();

    // wind: bottom-left corner — arrow points where the wind blows TOWARD in the
    // same north-up frame as the map, speed in m/s below it
    const w = phys.wind;
    const wx = w ? w.x : 0, wz = w ? w.z : 0;
    const ws = Math.hypot(wx, wz);
    g.fillStyle = 'rgba(6,13,22,0.55)';
    g.fillRect(8, MAP_S - 64, 48, 56);
    if (ws > 0.05) {
      g.save();
      g.translate(32, MAP_S - 42);
      g.rotate(Math.atan2(wx, -wz));
      g.strokeStyle = 'rgba(160,220,255,0.95)';
      g.fillStyle = 'rgba(160,220,255,0.95)';
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(0, 11);
      g.lineTo(0, -4);
      g.stroke();
      g.beginPath();
      g.moveTo(0, -12);
      g.lineTo(4.8, -3.5);
      g.lineTo(-4.8, -3.5);
      g.closePath();
      g.fill();
      g.restore();
    }
    g.font = '600 12px ui-monospace, Consolas, monospace';
    g.textAlign = 'center';
    g.fillStyle = 'rgba(210,235,255,0.9)';
    g.fillText(ws > 0.05 ? ws.toFixed(1) + ' m/s' : 'CALM', 32, MAP_S - 15);
  }

  msg(text, ms = 2200, key = '') {
    this.msgEl.replaceChildren();
    if(key){
      const cap=document.createElement('kbd');
      cap.textContent=key;
      this.msgEl.append(cap);
    }
    this.msgEl.append(text);
    this.msgEl.style.opacity = 1;
    clearTimeout(this._msgTimer);
    this._msgTimer = setTimeout(() => { this.msgEl.style.opacity = 0; }, ms);
  }

}
