import {loads,instruction,task,inBay} from './freight.js';
import {phone} from './device.js';
import {say} from './ease.js';

function drawMap(c,f,d,index){
  c.save();
  c.clearRect(0,0,352,396);
  c.translate(176,188);
  c.scale(22,22);
  c.fillStyle='#17252e';c.fillRect(-6.75,-7.3,13.5,15.6);
  c.strokeStyle='#5b6b72';c.lineWidth=.07;c.strokeRect(-6.75,-7.3,13.5,15.6);
  c.fillStyle='#58656b';
  for(const wall of f.truck.walls){
    c.save();c.translate(wall.x,wall.z);c.rotate(-wall.yaw);
    c.fillRect(-wall.w/2,-wall.d/2,wall.w,wall.d);
    c.restore();
  }
  c.font='bold 1.15px Arial';c.textAlign='center';
  d.pallets.forEach((p,i)=>{
    const pad=loads[i];
    c.fillStyle=pad.color;
    c.fillText(p.sent?'✓':pad.code,pad.x,-6.55);
    if(p.sent)return;
    c.strokeStyle=pad.color;c.lineWidth=.12;
    c.strokeRect(pad.x-1,pad.z-1,2,2);
    c.save();c.translate(p.x,p.z);c.rotate(-p.yaw);
    c.fillRect(-.5,-.72,1,1.44);
    if(i===index){
      c.strokeStyle='#fff';c.beginPath();c.arc(0,0,1.12,0,2*Math.PI);c.stroke();
    }
    c.restore();
  });
  c.translate(d.x,d.z);c.rotate(-d.yaw);
  c.fillStyle='#ffcd36';c.strokeStyle='#0a0f11';c.lineWidth=.10;
  c.fillRect(-.61,-.44,1.22,2.25);c.strokeRect(-.61,-.44,1.22,2.25);
  c.fillStyle='#fff';
  c.beginPath();c.moveTo(0,-1.28);c.lineTo(.5,.22);c.lineTo(-.5,.22);c.closePath();c.fill();c.stroke();
  c.restore();
}
export function createDashboard(){
  const $=id=>document.getElementById(id);
  const map=$('map').getContext('2d');
  const stamp=$('stamp'),bars=$('bars'),mount=$('mount');
  const hints=$('keys').innerHTML;
  const name=mount.querySelector('span'),callout=$('callout');
  const marks=loads.map(dock=>{
    const b=document.createElement('div');
    b.className='tag';b.textContent=dock.title;
    b.style.setProperty('--t',dock.color);b.hidden=true;
    $('tags').appendChild(b);return b;
  });
  // Keep projected load markers clear of the map, gauges and controls.
  // Only measure panel positions on layout changes, never per rendered frame.
  const panels=[...document.querySelectorAll('#hud > header, aside, #mount, #map, #gauges, #hydraulics, #pad, #ticket, #cam, #pause')];
  let reserved=[],message=null;
  const layout=new ResizeObserver(()=>{
    reserved=panels.map(panel=>panel.getBoundingClientRect()).filter(box=>box.width&&box.height);
    message=callout.getBoundingClientRect();
  });
  for(const panel of [...panels,callout,$('hud')])layout.observe(panel);
  const free=(p,w=48,up=28,down=23)=>{
    const x=(1+p.x)*innerWidth/2,y=(1-p.y)*innerHeight/2;
    const taken=r=>x>r.left-w&&x<r.right+w&&y>r.top-up&&y<r.bottom+down;
    return !reserved.some(taken)&&!(phone&&message&&callout.classList.contains('on')&&taken(message));
  };
  // The words stay while the plate fades away.
  function call(text){
    callout.classList.toggle('on',!!text);
    if(text)say(callout,text);
  }
  let showing;
  function mode(driving){
    if(showing===driving)return;
    showing=driving;
    $('hud').classList.toggle('driving',driving);
    $('instruments').hidden=!driving;
    say($('units'),driving?'PALLETS':'SHIPMENTS');
    say(name,driving?'Exit':'Forklift');
    mount.setAttribute('aria-label',driving?'Exit forklift':'Enter forklift');
    $('keys').innerHTML=driving?'<kbd>WASD</kbd> Drive &nbsp; <kbd>Space</kbd> Brake &nbsp; <kbd>C</kbd> View':hints;
    bars.innerHTML='<i></i>'.repeat(driving?3:6);
    for(const m of marks)m.hidden=true;
    call('');
    $('action').hidden=$('choices').hidden=driving;
  }
  function render(f,d,point,camera,time){
    const i=task(f),goal=loads[i],loaded=f.truck.loaded>=0;
    const title=instruction(f);
    drawMap(map,f,d,i);
    $('timer').textContent=time;
    $('speed').textContent=(d.speed<-.01?'R ':'')+Math.abs(d.speed*3.6).toFixed(1);
    $('liftHeight').textContent=Math.round(100*d.lift)+' cm';
    $('score').textContent=f.done+' / 3';
    [...bars.children].forEach((b,k)=>b.classList.toggle('sent',k<f.done));
    stamp.style.background=goal?.color||'#ffcf40';
    say(stamp,goal?.code||'✓');
    say($('detail'),goal?(loaded?'ON FORKS':'FREIGHT')+'   /   DOCK '+goal.code:'FREIGHT COMPLETE');
    say($('task'),title);
    call(f.remaining>0?f.banner:'');
    marks.forEach((m,k)=>{
      const p=d.pallets[k];
      m.hidden=true;
      if(k!==i||p.sent||inBay(p,k)||f.truck.engaged===i)return;
      const t=loaded?goal:p;
      point.set(t.x,loaded?1.4:1,t.z).project(camera);
      if(Math.abs(point.x)>.87||Math.abs(point.y)>.65||Math.abs(point.z)>1)return;
      if(!free(point))return;
      m.hidden=false;
      m.textContent=loaded?goal.title:'Pallet '+goal.code;
      m.style.left=(1+point.x)*50+'%';m.style.top=(1-point.y)*50+'%';
    });
  }
  return {mode,render,call,free};
}
