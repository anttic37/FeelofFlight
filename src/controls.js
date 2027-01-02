import {flightActions} from './input.js';

// Half profiles mirrored across the fuselage. Static SVG keeps the guide
// independent of the WebGL renderer, even during a camera handoff.
const profiles={
  harrier:'M0 -71 Q6 -65 6 -47 L8 -34 13 -30 12 -16 47 12 47 20 33 18 32 24 30 24 29 17 10 14 7 39 22 55 22 61 5 56 3 66 0 66Z M6 -29L6 -16M10 -6L40 14M12 9L46 16M5 38L4 53',
  a10:'M0 -66 Q8 -65 8 -43 L9 -21 71 -16 71 -5 68 2 9 1 7 35 6 46 27 47 27 59 6 57 3 64 0 64Z M8 10H23L21 33 18 38H12L10 34Z M10 15H22M26 40H29V65H26Z M10 -4H67',
  x15:'M0 -75 L5 -56 6 -19 9 1 31 16 31 25 8 24 7 44 22 56 22 62 6 59 6 69 0 69Z M6 -21L6 42M10 19L29 21',
  u2:'M0 -48 Q6 -40 5 -19 L84 -8 87 -5 86 -1 5 -4 3 31 17 38 17 42 3 40 0 52Z M28 -13L28 -20 31 -20 33 -13M5 -8L82 -4',
  b52:'M0 -59 Q5 -57 5 -42 L5 -23 69 20 69 25 5 0 4 38 24 52 24 57 3 47 0 60Z M21 -11L21 -19H28V-7M24 -18V-9M44 3V-4H51V7M47 -4V5M5 -5L68 22',
  b17:'M0 -55 Q7 -54 6 -20 L72 -7 75 1 71 8 6 7 4 39 25 43 26 49 23 53 4 50 0 56Z M16 -17V-28H23V-16M33 -13V-22H40V-11M8 1L71 4',
  mustang:'M0 -56 L5 -50 6 -18 50 -11 54 -8 54 3 51 7 6 10 3 38 20 42 21 49 3 48 0 54Z M6 -40H22M8 4L51 1',
  flyer:'M0 -36H12V-27H0Z M0 -11H77V12H0Z M3 -27L30 12M9 -27L38 12M6 12L4 29H0 M0 -4H77M0 5H77M55 -11V12M65 -11V12',
  xe285:'M0 -29 Q12 -29 10 -2 L4 14 2 60 0 66Z M14 -25V20M0 -11L14 -9M0 5L14 10M0 -4L53 -33 55 -29 0 1Z M0 -4L34 50 30 52 0 1Z'
};
export function illustration(id,jump,free){
  const half=jump?'M0 -50Q9 -51 14 -46Q24 -48 32 -40Q46 -40 58 -18L0 -22Z M58 -18L5 27 32 -20M14 -46L13 -21 5 27M1 27L6 27 8 42 11 56 7 56 0 43Z M0 18A4 4 0 0 1 0 26':
    free?'M0 -23H22V23H0Z M22 0L45 -16V16L22 0':profiles[id];
  const shape=free?'<path d="M-22 -23H0V23H-22Z"/>':'<use href="#guide-half" transform="scale(-1 1)"/>';
  return `<svg viewBox="-128 -79 256 158" fill="none" stroke="currentColor">
    <g opacity=".34" stroke-width=".8"><circle r="63"/><circle r="45" stroke-dasharray="3 5"/>
    <path d="M-119 0H119M0 -79V79" stroke-dasharray="8 4"/>
    <path d="M-101 -52h16m-8 -8v16M101 52H85m8 -8v16"/></g>
    <g transform="rotate(32)" stroke-linejoin="round" stroke-width="1.25" fill="#68b7db23">
    <path id="guide-half" d="${half}"/>${shape}
    ${!jump&&!free&&id!=='flyer'?'<path d="M-3 -32Q0 -42 3 -32L2 -21H-2Z M0 20V56" stroke="#ffd28a"/>':''}</g></svg>`;
}

const icons={
  aircraft:'M12 2l2 3v4l8 5v2l-8-2v5l3 2v1l-5-1-5 1v-1l3-2v-5l-8 2v-2l8-5V5z',
  camera:'M2 7h5l2-3h6l2 3h5v13H2z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  move:'M2 12h20M12 2v20M9 5l3-3 3 3M5 9l-3 3 3 3m14-6 3 3-3 3M9 19l3 3 3-3',
  sim:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h6m4 0h8M7 4h4v4H7zM13 10h4v4h-4zM9 16h4v4H9z',
  chute:'M2 11a10 10 0 0 1 20 0H2l10 10 10-10M8 11q4-18 8 0l-4 10z'
};

export function guideGroups(id,{jump,free,invert},pad=false){
  const {primary,label,assist,exit}=flightActions(id);
  const heli=id==='xe285',jet=id==='harrier',rocket=id==='x15',gear=!heli&&id!=='flyer';
  const power=heli?'Collective':rocket?'Thrust (40–100%)':'Throttle';
  const pitch=heli?'Cyclic':invert?'Pitch up / down':'Pitch down / up';
  const group=(icon,title,...rows)=>({icon,title,rows:rows.filter(Boolean)});
  const system=group('sim','Simulation',['Esc','Pause / resume'],['R','Reset'],['T',rocket?'Next final':'Next runway'],
    ['L',rocket?'Main final':'Landing practice'],['N','Change aircraft'],['M','Mute sound'],!jump&&['P','Tuning panel']);
  const camera=group('camera','Camera & display',['V','Cycle camera'],['C','Chase response'],
    ['K','Ground camera'],!jump&&['B',free?'Exit free camera':'Free camera'],
    ['J',jump?'Cinema':'Cycle display mode'],['F2','Hide / show HUD'],
    ['Drag',free?'Look around':'Orbit / look around'],['Wheel',free?'Travel speed':'Zoom'],!free&&['+ −','Zoom in / out']);
  if(free)return pad?[]:[group('move','Free camera',['W S','Forward / back'],['A D','Strafe'],['Q E','Down / up'],['Shift','Move faster'],['Z','Move slower']),camera,system];
  if(jump){
    const flight=!jump.end;
    const open=flight&&jump.opening<0&&!jump.spent&&!jump.queued;
    const action=group('chute','Parachute',
      open&&[pad?'X':'Space',jump.cut?'Open reserve':'Open main parachute'],
      flight&&jump.fill>=.9&&!jump.cut&&[pad?'B':'Y','Cut away main'],
      flight&&jump.opening>=0&&[pad?'A':'Shift','Brake / flare']);
    const motion=group('move',jump.opening>=0?'Canopy flight':'Freefall',
      [pad?'LS ↔':'A D','Turn'],[pad?'LS ↑':'W','Dive'],[pad?'LS ↓':'S',jump.opening>=0?'Brake':'Slow down']);
    return [action,flight&&motion,!pad&&camera,!pad&&system].filter(g=>g&&g.rows.length);
  }
  const action=group('aircraft','Aircraft',
    [primary==='assist'?(pad?'X / A':'Space / Shift'):(pad?'X':'Space'),primary==='fire'?(id==='mustang'?'Fire wing guns · hold':'Hold to fire'):primary==='drop'?'Drop bombs · hold for salvo':label],
    primary!=='assist'&&[pad?'A':'Shift',assist],[pad?'B':'Y',exit],
    gear&&[pad?'Y':'G','Landing gear'],!pad&&gear&&['F','Flaps'],
    !pad&&primary==='drop'&&['O','Drop camera'],
    !pad&&id==='b52'&&['U','Nuclear bomb · one per flight · avoid the blast'],
    !pad&&jet&&[', .','Nozzles forward / down'],!pad&&jet&&['Shift + X / Z','Hover climb / descend'],
    !pad&&rocket&&['U','Auto coast · 1 / 4 / 12×']);
  const motion=group('move','Flight',
    [pad?'LS ↕':'W S',pitch],[pad?'LS ↔':'A D',heli?'Bank':'Roll'],[pad?'LB RB':'Q E',heli?'Pedals':'Rudder'],
    [pad?'RT LT':'X Z',power+' + / −'],[pad?'RT':'X','Hold for 125%, then 150%'],
    pad&&(heli||jet)&&['RS ↔','Pedals'],!pad&&['↑ ↓ ← →','Pitch / roll'],!pad&&['I','Invert pitch']);
  return pad?[action,motion]:[action,motion,camera,system];
}

function renderGroup({icon,title,rows}){
  return `<section><h2><svg viewBox="0 0 24 24"><path d="${icons[icon]}"/></svg>${title}</h2>`+
    rows.map(([keys,label])=>`<div class="binding"><span>${label}</span><b>${keys.split(' ').map((k,i)=>k==='/'||(k==='+'&&i>0)?k:`<kbd>${k}</kbd>`).join('')}</b></div>`).join('')+'</section>';
}

export function setupControls({input,jump,chase,phys,setPaused,ready}){
  const get=id=>document.getElementById(id);
  const dialog=get('help'),toggle=get('controls-toggle'),camera=get('camera-tools');
  const {plane:id,aircraftName}=document.documentElement.dataset;
  const devices=dialog.querySelectorAll('[data-pad]');
  let resume=false,timer,context;
  function hide(){
    clearTimeout(timer);
    camera.classList.remove('revealed');
  }
  function delay(){
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(!camera.matches(':hover,:focus-within'))hide();
    },2200);
  }
  window.addEventListener('pointermove',e=>{
    if(e.pointerType!=='mouse'||!ready()||dialog.open||jump.active)return;
    if(e.buttons&&!camera.contains(e.target))return hide();
    camera.classList.add('revealed');
    delay();
  });
  camera.addEventListener('pointerleave',delay);
  camera.addEventListener('focusout',delay);
  window.addEventListener('blur',hide);
  function showDevice(pad){
    for(const button of devices)button.setAttribute('aria-pressed',String(!!Number(button.dataset.pad)===pad));
    const groups=guideGroups(id,context,pad);
    const note=pad?(groups.length?'Use the keyboard for camera and simulator controls.':'Use the keyboard and mouse in this mode.'):
      context.jump||context.free?'':'Above 125% power, engine damage starts after 5 seconds.';
    get('guide-body').innerHTML=groups.map(renderGroup).join('')+(note?'<p>'+note+'</p>':'');
    dialog.scrollTop=0;
  }
  for(const button of devices)button.onclick=()=>showDevice(button.dataset.pad==='1');
  function open(){
    if(!ready()||dialog.open)return;
    hide();
    context={jump:jump.active?jump.stats():null,free:chase.free,invert:input.invertY};
    resume=!input.paused;
    input.clearActions();
    setPaused(true);
    get('guide-title').textContent=aircraftName;
    get('guide-mode').textContent=context.jump?.end||context.jump?.state||
      (chase.free?'Free camera':phys.crashed?'Crashed':phys.grounded?'On the ground':phys.attached?'Attached to B-52':'In flight');
    get('guide-art').innerHTML=illustration(id,context.jump,chase.free);
    get('guide-status').textContent=resume?'Flight paused':'Stays paused';
    showDevice(false);
    dialog.showModal();
  }
  function close(){
    if(!dialog.open)return;
    dialog.close();
    toggle.blur();
    input.clearActions();
    if(resume&&!document.hidden)setPaused(false);
    resume=false;
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)resume=false;});
  input.onHelp=open;
  toggle.onclick=open;
  get('guide-close').onclick=close;
  dialog.oncancel=e=>{e.preventDefault();close();};
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
  });
  // Keep the hangar, zoom and flight shortcuts out of a modal session.
  window.addEventListener('keydown',e=>{
    if(!dialog.open)return;
    e.stopImmediatePropagation();
    if(e.code==='Escape'||(e.code==='KeyH'&&!e.altKey&&!e.ctrlKey&&!e.metaKey)){
      e.preventDefault();
      if(!e.repeat)close();
    }
  },true);
}
