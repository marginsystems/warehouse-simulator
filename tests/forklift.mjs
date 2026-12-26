import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';

const args=['--mute-audio','--no-sandbox'];
if(process.env.MERGESTORM_BOX==='1')args.push('--use-gl=angle','--use-angle=gl-egl','--ignore-gpu-blocklist');
assert(args.includes('--mute-audio'));
mkdirSync('qa/forklift',{recursive:true});
const browser=await chromium.launch({args});
try{
  const page=await browser.newPage({viewport:{width:1024,height:640},hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>{errors.push(String(e));console.error(e)});
  page.on('response',r=>{if(!r.ok())errors.push(r.url()+' '+r.status())});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());console.log(m.text().slice(0,200))});
  page.setDefaultTimeout(210000);
  const shot=async name=>page.screenshot({path:'qa/forklift/'+name+'.jpg',quality:94});
  const waitTask=t=>page.waitForFunction(t=>document.getElementById('task').textContent===t,t);
  async function hold(k,until){
    await page.keyboard.down(k);
    try{await until()}finally{await page.keyboard.up(k)}
  }
  await page.goto(process.argv[2]||'http://127.0.0.1:8128/?muted=1');
  await page.waitForSelector('#hud');
  await shot('receiving');
  await page.tap('#mount');
  await page.waitForSelector('#raise');
  await shot('cab');
  await page.setViewportSize({width:390,height:844});
  await shot('phone');
  await page.setViewportSize({width:840,height:510});
  await hold('w',()=>waitTask('Raise forks'));
  await page.keyboard.press('c');
  await shot('aligned');
  await page.keyboard.press('c');
  const b=await page.locator('#raise').boundingBox();
  await page.mouse.move(b.x+b.width/2,b.y+b.height/2);
  await page.mouse.down();
  await page.waitForFunction(()=>parseInt(document.querySelector('#liftHeight').textContent)>32);
  await page.mouse.up();
  await shot('carrying');
  const map=await page.locator('#map').boundingBox();
  for(const marker of await page.locator('.tag:visible').all()){
    const r=await marker.boundingBox();
    if(r)assert(r.x>=map.x+map.width||r.x+r.width<=map.x||r.y>=map.y+map.height||r.y+r.height<=map.y,'Marker covers map');
  }
  await page.keyboard.press('Escape');
  await page.waitForSelector('#dialog');
  await page.click('#resume');
  await page.keyboard.press('c');
  await hold('w',()=>waitTask('Lower onto pad'));
  await page.keyboard.down('Space');
  await page.waitForFunction(()=>document.getElementById('speed').textContent==='0.0');
  await page.keyboard.up('Space');
  await hold('q',()=>waitTask('Reverse clear'));
  await shot('lowered');
  await hold('s',()=>page.waitForFunction(()=>document.getElementById('score').textContent==='1 / 3'));
  await page.keyboard.down('Space');
  await page.waitForFunction(()=>document.getElementById('speed').textContent==='0.0');
  await page.keyboard.up('Space');
  await shot('sent');
  await page.keyboard.down('q');
  await page.waitForFunction(()=>parseInt(document.querySelector('#liftHeight').textContent)===8);
  await page.keyboard.up('q');
  await page.keyboard.press('f');
  await page.waitForSelector('#raise',{state:'hidden'});
  await shot('exit');
  await page.keyboard.press('f');
  await page.waitForSelector('#raise');
  assert.equal(await page.innerText('#score'),'1 / 3');
  await page.click('#pause');await page.click('#resetTruck');
  await page.waitForFunction(()=>document.getElementById('score').textContent==='0 / 3');
  await page.click('#pause');await page.click('#restart');
  await page.waitForSelector('#raise',{state:'hidden'});
  await page.keyboard.press('e');await page.waitForSelector('#choices');
  const dock=await page.textContent('#stamp');
  await page.keyboard.press(String('ABC'.indexOf(dock)+1));
  await page.waitForFunction(()=>document.getElementById('score').textContent==='1 / 6');
  assert.deepEqual(errors,[]);
  console.log('Forklift, foot delivery and restart passed');
}finally{await browser.close()}
