const url=new URL(location.href);
const aircraft=url.searchParams.get('plane');
let loading=false;
function fly(id){
  if(loading)return;
  loading=true;
  document.getElementById('hangar')?.remove();
  document.documentElement.dataset.plane=id;
  const jumpKey=Array.from(document.querySelectorAll('#help kbd')).find(k=>k.textContent==='Y');
  if(jumpKey?.nextSibling?.nodeType===3)jumpKey.nextSibling.textContent=id==='flyer'?' Roll out':id==='b17'?' Belly exit':' Eject';
  const action=document.getElementById('pulse-key');
  action.hidden=id!=='a10'&&id!=='b17';
  if(id==='b17')action.innerHTML=' &nbsp; <kbd>U</kbd> drop · <kbd>O</kbd> follow drop';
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
  ['a10','A-10 Warthog','Twin jet  ·  Hold U to fire'],
  ['flyer','Wright Flyer','Kitty Hawk  ·  1903'],
  ['b17','B-17 Flying Fortress','Four props  ·  U to drop']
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
    #hangar section{margin:auto;width:min(1250px,92%);padding:36px 0}
    #hangar header,#hangar small,#hangar footer,#hangar kbd{font:600 12px ui-monospace,Consolas,monospace;letter-spacing:1.75px}
    #hangar header{display:flex;align-items:center;gap:14px;color:#ffcf77;letter-spacing:4px}
    #hangar header:after{content:'';flex:1;height:1px;background:#a2c6e441}
    #hangar h1{font-size:clamp(28px,4.2vw,52px);font-weight:550;letter-spacing:-.043em;margin:19px 0 30px}
    #hangar .fleet{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:clamp(12px,1.6vw,24px)}
    #hangar button{cursor:pointer;position:relative;text-align:left;overflow:hidden;padding:0;
      color:inherit;border:1px solid #aac8dc4f;border-radius:16px;background:#112235;transition:.24s}
    #hangar .art{position:relative;display:block;background:radial-gradient(ellipse at 60% 48%,#7295aa,#34566e 70%,#254158);
      overflow:hidden}
    #hangar .art:before{content:'';position:absolute;inset:0;background-image:linear-gradient(#c0d8e210 1px,transparent 1px),linear-gradient(90deg,#c0d8e210 1px,transparent 1px);background-size:38px 38px}
    #hangar img{position:relative;width:100%;aspect-ratio:138/78;object-fit:contain;display:block;filter:drop-shadow(3px 16px 10px #06152280);transition:transform .35s ease}
    #hangar kbd{position:absolute;top:15px;left:15px;background:#0a1c2eb3;border:1px solid #cce3f970;color:#f7fbff;
      padding:6px 9px;border-radius:6px;letter-spacing:0}
    #hangar .meta{display:block;padding:24px 6%;position:relative}
    #hangar strong{display:block;font:600 clamp(17px,1.58vw,22px) system-ui;letter-spacing:-.025em}
    #hangar small{display:block;font-size:11px;color:#bad3e9;margin-top:8px;letter-spacing:.6px}
    #hangar .go{position:absolute;right:6%;top:50%;transform:translateY(-50%);color:#ffd17e;font-size:30px}
    #hangar button:is(:hover,:focus-visible){outline:2px solid #ffd17e;outline-offset:3px;background:#1a3248}
    #hangar button:is(:hover,:focus-visible) img{transform:translateY(-3%) scale(1.05)}
    #hangar footer{color:#aac2d5;margin-top:24px;font-weight:400;letter-spacing:.5px}
    @media(max-width:1360px){#hangar small{font-size:10px;letter-spacing:.5px}#hangar .go{display:none}}
    @media(max-width:1050px){#hangar .fleet{grid-template-columns:repeat(2,minmax(0,1fr))}#hangar section{max-width:740px}#hangar .meta{padding:14px 6%}}
    @media(max-width:600px){#hangar .fleet{grid-template-columns:1fr;gap:12px}#hangar section{max-width:440px;padding:20px 0}
      #hangar .meta{padding:10px 5%}#hangar h1{margin:12px 0 16px}#hangar img{max-height:12vh}#hangar footer{margin-top:14px}
      #hangar strong{font-size:20px}#hangar small{margin-top:4px}#hangar .go{display:block}}
    @media(prefers-reduced-motion:reduce){#hangar img,#hangar button{transition:none}}
    </style>
    <section>
      <header><svg width="51" height="22" viewBox="0 0 51 22" fill="currentColor" aria-hidden="true"><path d="M0 4h18l7.5 9L33 4h18L30 15l-4.5 6-4.5-6ZM22 4l3.5-4L29 4l-3.5 4Z"/></svg>FEEL OF FLIGHT</header>
      <h1>Choose your aircraft</h1>
      <div class="fleet">${fleet.map(([id,name,desc],i)=>`<button data-plane="${id}" type="button" aria-keyshortcuts="${i+1}">
        <span class="art"><img src="./assets/hangar-${id}.webp" alt=""><kbd>${i+1}</kbd></span>
        <span class="meta"><strong>${name}</strong><small>${desc.toUpperCase()}</small><span class="go" aria-hidden="true">→</span></span>
      </button>`).join('')}</div>
      <footer>Y to jump  ·  Space to open parachute  ·  N to return to hangar</footer>
    </section>`;
  document.body.append(menu);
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
