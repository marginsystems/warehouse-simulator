import {chromium} from 'playwright';
import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('qa',{recursive:true});
const args=['--mute-audio','--no-sandbox','--use-gl=angle','--use-angle=gl-egl','--ignore-gpu-blocklist'];
assert(args.includes('--mute-audio'));
const browser=await chromium.launch({args});
try {
  const page=await browser.newPage({viewport:{width:1600,height:900}});
  page.setDefaultTimeout(240000);
  const errors=[];
  page.on('pageerror',err=>{errors.push(String(err));console.error(err)});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());console.log(m.text().slice(0,350))});
  await page.goto(process.argv[2]||'http://127.0.0.1:8177/');
  await page.waitForSelector('#hud');
  await page.keyboard.press('e');
  await page.waitForSelector('#choices');
  await page.keyboard.press('c');
  await page.keyboard.press('c');
  await page.mouse.move(761,393);await page.mouse.down();await page.mouse.move(830,384);await page.mouse.up();
  await page.addStyleTag({content:'#hud{visibility:hidden}'});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await page.screenshot({path:'qa/cover.jpg',quality:96});
  assert.deepEqual(errors,[]);
} finally {await browser.close()}
