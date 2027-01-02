import {loads,instruction,task,inBay} from './freight.js';
import {phone} from './device.js';
import {say} from './ease.js';

function paintBackdrop(walls){
  const el=document.createElement('canvas');
  el.width=352;el.height=396;
  const c=el.getContext('2d');
  c.translate(176,188);c.scale(22,22);
  c.fillStyle='#17252e';c.fillRect(-6.75,-7.3,13.5,15.6);
  c.strokeStyle='#5b6b72';c.lineWidth=.07;c.strokeRect(-6.75,-7.3,13.5,15.6);
  c.fillStyle='#58656b';
  for(const wall of walls){
    c.save();c.translate(wall.x,wall.z);c.rotate(-wall.yaw);
    c.fillRect(-wall.w/2,-wall.d/2,wall.w,wall.d);
    c.restore();
  }
  return el;
}
function drawMap(c,backdrop,d,index){
  c.save();
  c.clearRect(0,0,352,396);
  c.drawImage(backdrop,0,0);
  c.translate(176,188);
  c.scale(22,22);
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
  const hud=$('hud'),instruments=$('instruments'),units=$('units'),keysEl=$('keys');
  const action=$('action'),choices=$('choices'),timerEl=$('timer'),speedEl=$('speed');
  const liftEl=$('liftHeight'),scoreEl=$('score'),detailEl=$('detail'),taskEl=$('task');
  const map=$('map').getContext('2d');
  const stamp=$('stamp'),bars=$('bars'),mount=$('mount');
  const hints=keysEl.innerHTML;
  const name=mount.querySelector('span'),callout=$('callout');
  const marks=loads.map(dock=>{
    const b=document.createElement('div');
    b.className='tag';b.textContent=dock.title;
    b.style.setProperty('--t',dock.color);b.hidden=true;
    $('tags').appendChild(b);return b;
  });
  const markState=loads.map(dock=>({hidden:true,text:dock.title,left:'',top:''}));
  // Keep projected load markers clear of the map, gauges and controls.
  // Only measure panel positions on layout changes, never per rendered frame.
  const panels=[...document.querySelectorAll('#hud > header, aside, #mount, #map, #gauges, #hydraulics, #pad, #ticket, #cam, #pause')];
  let reserved=[],message=null;
  const layout=new ResizeObserver(()=>{
    reserved=panels.map(panel=>panel.getBoundingClientRect()).filter(box=>box.width&&box.height);
    message=callout.getBoundingClientRect();
  });
  for(const panel of [...panels,callout,hud])layout.observe(panel);
  const free=(p,w=48,up=28,down=23)=>{
    const x=(1+p.x)*innerWidth/2,y=(1-p.y)*innerHeight/2;
    const taken=r=>x>r.left-w&&x<r.right+w&&y>r.top-up&&y<r.bottom+down;
    return !reserved.some(taken)&&!(phone&&message&&callout.classList.contains('on')&&taken(message));
  };
  let lastCall;
  // The words stay while the plate fades away.
  function call(text){
    if(text===lastCall)return;
    lastCall=text;
    callout.classList.toggle('on',!!text);
    if(text)say(callout,text);
  }
  let showing,backdrop=null,mapDirty=true;
  const mapState=new Float64Array(4+loads.length*4);
  let lastTime,lastSpeed,lastLift,lastScore,lastBarsDone=-1,lastStampBg;
  function mode(driving){
    if(showing===driving)return false;
    showing=driving;
    hud.classList.toggle('driving',driving);
    instruments.hidden=!driving;
    say(units,driving?'PALLETS':'SHIPMENTS');
    say(name,driving?'Exit':'Forklift');
    mount.setAttribute('aria-label',driving?'Exit forklift':'Enter forklift');
    keysEl.innerHTML=driving?'<kbd>WASD</kbd> Drive &nbsp; <kbd>Space</kbd> Brake &nbsp; <kbd>C</kbd> View':hints;
    bars.innerHTML='<i></i>'.repeat(driving?3:6);
    lastTime=lastSpeed=lastLift=lastScore=lastStampBg=undefined;
    lastBarsDone=-1;mapDirty=true;
    for(let k=0;k<marks.length;k++){
      if(!markState[k].hidden){markState[k].hidden=true;marks[k].hidden=true}
    }
    call('');
    action.hidden=choices.hidden=driving;
    return true;
  }
  function render(f,d,point,camera,time){
    const i=task(f),goal=loads[i],loaded=f.truck.loaded>=0;
    const title=instruction(f);
    if(!backdrop)backdrop=paintBackdrop(f.truck.walls);
    let dirty=mapDirty;
    if(mapState[0]!==i){mapState[0]=i;dirty=true}
    if(mapState[1]!==d.x){mapState[1]=d.x;dirty=true}
    if(mapState[2]!==d.z){mapState[2]=d.z;dirty=true}
    if(mapState[3]!==d.yaw){mapState[3]=d.yaw;dirty=true}
    for(let k=0;k<d.pallets.length;k++){
      const p=d.pallets[k],o=4+k*4,sent=p.sent?1:0,px=p.sent?0:p.x,pz=p.sent?0:p.z,py=p.sent?0:p.yaw;
      if(mapState[o]!==sent){mapState[o]=sent;dirty=true}
      if(mapState[o+1]!==px){mapState[o+1]=px;dirty=true}
      if(mapState[o+2]!==pz){mapState[o+2]=pz;dirty=true}
      if(mapState[o+3]!==py){mapState[o+3]=py;dirty=true}
    }
    if(dirty){mapDirty=false;drawMap(map,backdrop,d,i)}
    if(time!==lastTime){lastTime=time;timerEl.textContent=time}
    const spd=(d.speed<-.01?'R ':'')+Math.abs(d.speed*3.6).toFixed(1);
    if(spd!==lastSpeed){lastSpeed=spd;speedEl.textContent=spd}
    const liftTxt=Math.round(100*d.lift)+' cm';
    if(liftTxt!==lastLift){lastLift=liftTxt;liftEl.textContent=liftTxt}
    const sc=f.done+' / 3';
    if(sc!==lastScore){lastScore=sc;scoreEl.textContent=sc}
    if(f.done!==lastBarsDone){
      lastBarsDone=f.done;
      const kids=bars.children;
      for(let k=0;k<kids.length;k++)kids[k].classList.toggle('sent',k<f.done);
    }
    const bg=goal?.color||'#ffcf40';
    if(bg!==lastStampBg){lastStampBg=bg;stamp.style.background=bg}
    say(stamp,goal?.code||'✓');
    say(detailEl,goal?(loaded?'ON FORKS':'FREIGHT')+'   /   DOCK '+goal.code:'FREIGHT COMPLETE');
    say(taskEl,title);
    call(f.remaining>0?f.banner:'');
    for(let k=0;k<marks.length;k++){
      const m=marks[k],st=markState[k],p=d.pallets[k];
      if(k!==i||p.sent||inBay(p,k)||f.truck.engaged===i){
        if(!st.hidden){st.hidden=true;m.hidden=true}
        continue;
      }
      const t=loaded?goal:p;
      point.set(t.x,loaded?1.4:1,t.z).project(camera);
      if(Math.abs(point.x)>.87||Math.abs(point.y)>.65||Math.abs(point.z)>1||!free(point)){
        if(!st.hidden){st.hidden=true;m.hidden=true}
        continue;
      }
      if(st.hidden){st.hidden=false;m.hidden=false}
      const text=loaded?goal.title:'Pallet '+goal.code;
      if(text!==st.text){st.text=text;m.textContent=text}
      const left=(1+point.x)*50+'%',top=(1-point.y)*50+'%';
      if(left!==st.left){st.left=left;m.style.left=left}
      if(top!==st.top){st.top=top;m.style.top=top}
    }
  }
  function reset(){
    mapDirty=true;
  }
  function dispose(){
    layout.disconnect();
    if(backdrop){backdrop.width=backdrop.height=0;backdrop=null}
  }
  return {mode,render,call,free,reset,dispose};
}
