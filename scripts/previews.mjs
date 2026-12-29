import {build} from 'esbuild'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
const dir=mkdtempSync(tmpdir()+'/tabfold-')
const script=(await build({entryPoints:['scripts/demo.js'],write:false,bundle:true,format:'iife'})).outputFiles[0].text
const pages=[
 ['tabs','项目和会话，分两排放','上排换项目，下排切会话。常用的标签可以固定。','#dbe7ff','#345ad2'],
 ['preview','悬停看进度<br>随手做选择','鼠标停在侧栏会话上，就能查看<br>最新回复和计划，直接回答问题。','#cdf1ea','#127668'],
 ['colors','给项目一个<br>好认的标记','选个图标，配一条高亮色。<br>图标可以跟随高亮，也能单独配色。','#e8deff','#7751be']]
try{
for(const [i,[key,title,desc,bg,fg]] of pages.entries()){
 const file=dir+'/'+key+'.html'
 writeFileSync(file,`<!DOCTYPE html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>${readFileSync('src/web/style.css')}
 body{margin:0;background:radial-gradient(ellipse at 10% 10%,#ffffff95,transparent 70%),${bg};color:#14213a;font:24px/1.6 system-ui;height:900px;overflow:hidden}
 *{animation:none!important;transition:none!important}button{font:inherit}
 header,footer{position:absolute;left:94px;right:94px;display:flex;align-items:center;gap:16px;font-weight:650}
 header{top:68px;font-size:32px;letter-spacing:-1px}header img{width:62px;border-radius:16px}footer{bottom:69px;color:${fg};font-size:18px;letter-spacing:2px}
 article{position:absolute;left:94px;top:292px}article b{font-size:69px;line-height:1.22;letter-spacing:-2px}article p{color:#41516c;margin-top:30px}
 #tabs article{top:175px}#tabs article p{margin-top:12px}
 main{background:white;position:absolute;left:94px;top:376px;width:752px;height:360px;border-radius:15px;box-shadow:0 16px 48px #15366824;transform:scale(1.665);transform-origin:top left;overflow:hidden;font-size:13px;line-height:1.45}
 section{padding:38px 70px;color:#242932;font-size:15px}section div{background:#f1f4f8;padding:10px 17px;border-radius:16px;margin:0 0 32px auto;width:max-content}
 section strong{font-size:19px}section p{margin:12px 0 22px}
 .remu-modal-backdrop{background:none;backdrop-filter:none;left:550px}
 .remu-modal{transform:scale(1.64);box-shadow:0 18px 54px #331d6a26}
 .remu-hover-card{left:724px!important;top:50%!important;transform:translateY(-50%) scale(1.55);transform-origin:center left;box-shadow:0 16px 46px #004d4726}
 aside{position:absolute;left:620px;top:420px;opacity:0}
 </style><body id="${key}"><header><img src="data:image/png;base64,${readFileSync('assets/icon.png').toString('base64')}">TabFold</header>
 <article><b>${title}</b><p>${desc}</p></article>
 ${i===0?`<main><section data-cx-region="conversation"><div>把首页改成适合手机阅读的布局。</div><strong>移动端适配</strong><p>已把双栏改为单栏，保留原来的卡片顺序。接下来调整导航栏。</p><span style="color:#167262">✓　检查页面宽度</span></section></main>`:`<footer>0${i+1}　 /　 03　　 CODEXHOST</footer>`}
 <aside class="remu-dock-panel"><button></button></aside><script>${script.replaceAll('</script','<\\/script')}</script>`)
 execFileSync(process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+dir+'/profile','--virtual-time-budget=1800','--window-size=1440,900','--hide-scrollbars','--screenshot='+resolve('assets/'+key+'.png'),pathToFileURL(file).href],{stdio:'ignore'})
}
}finally{rmSync(dir,{recursive:true,force:true})}
