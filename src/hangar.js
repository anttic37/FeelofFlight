import {illustration} from './controls.js';
const url=new URL(location.href);
const aircraft=url.searchParams.get('plane');
let loading=false;
function fly(id){
  if(loading)return;
  loading=true;
  document.getElementById('hangar')?.remove();
  document.documentElement.dataset.plane=id;
  document.documentElement.dataset.aircraftName=fleet.find(([key])=>key===id)[1];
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
    if(status)status.innerHTML='Flight could not start · <kbd>N</kbd> Return';
  });
}

const fleet=[
  ['mustang','P-51D Mustang','Fighter  ·  Six wing guns'],
  ['a10','A-10 Warthog','Twin jet  ·  Close air support'],
  ['flyer','Wright Flyer','Kitty Hawk  ·  1903'],
  ['b17','B-17 Flying Fortress','Four props  ·  Heavy bomber'],
  ['u2','Lockheed U-2S','Dragon Lady  ·  70,000 ft'],
  ['xe285','Mosquito XE285','Helicopter  ·  Single seat'],
  ['harrier','AV-8B Harrier II','Jump jet  ·  Vertical takeoff'],
  ['x15','North American X-15','Rocket  ·  Air launch'],
  ['b52','B-52 Stratofortress','Heavy bomber  ·  Nuclear option']
];
if(fleet.some(([id])=>id===aircraft))fly(aircraft);
else{
  const menu=document.createElement('main');
  menu.id='hangar';
  menu.innerHTML=`
    <section>
      <header>
        <div class="brand"><svg width="40" height="21" viewBox="0 0 51 22" fill="currentColor" aria-hidden="true"><path d="M0 4h18l7.5 9L33 4h18L30 15l-4.5 6-4.5-6ZM22 4l3.5-4L29 4l-3.5 4Z"/></svg>Feel of Flight</div>
        <h1>Choose your aircraft</h1>
        <div class="drawing" aria-hidden="true"></div>
        <div class="inventory">Hangar <b>0${fleet.length} aircraft</b></div>
      </header>
      <div class="fleet">${fleet.map(([id,name,desc],i)=>`<button data-plane="${id}" type="button" aria-keyshortcuts="${i+1}">
        <span class="art"><img src="./assets/hangar-${id}.${id==='u2'?'png':'webp'}" alt=""><kbd>${i+1}</kbd></span>
        <span class="meta"><strong>${name}</strong><small>${desc}</small>
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>
        </span>
      </button>`).join('')}</div>
      <footer><span><kbd>1</kbd> – <kbd>9</kbd> &nbsp;Choose aircraft</span><span><kbd>H</kbd> &nbsp;Controls in flight</span></footer>
    </section>`;
  document.body.append(menu);
  const buttons=Array.from(menu.querySelectorAll('button'));
  const drawing=menu.querySelector('.drawing');
  function highlight(button){
    if(drawing.dataset.id===button.dataset.plane)return;
    drawing.dataset.id=button.dataset.plane;
    drawing.innerHTML=illustration(button.dataset.plane);
  }
  highlight(buttons[0]);
  for(const button of buttons){
    button.onpointerenter=button.onfocus=()=>highlight(button);
    button.onclick=()=>choose(button.dataset.plane);
  }
  function choose(id){
    window.removeEventListener('keydown',select);
    fly(id);
  }
  function select(e){
    if(e.ctrlKey||e.altKey||e.metaKey||e.repeat)return;
    const choice=fleet[Number(e.key)-1];
    if(choice){
      e.preventDefault();
      choose(choice[0]);
    }else if(e.key.startsWith('Arrow')){
      const columns=getComputedStyle(menu.querySelector('.fleet')).gridTemplateColumns.split(' ').length;
      const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns}[e.key];
      const index=buttons.indexOf(document.activeElement);
      e.preventDefault();
      buttons[index<0?0:(index+delta+buttons.length)%buttons.length].focus();
    }
  }
  window.addEventListener('keydown',select);
}
