// Gameplay envelopes, in km/h of airspeed. Seconds at 10% above redline
// govern how much time the pilot has to recover after the first warning.
const limits={
 x15:{caution:1130,red:1268,seconds:4},
 harrier:{caution:1030,red:1160,seconds:4},
 xe285:{caution:136,red:161,seconds:2.5},
 flyer:{caution:55,red:66,seconds:.84},
 mustang:{caution:680,red:740,seconds:4.8},
 b52:{caution:916,red:1025,seconds:4.2},
 b17:{caution:475,red:535,seconds:3.1},
 u2:{caution:510,red:580,mach:.765,seconds:3.2},
 a10:{caution:670,red:735,seconds:5.7}
};
export function speedLimits(id){return limits[id]??limits.mustang;}
export function resetSpeedDamage(p){
 p.speedStress=0;
 p.speedFailures=0;
 p.speedFailureDue=false;
 p.failedEngine=0;
 p.engineFire=0;
 p.jetThrust=1;
 p.jetBias=0;
}

export function speedLoad(p,dt){
 const limit=p.isB52?limits.b52:p.isHarrier?limits.harrier:p.isHeli?limits.xe285:p.isU2?limits.u2:p.isFlyer?limits.flyer:p.isHeavy?limits.b17:p.isJet?limits.a10:limits.mustang;
 const ratio=p.isU2?Math.max(p.mach/limit.mach,p.equivalentSpeed*3.6/limit.red):p.airspeed*3.6/limit.red;
 p.overspeed=Math.min(1,Math.max(0,(ratio-.98)/.15));
 p.engineFire=Math.max(0,p.engineFire-dt);
 if(p.grounded||ratio<=1){
  p.speedStress=Math.max(0,p.speedStress-dt*(p.isFlyer?.66:.32));
  return;
 }
 // Excess dynamic pressure and deployed flaps load the remaining structure.
 const pressure=(ratio*ratio-1)/.21;
 const rate=pressure*(.35+.65*pressure)*(1+.9*p.flapTransit)/(limit.seconds*p.structuralStrength);
 p.speedStress=Math.min(1,p.speedStress+dt*Math.min(p.isFlyer?3.8:1.55,rate));
 if(p.speedStress>=1&&!p.damageCooldown&&!p.airDamageExhausted)p.speedFailureDue=true;
}

// Count attached, working engines separately from the damage mesh hierarchy.
// Losing an already failed engine must not reduce thrust a second time.
export function jetBalance(p,plane){
 let working=0,bias=0,burning=false;
 for(const side of plane.sides){
  if(side.engine.parent!==plane.group)continue;
  if(side.s===p.failedEngine){burning=true;continue;}
  working++;bias+=side.s;
 }
 if(!burning)p.engineFire=0;
 p.jetThrust=working/Math.max(1,plane.sides.length);
 p.jetBias=bias;
}

export function igniteJet(p,plane){
 if(!p.isJet||p.isHarrier||p.isU2||p.failedEngine)return false;
 const live=plane.sides.filter(s=>s.engine.parent===plane.group);
 if(live.length<2)return false;
 p.failedEngine=live[Math.floor(Math.random()*live.length)].s;
 p.engineFire=9;
 jetBalance(p,plane);
 return true;
}

export function speedCandidates(p,parts){
 const match=pattern=>parts.filter(d=>pattern.test(d.aeroSurface||''));
 if(p.flapTransit>.25){
  const flaps=match(/^flap/);
  if(flaps.length)return flaps;
 }
 if(p.isHeli)return match(p.speedFailures?/^propeller/:/^rudder/);
 if(p.isU2)return match(p.speedFailures?/^wing/:/^aileron/);
 if(p.isFlyer)return match(p.speedFailures?/^wing/:/^elevator/);
 if(p.isHeavy){
  if(!p.speedFailures)return parts.filter(d=>d.aeroSurface==='propeller'&&/outer/i.test(d.label));
  return match(/^(flap|stabilizer)/);
 }
 return match(p.isJet?/^(rudder|flap)/:/^(aileron|elevator)/);
}
