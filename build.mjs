import {build} from 'esbuild';
import {mkdir,cp,copyFile,rm} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
await build({entryPoints:['src/main.js'],bundle:true,minify:true,legalComments:'inline',outfile:'dist/game.js',target:'es2022'});
// Keep the original takes available in the source archive for comparison.
const clips=['Idle_Loop.glb','Walk_Loop.glb','Jog_Fwd_Loop.glb'];
await cp('assets','dist/assets',{recursive:true});
for(const name of [...clips,'phone/files.json'])await rm('dist/assets/'+name,{force:true});
for(const f of ['index.html','style.css','LICENSE-NVIDIA.txt','CREDITS.md'])await copyFile(f,'dist/'+f);
for(const f of ['LICENSE','LICENSE-motion','LICENSE-kit'])await copyFile(f,'dist/'+f+'.txt');
await copyFile('node_modules/three/LICENSE','dist/LICENSE-three.txt');
