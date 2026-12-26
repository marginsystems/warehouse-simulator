import {build} from 'esbuild';
import {mkdir,cp,copyFile} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
await build({entryPoints:['src/main.js'],bundle:true,minify:true,legalComments:'inline',outfile:'dist/game.js',target:'es2022'});
await cp('assets','dist/assets',{recursive:true});
for(const f of ['index.html','style.css','LICENSE-NVIDIA.txt','CREDITS.md'])await copyFile(f,'dist/'+f);
for(const f of ['LICENSE','LICENSE-motion','LICENSE-kit'])await copyFile(f,'dist/'+f+'.txt');
await copyFile('node_modules/three/LICENSE','dist/LICENSE-three.txt');
