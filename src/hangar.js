import {flightActions} from './input.js';
const url=new URL(location.href);
const aircraft=url.searchParams.get('plane');
let loading=false;
function fly(id){
  if(loading)return;
  loading=true;
  document.getElementById('hangar')?.remove();
  document.documentElement.dataset.plane=id;
  const {primary,label,assist,exit}=flightActions(id);
  const main=document.getElementById('primary-key'),secondary=document.getElementById('secondary-key');
  main.innerHTML='<kbd>Space</kbd> '+(primary==='assist'?'or <kbd>Shift</kbd> ':'Primary · ')+label;
  secondary.hidden=primary==='assist';
  if(!secondary.hidden)secondary.innerHTML='<kbd>Shift</kbd> Secondary · '+assist;
  document.getElementById('exit-key').innerHTML='<kbd>Y</kbd> '+exit;
  const special=document.getElementById('special-key');
  special.hidden=id!=='b17'&&id!=='b52'&&id!=='harrier';
  if(id==='b17'||id==='b52')special.innerHTML='<kbd>O</kbd> Drop camera';
  if(id==='harrier')special.innerHTML='<kbd>,</kbd><kbd>.</kbd> Nozzles';
  if(id==='x15'){
    special.hidden=false;
    special.innerHTML='<kbd>X</kbd><kbd>Z</kbd> Thrust 40–100% · Hold X 125/150%  ·  <kbd>U</kbd> Auto coast 1/4/12×';
    for(const key of document.querySelectorAll('#help kbd')){
      if(key.textContent==='T')key.parentElement.lastChild.textContent=' Next final';
      if(key.textContent==='L')key.parentElement.lastChild.textContent=' Main final';
    }
  }
  if(id==='xe285'){
    const labels={W:' Cyclic',A:' Bank',Q:' Pedals',X:' Collective +/−'};
    for(const key of document.querySelectorAll('#help > .keys span.flight-keys')){
      const label=labels[key.querySelector('kbd')?.textContent];
      if(label)key.lastChild.textContent=label;
    }
  }
  function back(){
    url.searchParams.delete('plane');
    location.replace(url.href);
  }
  document.getElementById('hangar-back').onclick=back;
  window.addEventListener('keydown',e=>{
    if(!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.code==='KeyN'&&!e.target.closest('input,textarea,select,[contenteditable]'))back();
  });
  import('./main.js').catch(error=>{
    console.error(error);
    const status=document.getElementById('prep-status');
    if(status)status.textContent='Flight could not start · N to return';
  });
}

const fleet=[
  ['mustang','P-51D Mustang','Single prop  ·  Agile'],
  ['a10','A-10 Warthog','Twin jet  ·  Hold Space to fire'],
  ['flyer','Wright Flyer','Kitty Hawk  ·  1903'],
  ['b17','B-17 Flying Fortress','Four props  ·  Space to drop'],
  ['u2','Lockheed U-2S','Dragon Lady  ·  70,000 ft'],
  ['xe285','Mosquito XE285','Helicopter  ·  Single seat'],
  ['harrier','AV-8B Harrier II','Jump jet  ·  Vertical takeoff'],
  ['x15','North American X-15','Rocket  ·  Space to release'],
  ['b52','B-52 Stratofortress','Eight jets  ·  Space to drop']
];
if(fleet.some(([id])=>id===aircraft))fly(aircraft);
else{
  const menu=document.createElement('main');
  menu.id='hangar';
  menu.innerHTML=`
    <style>
    #hangar{position:fixed;inset:0;z-index:110;overflow:auto;display:flex;color:#f5f8fc;background:
      radial-gradient(ellipse at 50% 35%,#203f56 0%,transparent 73%),linear-gradient(180deg,#0b1928,#060e17);
      font:16px system-ui,Arial,sans-serif}
    #hangar section{margin:auto;width:min(1320px,94%,157vh);padding:36px 0}
    #hangar header,#hangar small,#hangar footer,#hangar kbd{font:600 12px ui-monospace,Consolas,monospace;letter-spacing:1.75px}
    #hangar header{display:flex;align-items:center;gap:14px;color:#ffcf77;letter-spacing:4px}
    #hangar header:after{content:'';flex:1;height:1px;background:#a2c6e441}
    #hangar h1{font-size:clamp(28px,4.2vw,52px);font-weight:550;letter-spacing:-.043em;margin:19px 0 30px}
    #hangar .fleet{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(12px,1.6vw,24px)}
    #hangar button{cursor:pointer;position:relative;text-align:left;overflow:hidden;padding:0;
      color:inherit;border:1px solid #aac8dc4f;border-radius:16px;background:#112235;transition:.24s}
    #hangar .art{position:relative;display:block;background:radial-gradient(ellipse at 60% 48%,#7295aa,#34566e 70%,#254158);
      overflow:hidden}
    #hangar .art:before{content:'';position:absolute;inset:0;background-image:linear-gradient(#c0d8e210 1px,transparent 1px),linear-gradient(90deg,#c0d8e210 1px,transparent 1px);background-size:38px 38px}
    #hangar :is(img,canvas){position:relative;width:100%;aspect-ratio:138/78;object-fit:contain;display:block;filter:drop-shadow(3px 16px 10px #06152280);transition:transform .35s ease}
    #hangar kbd{position:absolute;top:15px;left:15px;background:#0a1c2eb3;border:1px solid #cce3f970;color:#f7fbff;
      padding:6px 9px;border-radius:6px;letter-spacing:0}
    #hangar .meta{display:block;padding:24px 6%;position:relative}
    #hangar strong{display:block;font:600 clamp(17px,1.32vw,21px) system-ui;letter-spacing:-.025em}
    #hangar small{display:block;font-size:11px;color:#bad3e9;margin-top:8px;letter-spacing:.6px}
    #hangar .go{position:absolute;right:6%;top:50%;transform:translateY(-50%);color:#ffd17e;font-size:30px}
    #hangar button:is(:hover,:focus-visible){outline:2px solid #ffd17e;outline-offset:3px;background:#1a3248}
    #hangar button:is(:hover,:focus-visible) :is(img,canvas){transform:translateY(-3%) scale(1.05)}
    #hangar footer{color:#aac2d5;margin-top:24px;font-weight:400;letter-spacing:.5px}
    @media(max-width:1510px){#hangar small{font-size:10px;letter-spacing:.5px}#hangar .go{display:none}}
    @media(max-width:1120px){#hangar .fleet{grid-template-columns:repeat(3,minmax(0,1fr))}#hangar section{max-width:960px}#hangar .meta{padding:14px 6%}}
    @media(min-width:821px) and (max-height:820px){#hangar section{padding:14px 0;width:min(94%,122vh)}#hangar .meta{padding:12px 6%}#hangar h1{font-size:34px;margin:6px 0 16px}#hangar footer{margin-top:12px}}
    @media(min-width:601px) and (max-width:820px){#hangar .fleet{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:600px){#hangar .fleet{grid-template-columns:1fr;gap:12px}#hangar section{max-width:440px;padding:20px 0}
      #hangar .meta{padding:10px 5%}#hangar h1{margin:12px 0 16px}#hangar :is(img,canvas){max-height:12vh}#hangar footer{margin-top:14px}
      #hangar strong{font-size:20px}#hangar small{margin-top:4px}#hangar .go{display:block}}
    @media(min-width:821px){
      #hangar section{width:min(94%,122vh,1280px);padding:1.6vh 0}
      #hangar .fleet{gap:1.45vh}
      #hangar .art{height:clamp(99px,16.9vh,218px)}
      #hangar :is(canvas,img){height:100%;object-fit:contain}
      #hangar .meta{padding:1.1vh 5%}
      #hangar h1{font-size:clamp(26px,4.1vh,52px);margin:1vh 0 2vh}
      #hangar strong{font-size:clamp(16px,2.1vh,23px)}
      #hangar small{margin-top:3px;font-size:clamp(10px,1.3vh,12px);letter-spacing:1px}
      #hangar footer{margin-top:1.8vh}
    }
    @media(prefers-reduced-motion:reduce){#hangar img,#hangar button{transition:none}}
    </style>
    <section>
      <header><svg width="51" height="22" viewBox="0 0 51 22" fill="currentColor" aria-hidden="true"><path d="M0 4h18l7.5 9L33 4h18L30 15l-4.5 6-4.5-6ZM22 4l3.5-4L29 4l-3.5 4Z"/></svg>FEEL OF FLIGHT</header>
      <h1>Choose your aircraft</h1>
      <div class="fleet">${fleet.map(([id,name,desc],i)=>`<button data-plane="${id}" type="button" aria-keyshortcuts="${i+1}">
        <span class="art">${(id==="b52"||id==="x15"||id==="xe285"||id==="harrier") ? '<canvas width="690" height="390" aria-hidden="true"></canvas>' : `<img src="./assets/hangar-${id}.${id==="u2"?"png":"webp"}" alt="">`}<kbd>${i+1}</kbd></span>
        <span class="meta"><strong>${name}</strong><small>${desc.toUpperCase()}</small><span class="go" aria-hidden="true">→</span></span>
      </button>`).join('')}</div>
      <footer>Space primary  ·  Shift brake / hover  ·  Y exit aircraft  ·  Space open parachute  ·  N hangar</footer>
    </section>`;
  document.body.append(menu);
  import('./mosquito.js').then(m=>m.preview(menu.querySelector('[data-plane=xe285] canvas'))).catch(console.warn);
  import('./b52.js').then(m=>m.preview(menu.querySelector('[data-plane=b52] canvas'))).catch(console.warn);
  import('./x15.js').then(m=>m.preview(menu.querySelector('[data-plane=x15] canvas'))).catch(console.warn);
  import('./harrier.js').then(m=>m.preview(menu.querySelector('[data-plane=harrier] canvas'))).catch(console.warn);
  function choose(id){
    window.removeEventListener('keydown',select);
    fly(id);
  }
  for(const button of menu.querySelectorAll('button'))button.onclick=()=>choose(button.dataset.plane);
  function select(e){
    if(e.ctrlKey||e.altKey||e.metaKey||e.repeat)return;
    const choice=fleet[Number(e.key)-1];
    if(choice){
      e.preventDefault();
      choose(choice[0]);
    }
  }
  window.addEventListener('keydown',select);
}
