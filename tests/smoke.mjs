import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('qa',{recursive:true});
const args=['--mute-audio','--no-sandbox','--use-gl=angle','--use-angle=gl-egl','--ignore-gpu-blocklist'];
assert(args.includes('--mute-audio'));
const browser=await chromium.launch({args});
try{
  const page=await browser.newPage({viewport:{width:1152,height:648}});
  const errors=[];
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());console.log(m.type(),m.text().slice(0,300))});
  page.on('pageerror',e=>{errors.push(String(e));console.error(e)});
  page.on('response',r=>{if(!r.ok())errors.push(r.url()+' '+r.status())});
  page.setDefaultTimeout(240000);
  const url=process.argv[2]||'http://127.0.0.1:8128/';
  await page.goto(url);
  const snap=name=>page.screenshot({path:'qa/'+name+'.jpg',quality:94});
  await page.waitForFunction(()=>document.querySelector('#boot').hidden||document.querySelector('#progress').textContent.includes('Unable'));
  assert.equal(await page.isVisible('#hud'),true,await page.textContent('#progress'));
  await snap('start');
  if(process.env.PREVIEW_ONLY) {
    await page.mouse.move(615,335);
    await page.mouse.down();
    await page.mouse.move(512,359);
    await page.mouse.up();
    await snap('angle');
    assert.deepEqual(errors,[]);
  } else {
  await page.keyboard.press('e');
  await page.waitForFunction(()=>!document.querySelector('#choices').hidden);
  await snap('carry');
  await page.keyboard.press('c');
  await page.keyboard.press('c');
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await snap('contact');
  await page.keyboard.press('Escape');
  assert(await page.isVisible('#dialog'));
  await page.click('#resume');
  await page.keyboard.press('c');
  const dock=await page.textContent('#stamp');
  await page.keyboard.press(String('ABC'.indexOf(dock)+1));
  await page.waitForFunction(()=>document.querySelector('#score').innerText.startsWith('1'));
  await snap('stack');
  await page.setViewportSize({width:390,height:844});
  await page.click('#pause');
  await page.click('#restart');
  await snap('phone');
  assert.deepEqual(errors,[]);
  }
}finally{await browser.close()}
