// Words and signs change with a short spring instead of from one frame to the next.
const calm=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const last=new WeakMap();
let spring;
function timing(ms){
  if(spring===undefined){
    const raw=getComputedStyle(document.documentElement).getPropertyValue('--spring');
    spring=CSS.supports('transition-timing-function',raw)?raw:'ease-out';
  }
  return {duration:ms,easing:spring,fill:'both'};
}
export function say(el,text){
  if(last.get(el)===text)return;
  const first=!last.has(el),old=el.querySelector(':scope > .said');
  last.set(el,text);
  const now=document.createElement('span');
  now.className='said';now.textContent=text;
  if(!old||first||calm){el.replaceChildren(now);return}
  el.querySelectorAll(':scope > .gone').forEach(e=>e.remove());
  old.className='gone';old.setAttribute('aria-hidden','true');
  el.append(now);
  now.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{...timing(320),fill:'none'});
  old.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-6px)'}],timing(200)).finished
    .then(()=>old.remove(),()=>old.remove());
}

// Fingers press on release, wherever within the control's edge they end up. A browser makes no
// click for a second finger, and the first one is usually on the stick.
export function tap(el,act){
  let id=null;
  el.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch'||el.disabled||id!==null)return;
    id=e.pointerId;el.setPointerCapture(id);el.classList.add('held');
  });
  const drop=()=>{id=null;el.classList.remove('held')};
  el.addEventListener('pointerup',e=>{
    if(e.pointerId!==id)return;
    drop();
    const b=el.getBoundingClientRect(),edge=14;
    if(!el.disabled&&e.clientX>b.left-edge&&e.clientX<b.right+edge&&e.clientY>b.top-edge&&e.clientY<b.bottom+edge)act();
  });
  el.addEventListener('pointercancel',e=>{if(e.pointerId===id)drop()});
  el.addEventListener('touchend',e=>{if(e.cancelable)e.preventDefault()});
  el.addEventListener('click',act);
}
