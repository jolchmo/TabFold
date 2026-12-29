import {execFileSync} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mark} from '../src/page/brand.ts';
const chrome = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const dir = await mkdtemp(join(tmpdir(),'tabfold-icon-'));
try {
  const html = join(dir,'mark.html');
  await writeFile(html, `<!doctype html><body><img src="data:image/svg+xml;base64,${Buffer.from(mark).toString('base64')}">
  <script>onload=()=>{const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  canvas.getContext('2d').drawImage(document.images[0],0,0);
  document.body.textContent=canvas.toDataURL();};</script>`);
  const output = execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
    '--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(html).href],
    {encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:20000});
  const data=output.match(/<body>data:image\/png;base64,([a-zA-Z0-9+/=]+)/)?.[1];
  if (!data) throw Error('Failed to render TabFold mark');
  await writeFile('assets/icon.png',Buffer.from(data,'base64'));
} finally {
  await rm(dir,{recursive:true,force:true});
}
