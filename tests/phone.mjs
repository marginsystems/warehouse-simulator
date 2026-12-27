// The game as a phone gets it: which files, how much memory, and every control under a finger in four window shapes.
// node tests/phone.mjs [folder] [memory|touch]
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {clock,iphone,launch,probe,serve} from './stage.mjs';
import {pace} from '../src/phone.js';

const [folder='dist',part='all']=process.argv.slice(2);
mkdirSync('qa/phone',{recursive:true});
const site=await serve(folder),browser=await launch();
const watch=(page,errors)=>{
  page.setDefaultTimeout(240000);
  page.on('pageerror',e=>{errors.push(String(e));console.error(e)});
  page.on('console',m=>{
    if(!['error','warning'].includes(m.type())||/GPU stall|GL Driver/.test(m.text()))return;
    if(m.type()==='error')errors.push(m.text());
    console.log(m.text().slice(0,300));
  });
  page.on('response',r=>{if(!r.ok()&&!r.url().startsWith('blob:'))errors.push(r.url()+' '+r.status())});
};
const ready=page=>page.waitForFunction(()=>document.querySelector('#boot').hidden||!document.querySelector('#again').hidden,null,{polling:100});

async function memory(){
  const errors=[],context=await browser.newContext({...iphone,viewport:{width:430,height:739}}),page=await context.newPage();
  watch(page,errors);
  await page.addInitScript(probe);
  const net=await context.newCDPSession(page);
  await net.send('Network.enable');
  await net.send('Network.emulateNetworkConditions',{offline:false,latency:40,downloadThroughput:10e6/8,uploadThroughput:5e6/8});
  await page.addInitScript(()=>{
    window.seen=[];
    addEventListener('DOMContentLoaded',()=>new MutationObserver(()=>{
      const t=document.querySelector('#progress .said:last-child')?.textContent;
      if(t&&t!==seen.at(-1)?.[0])seen.push([t,Math.round(performance.now())]);
    }).observe(document.querySelector('#boot'),{subtree:true,childList:true,characterData:true}));
  });
  const start=Date.now();
  await page.goto(site.url);
  assert(await page.evaluate(()=>matchMedia('(pointer: coarse)').matches),'The page must see a touch screen');
  await ready(page);
  const seconds=(Date.now()-start)/1000,held=await page.evaluate(()=>held.tell(14));
  const pixels=await page.evaluate(()=>{const c=document.querySelector('#viewport');return c.width*c.height});
  const bytes=site.served.reduce((n,[,s])=>n+s,0);
  console.log('PHONE',JSON.stringify({megabytes:+(bytes/1048576).toFixed(2),requests:site.served.length,seconds,pixels,...held},null,1));
  console.log('STEPS',JSON.stringify(await page.evaluate(()=>seen)));
  assert(site.served.every(([f])=>!f.startsWith('/assets/')||f.startsWith('/assets/phone/')||/grid|probes/.test(f)),'A phone loads only its own files');
  assert(pixels<=1.51e6);
  assert(bytes<15e6&&held.peak<200);
  assert.deepEqual(errors,[]);
  await context.close();
}

// Everything a finger can press, and everything it must not hide behind.
function audit(){
  const corner={left:0,top:0,right:86,bottom:46},out=[],shown=e=>{
    for(let p=e;p&&p!==document.documentElement;p=p.parentElement){const c=getComputedStyle(p);if(c.display==='none'||c.visibility==='hidden'||+c.opacity<.5)return false}
    const r=e.getBoundingClientRect();return r.width>0&&r.height>0;
  };
  const dialog=shown(document.querySelector('#dialog'));
  const name=e=>e.id||e.getAttribute('aria-label')||e.className;
  const hit=(a,b)=>a.left<b.right-.5&&a.right>b.left+.5&&a.top<b.bottom-.5&&a.bottom>b.top+.5;
  const controls=[...document.querySelectorAll(dialog?'#dialog button':'#hud button, #pad')].filter(shown);
  const plates=dialog?[]:[...document.querySelectorAll('#map,#gauges,aside,#ticket,#callout.on')].filter(shown);
  for(const e of controls){
    const r=e.getBoundingClientRect(),n=name(e);
    if(r.width<43.9||r.height<43.9)out.push(n+' is only '+r.width.toFixed(0)+' x '+r.height.toFixed(0));
    if(r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight)out.push(n+' runs off the screen');
    if(hit(r,corner))out.push(n+' is under the corner of the page around the game');
    const at=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    if(!e.contains(at))out.push(n+' is covered by '+name(at));
    if(e.id!=='pad'&&e.scrollWidth>e.clientWidth+1)out.push(n+' cuts its words');
    for(const o of controls)if(o!==e&&hit(r,o.getBoundingClientRect()))out.push(n+' overlaps '+name(o));
    for(const p of plates)if(!p.contains(e)&&hit(r,p.getBoundingClientRect()))out.push(n+' overlaps '+name(p));
  }
  for(const p of plates){
    const r=p.getBoundingClientRect();
    if(r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight)out.push(name(p)+' runs off the screen');
    if(hit(r,corner))out.push(name(p)+' is under the corner');
    for(const o of plates)if(o!==p&&hit(r,o.getBoundingClientRect()))out.push(name(p)+' overlaps '+name(o));
  }
  const task=document.querySelector('#task'),t=task.getBoundingClientRect();
  if(!dialog)for(const e of document.querySelectorAll('#action,#choices'))if(shown(e)&&hit(t,e.getBoundingClientRect())){
    const range=document.createRange();range.selectNodeContents(task);
    if(hit(range.getBoundingClientRect(),e.getBoundingClientRect()))out.push('task runs under '+e.id);
  }
  return {out,controls:controls.map(name)};
}
const shapes=[[430,739],[390,664],[844,340],[366,229]];

async function touch([width,height]){
  const label=width+'x'+height,errors=[],problems=[];
  const context=await browser.newContext({...iphone,viewport:{width,height}}),page=await context.newPage();
  watch(page,errors);
  await page.addInitScript(clock);await page.addInitScript(probe);
  const finger=await context.newCDPSession(page);
  const send=(type,points)=>finger.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y,id])=>({x,y,id}))});
  const middle=async sel=>{const b=await page.locator(sel).boundingBox();assert(b,sel+' is not on the screen');return [b.x+b.width/2,b.y+b.height/2]};
  const rest=[];   // fingers that stay down
  // Down, two pixels along, up.
  const still=()=>page.evaluate(()=>Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{}))));
  async function press(sel,hold){
    await still();
    const [x,y]=await middle(sel);
    await send('touchStart',[...rest,[x,y,7]]);await send('touchMove',[...rest,[x+2,y+1,7]]);
    if(hold)await hold();
    await send(rest.length?'touchMove':'touchEnd',rest);
    if(rest.length)await send('touchEnd',[]).then(()=>send('touchStart',rest));
  }
  const step=(n,look=false)=>page.evaluate(([n,look])=>step(n,look),[n,look]);
  async function until(what,limit=1800){
    for(let n=0;n<limit;n+=6){if(await page.evaluate(what))return;await step(6)}
    await step(1,true);await page.screenshot({path:`qa/phone/${label}-stuck.jpg`,quality:84,type:'jpeg'});
    throw Error(label+' waited in vain for '+what+' at '+await page.evaluate(()=>document.querySelector('#hud').innerText.replace(/\s+/g,' ')));
  }
  async function look(name){
    await step(2,true);await page.waitForTimeout(400);
    await still();
    const {out,controls}=await page.evaluate(audit);
    console.log(label,name,controls.join(' '),out.length?'PROBLEMS '+out.join('; '):'ok');
    problems.push(...out.map(o=>label+' '+name+': '+o));
    await page.screenshot({path:`qa/phone/${label}-${name}.jpg`,quality:84,type:'jpeg'});
  }
  const text=sel=>page.evaluate(sel=>document.querySelector(sel+' .said:last-child')?.textContent??document.querySelector(sel).textContent,sel);

  await page.goto(site.url,{waitUntil:'commit'});
  await page.waitForFunction(()=>{const t=document.querySelector('#progress')?.textContent;return /Unpacking|Switching/.test(t)},null,{polling:20}).catch(()=>{});
  await page.screenshot({path:`qa/phone/${label}-title.jpg`,quality:84,type:'jpeg'});
  await ready(page);
  const programs=await page.evaluate(()=>{held.playing=true;return held.programs});
  await step(40);await look('start');
  // On foot: lift, choose a dock, get it wrong once, finish the shift with taps alone.
  await press('#action');await until(()=>!document.querySelector('#choices').hidden);await look('carry');
  const wrong=1+(1+'ABC'.indexOf(await text('#stamp')))%3;
  await press(`#choices button:nth-child(${wrong})`);
  await until(()=>document.querySelector('#callout').classList.contains('on'));await look('wrong');
  assert(await page.evaluate(()=>!document.querySelector('#choices').hidden),'The docks are offered again after a wrong one');
  await press('#cam');await step(60);await press('#cam');await step(60);await look('close');await press('#cam');await step(60);
  await press('#pause');await step(2);await look('pause');
  await press('#resume');await page.waitForTimeout(500);
  assert(await page.evaluate(()=>document.querySelector('#dialog').hidden),'Resume leaves the pause panel');
  const send1=async()=>{
    await until(()=>!document.querySelector('#choices').hidden);
    await press(`#choices button:nth-child(${1+'ABC'.indexOf(await text('#stamp'))})`);
  };
  await send1();
  // Into the cab with an empty hand.
  await until(()=>/Lift|Return/.test(document.querySelector('#action .said:last-child')?.textContent)&&!document.querySelector('#action').disabled);
  await press('#mount');await until(()=>document.querySelector('#hud').classList.contains('driving'));
  await step(60);await look('drive');
  // The left thumb holds the stick, the right one works everything else.
  const [px,py]=await middle('#pad');
  rest.push([px,py-40,1]);await send('touchStart',rest);
  await until(()=>/Raise forks/.test(document.querySelector('#task').textContent));
  await press('#cam');await step(60);await press('#cam');await step(60);await press('#cam');await step(60);
  await send('touchEnd',[]);rest.length=0;await step(40);
  await press('#raise',()=>until(()=>parseInt(document.querySelector('#liftHeight').textContent)>30));
  await look('lifted');
  await press('#pause');await step(2);await look('pause-drive');
  await press('#resume');await page.waitForTimeout(500);await step(4);
  rest.push([px,py-40,1]);await send('touchStart',rest);
  await until(()=>/Lower onto pad/.test(document.querySelector('#task').textContent));
  await send('touchEnd',[]);rest.length=0;await step(60);
  await press('#lower',()=>until(()=>/Reverse clear/.test(document.querySelector('#task').textContent)));
  rest.push([px,py+40,1]);await send('touchStart',rest);
  await until(()=>document.querySelector('#score').textContent.startsWith('1'));
  await send('touchEnd',[]);rest.length=0;await step(40);
  await press('#lower',()=>until(()=>parseInt(document.querySelector('#liftHeight').textContent)===8));
  await look('sent');
  await press('#mount');await until(()=>!document.querySelector('#hud').classList.contains('driving'));await step(60);
  // The other five crates. A blocked path is part of the game, so walk around it by asking again.
  for(let k=1;k<6;k++){
    if(!await page.evaluate(()=>!document.querySelector('#choices').hidden)){
      await until(()=>!document.querySelector('#action').disabled);await press('#action');
    }
    await send1();
    await until(k<5?`document.querySelector('#score').textContent.startsWith('${k+1}')`:()=>!document.querySelector('#dialog').hidden,3000);
    await step(20);
  }
  await look('result');
  await press('#restart');await page.waitForTimeout(500);
  assert(await page.evaluate(()=>document.querySelector('#dialog').hidden),'A new shift starts from the result');
  await step(30);
  const after=await page.evaluate(()=>held.tell());
  console.log(label,'programs',programs,'then',after.programs,'graphics memory',after.peak);
  assert.equal(after.programs,programs,'Built during play: '+await page.evaluate(()=>held.late.join('\n')));
  assert.deepEqual([...problems,...errors],[]);
  // A taken picture and a dead line both leave a button that works.
  await page.evaluate(()=>document.querySelector('#viewport').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await page.waitForFunction(()=>!document.querySelector('#dialog').hidden,null,{polling:50});await look('lost');
  await page.keyboard.press('Escape');
  assert(await page.isVisible('#restart')&&!await page.isVisible('#resume'),'Only Load again leads on from a lost picture');
  assert.deepEqual(problems,[]);
  await page.route('**/crate.glb',route=>route.abort());
  await press('#restart');
  await page.waitForFunction(()=>!document.querySelector('#again').hidden,null,{polling:100});
  await page.waitForTimeout(1500);await still();
  const cover=await page.evaluate(()=>{
    const fits=e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight};
    const button=document.querySelector('#again'),words=document.querySelector('#progress');
    return {text:words.innerText.trim(),fits:fits(button)&&fits(words)&&fits(document.querySelector('#boot h1')),
      height:button.getBoundingClientRect().height,apart:words.getBoundingClientRect().bottom<=button.getBoundingClientRect().top};
  });
  console.log(label,'offline',JSON.stringify(cover));
  await page.screenshot({path:`qa/phone/${label}-offline.jpg`,quality:84,type:'jpeg'});
  assert(cover.text==='Could not load. Check your connection.'&&cover.fits&&cover.apart&&cover.height>=44,'The cover says that loading failed');
  await page.unroute('**/crate.glb');
  await press('#again');
  await page.waitForFunction(()=>document.querySelector('#again').hidden,null,{polling:50});await ready(page);
  assert(await page.evaluate(()=>document.querySelector('#boot').hidden),'Try again loads the game');
  await context.close();
}
// 30 frames a second is what an iPhone that saves power allows. Only a slower one gets fewer pixels.
function speed(){
  const after=rate=>{const p=pace(()=>{});for(let i=0;i<rate*30;i++)p.beat(1/rate);return p.share};
  assert.deepEqual([after(60),after(30),after(20)],[1,1,.72]);
}
const failed=[];
const run=async(name,job)=>{try{await job()}catch(e){failed.push(name);console.error('FAILED',name,e.message.slice(0,1500))}};
await run('speed',speed);
if(part!=='touch')await run('memory',memory);
if(part!=='memory')for(let k=0;k<shapes.length;k+=2)await Promise.all(shapes.slice(k,k+2).map(s=>run(s.join('x'),()=>touch(s))));
await browser.close();site.close();
console.log(failed.length?'Failed: '+failed.join(', '):'Phone checks passed');
process.exit(failed.length?1:0);
