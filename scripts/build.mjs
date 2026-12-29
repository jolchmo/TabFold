import {build} from 'esbuild';
import {readFile, mkdir, cp, rm} from 'node:fs/promises';
const manifest=JSON.parse(await readFile('manifest.json','utf8'));
if (manifest.id!=='tabfold' || manifest.backend) throw new Error('Expected a frontend-only manifest');
await rm('dist',{recursive:true,force:true});
await mkdir('dist/assets',{recursive:true});
for (const file of ['manifest.json','LICENSE',manifest.icon,...manifest.screenshots])
  await cp(file,'dist/'+file,{recursive:true});
await cp('node_modules/marked/LICENSE','dist/LICENSE-marked.txt');
for (const name of ['page','web']) {
  const {entry,style}=manifest[name];
  await build({entryPoints:['src/'+name+'/index.ts'],outfile:'dist/'+entry,
    platform:'browser',format:'esm',target:'es2022',bundle:true,charset:'utf8'});
  await build({entryPoints:['src/'+name+'/style.css'],outfile:'dist/'+style,
    target:'chrome120',bundle:true,charset:'utf8',logOverride:{'css-syntax-error':'error'}});
  const script=await readFile('dist/'+entry,'utf8');
  if (Buffer.byteLength(script)>2097152 || /api\.backend|node:child_process|api\.github\.com|\bprocess\.env|127\.0\.0\.1|\beval\(/.test(script))
    throw new Error('Unexpected capability or oversized bundle in '+entry);
}
