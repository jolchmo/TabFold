import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

test('manifest is frontend-only and the fork contains no runtime for credentials or local services',async()=>{
  const manifest=JSON.parse(await readFile('manifest.json'));
  assert.equal(manifest.id,'tabfold');
  assert.equal(manifest.backend,undefined);
  assert.deepEqual(manifest.name, {'zh-CN':'叠页 TabFold',en:'TabFold'});
  assert.deepEqual(manifest.page.title,manifest.name);
  const png=await readFile(manifest.icon);
  assert.equal(png.toString('ascii',1,4),'PNG');
  assert.equal(png.readUInt32BE(16),256);
  assert.equal(png.readUInt32BE(20),256);
  for(const target of ['page','web']){
    const {outputFiles}=await build({entryPoints:['src/'+target+'/index.ts'],bundle:true,write:false,format:'esm'});
    assert.doesNotMatch(outputFiles[0].text,/api\.backend|node:child_process|127\.0\.0\.1|api\.github\.com|process\.env|chrome-devtools|quota\.copilot|browser\.launch/);
  }
});

test('migrate a profile once, preserve native CodexHost styling and switch compact tabs, then unload',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'tabs-ui-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const input=`
  import {mount} from './src/page/index.ts';
  import {IconDecorationManager} from './src/web/icon-decorations.ts';
  import {activate} from './src/web/index.ts';
  import {SidebarIndex} from './src/web/sidebar-index.ts';
  import {migrateLayout} from './src/web/migrate.ts';
  try{
    localStorage.setItem('remu-studio:subthread-folds:v1','["child"]');
    localStorage.setItem('remu-studio:opened-subtabs:v1','{"root":["child"]}');
    localStorage.setItem('remu-studio:browser','forbidden');
    sessionStorage.setItem('remu-studio:last-session-id','root');
    localStorage.setItem('remu-tabs:group-positions:v1','[{"id":"b","before":1}]');
    localStorage.setItem('remu-tabs:workspace-split:v1','{"test":true}');
    localStorage.setItem('remu-studio:workspace-split:v1','{}');
    sessionStorage.setItem('remu-tabs:closed-tabs:v1','[]');
    migrateLayout();
    for (const name of ["group-positions:v1","workspace-split:v1"]) {
      if (localStorage.getItem("tabfold:"+name)!==localStorage.getItem("remu-tabs:"+name)) throw Error("layout migration "+name);
    }
    if (sessionStorage.getItem("tabfold:closed-tabs:v1")!=="[]") throw Error("closed tabs migration");
    localStorage.removeItem("remu-tabs:workspace-split:v1");
    localStorage.removeItem("remu-studio:workspace-split:v1");
    localStorage.removeItem("tabfold:workspace-split:v1");
    const copied=localStorage.getItem('tabfold:opened-subtabs:v1')==='{"root":["child"]}' &&
      localStorage.getItem('tabfold:browser')===null &&
      sessionStorage.getItem('tabfold:last-session-id')==='root';
    localStorage.setItem('tabfold:subthread-folds:v1','[]');
    migrateLayout();
    const isolated=localStorage.getItem('tabfold:subthread-folds:v1')==='[]' &&
      localStorage.getItem('remu-studio:subthread-folds:v1')==='["child"]';
    let values={theme:'nordic-aurora',pinnedProjects:['test'],enableAgentBrowser:true};
    const callbacks=new Set(), noop=()=>()=>{};
    const storage={get:async()=>values,set:async v=>{values=v;callbacks.forEach(cb=>cb(v));return v},
      onChange:cb=>{callbacks.add(cb);return ()=>callbacks.delete(cb)}};
    let openedFork;
    const api={navigate:{openThread:async id=>{openedFork=id}},locale:'zh-CN',colorScheme:'dark',onLocaleChange:noop,onColorSchemeChange:noop,storage,
      signal:new AbortController().signal,session:{getActive:()=>({id:'root',title:'Demo',workspaceId:'project'}),onChange:noop},
      dom:{mark:(el,key)=>el.setAttribute('data-cx-ext-tabfold-'+key,''),
      unmark:(el,key)=>el.removeAttribute('data-cx-ext-tabfold-'+key),
      mount:(el,pos='append')=>{const container=document.createElement('div');el[pos](container);return {container,dispose:()=>container.remove()}}}};
    const dispose=activate(api);
    const close=await mount(document.querySelector('#settings'),api);
    const brand=document.querySelector('.rt-brand');
    await brand.decode();
    if(!brand.naturalWidth || !brand.checkVisibility() || document.querySelector('.rt-title-wrap h1').textContent!=='叠页 TabFold') throw Error('TabFold header');
    const sidebar = document.createElement("aside");
    sidebar.dataset.cxRegion="sidebar";
    sidebar.innerHTML='<div class="_topStrip_a" style="height:42px"></div><div class="_logoRow_a"><span class="_brand_a">codex HOST</span></div><div class="_newSessionRow_a"><button class="_newSession_a">New</button><button aria-expanded="false">Panels</button></div>';
    document.body.append(sidebar);
    const logo=sidebar.children[1], row=sidebar.children[2];
    const hidden=()=>!logo.checkVisibility()&&!row.firstChild.checkVisibility()&&row.lastChild.checkVisibility();
    if(!hidden())throw Error("sidebar header visible");
    const toggleHeader=async()=>{document.querySelector('[data-key="hideSidebarHeader"]').click();await new Promise(r=>setTimeout(r,100))};
    await toggleHeader();
    if(!logo.checkVisibility()||!row.firstChild.checkVisibility()||values.hideSidebarHeader!==false)throw Error("header not restored");
    await toggleHeader();
    if(!hidden())throw Error("header not hidden again");
    sidebar.className="_collapsed_a";
    sidebar.firstChild.innerHTML='<button id="expand">Expand</button><div data-history-navigation><button>Back</button><button>Forward</button></div>';
    sidebar.insertAdjacentHTML("beforeend",'<nav class="_panelList_a"><button>Plugins</button></nav><div class="_regionArea_a"><div class="_rail_a"><div class="_sectionHeader_a"><button>Add</button></div><button id="search">Search</button></div></div>');
    const actions=[row.firstChild,...sidebar.querySelectorAll("[data-history-navigation] button,nav button,._sectionHeader_a button")];
    if(actions.length!==5||actions.some(el=>el.checkVisibility()))throw Error("collapsed actions still visible");
    if(!document.querySelector("#expand").checkVisibility()||!document.querySelector("#search").checkVisibility())throw Error("rail controls lost");
    const toggleNative = async () => {
      document.querySelector('[data-key="nativeHostUI"]').click();
      await new Promise(r=>setTimeout(r,120));
    };
    await toggleNative();
    if(actions.some(el=>!el.checkVisibility()) || document.querySelector(".remu-collapsed-dock") ||
        !document.querySelector(".remu-single-chrome") || !values.hideSidebarHeader ||
        ["compact-conv-header","flush-canvas","stabilize-controls"].some(key=>document.documentElement.hasAttribute("data-cx-ext-tabfold-"+key)))
      throw Error("native overrides failed");
    sidebar.className="";
    if(!logo.checkVisibility()||!row.firstChild.checkVisibility())throw Error("native header missing");
    await toggleNative();
    if(!hidden() || !document.documentElement.hasAttribute("data-cx-ext-tabfold-flush-canvas"))throw Error("saved UI not restored");
    if(sidebar.querySelector("[data-history-navigation]").checkVisibility())throw Error("history nav should default hidden");
    document.querySelector('[data-key="hideSidebarHistoryNav"]').click();
    await new Promise(r=>setTimeout(r,100));
    if(actions.slice(1).some(el=>!el.checkVisibility()))throw Error("expanded actions lost");
    document.querySelector('[data-key="hideSidebarHistoryNav"]').click();
    await new Promise(r=>setTimeout(r,100));
    const workspace=document.createElement('div');
    workspace.dataset.rowKey='workspace:macbook';
    workspace.style.cssText='display:flex;position:relative;align-items:center;height:30px;padding-left:8px';
    workspace.innerHTML='<span class="_rowSurface_a" style="position:absolute;inset:0"></span><span class="_slot_a _folderExpanded_a"><svg width="16" height="16"></svg><i class="_remoteFolderGlobe_a" style="position:absolute"></i></span><span class="_projectText_a">Macbook</span><span class="_rowActions_a"></span>';
    sidebar.append(workspace);
    const surface=workspace.firstChild;
    const verifySlot=async()=>{
      await new Promise(r=>setTimeout(r,100));
      const slot=workspace.querySelector('._slot_a'), icon=slot.querySelector('.remu-icon-slot-mount');
      if (icon || surface.childElementCount || !slot.querySelector("svg").checkVisibility() ||
          !slot.querySelector("i").checkVisibility() || workspace.hasAttribute("data-cx-ext-tabfold-project-tinted"))
        throw Error("workspace must keep native folder, surface and host badge");
    };
    await verifySlot();
    surface.remove();
    await verifySlot();
    workspace.prepend(surface);
    const slot=workspace.querySelector('._slot_a');
    const replacement=slot.cloneNode(false);
    replacement.removeAttribute('data-cx-ext-tabfold-icon-replaced');
    replacement.innerHTML='<svg width="16" height="16"></svg><i class="_remoteFolderGlobe_a" style="position:absolute"></i>';
    slot.replaceWith(replacement);
    await verifySlot();
    const foot=document.createElement("div");
    foot.className="_footerActions_a";
    foot.innerHTML='<button><span class="_triggerName_a">测试的MacBook Air (22)</span></button>';
    sidebar.append(foot);
    const wait=()=>new Promise(r=>setTimeout(r,110));
    await wait();
    const device=()=>logo.querySelector(".remu-device-label");
    if(device()?.textContent!=="MacBook Air" || device().title!==foot.textContent ||
       !device().checkVisibility() || row.firstChild.checkVisibility()) throw Error("device not visible");
    foot.querySelector("span").firstChild.data="Workstation B";
    await wait();
    if(device()?.textContent!=="Workstation B")throw Error("stale device");
    const alias=document.querySelector('[data-key="deviceAlias"]');
    alias.value='demo-host';
    alias.dispatchEvent(new Event("change"));
    foot.remove();
    await wait();
    if(device()?.textContent!=="demo-host"||!device().checkVisibility())throw Error("alias missing without native switcher");
    document.querySelector('[data-key="showDeviceName"]').click();
    await wait();
    if(device()||logo.checkVisibility())throw Error("device toggle failed");
    const manager = new IconDecorationManager(api.dom);
    const agentRow = document.createElement("div");
    agentRow.dataset.rowKey = "session:late";
    agentRow.innerHTML = '<button data-thread-icon-toggle><svg></svg></button>';
    sidebar.append(agentRow);
    const follow = (harnessId, threadIcons={}) => manager.sync(document, {threadIcons}, id => ({ harnessId:id==="late"?harnessId:undefined }), false);
    follow(undefined);
    if(agentRow.querySelector(".remu-agent-repair")) throw Error("guessed agent");
    follow("codex");
    if(!agentRow.querySelector('[data-remu-agent="codex"]')) throw Error("late agent missing");
    follow("codex",{late:{preset:"feature",color:"ocean"}});
    if(!agentRow.querySelector(".remu-icon-tile")) throw Error("manual override missing");
    agentRow.firstChild.innerHTML='<span data-harness-id="codex"><svg></svg></span>';
    follow("codex");
    if(agentRow.querySelectorAll(".remu-agent-repair [data-remu-agent=codex]").length!==1) throw Error("sidebar agent mismatch");
    if(agentRow.querySelector("[data-harness-id]").checkVisibility()) throw Error("two visible agents");
    manager.dispose();
    const right = (target,action) => {
      target.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true}));
      const panel = document.querySelector(".remu-thread-icon-menu");
      if(panel?.children.length!==4) throw Error("icon menu missing");
      return panel.querySelector('[data-remu-menu-action="'+action+'"]');
    };
    right(agentRow.firstChild,"toggle-pin").click();
    if(!values.pinnedThreads.includes("late")) throw Error("pin wrong target");
    right(agentRow.firstChild,"toggle-pin").click();
    if(values.pinnedThreads.includes("late")) throw Error("unpin failed");
    const dock = document.createElement("button");
    document.body.append(dock);
    dock.dataset.remuDockItem = "thread:web-remote:xyz";
    if(!right(dock,"fork").disabled) throw Error("remote fork");
    dock.dataset.remuDockItem = "thread:late";
    right(dock,"change-icon").click();
    document.querySelector('.remu-modal [data-choice="line-laptop"]').click();
    document.querySelector('.remu-modal [data-choice="blue"]').click();
    document.querySelector('.remu-modal .remu-btn-primary').click();
    await new Promise(r=>setTimeout(r,90));
    if(values.threadIcons?.late?.preset!=="line-laptop" || !agentRow.querySelector(".remu-icon-tile"))
      throw Error("icon change did not reach sidebar");
    const tabIcon = document.querySelector('.remu-thread-tab[data-remu-thread-id="root"] .remu-harness-badge');
    if(!tabIcon || right(tabIcon,"change-icon").closest("[role=menu]").getAttribute("aria-label")==="late")
      throw Error("wrong tab menu");
    document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
    const original = {fetch,confirm,alert};
    const requests=[],errors=[];
    window.alert=m=>errors.push(m);
    window.confirm=()=>false;
    window.fetch=async(url,init)=>{
      const msg=JSON.parse(init.body);
      requests.push(msg);
      return new Response(JSON.stringify({result:{ok:true,value:msg.method==="session/fork"?
        {sessionId:"fork-id"}:{archivedSessionIds:["late"]}}}));
    };
    right(dock,"archive").click();
    if(requests.length) throw Error("cancelled archive ran");
    right(dock,"fork").click();
    await new Promise(r=>setTimeout(r,10));
    if(openedFork!=="fork-id" || requests[0]?.payload.args.request.sessionId!=="late") throw Error("fork "+errors);
    window.confirm=()=>true;
    right(agentRow.firstChild,"archive").click();
    await new Promise(r=>setTimeout(r,10));
    if(requests[1]?.method!=="workspace/archiveSession" || requests[1]?.payload.args.request.scope!=="single" ||
       requests[1]?.payload.args.request.sessionId!=="late" || errors.length) throw Error("archive "+errors);
    Object.assign(window,original);
    dock.remove();
    sidebar.innerHTML='<nav class="_panelList_a">Plugins</nav><div class="_regionArea_a"><div class="_sectionHeader_a">Sessions</div><div class="_tabBarRow_a">Hosts</div><div data-sidebar-pinned>P</div><div data-sidebar-order-block="groups">G</div><div data-sidebar-order-block="workspaces">W</div><div data-sidebar-order-block="recents">R</div><div data-sidebar-order-block="custom"><div data-sidebar-custom-section="x">C</div></div></div>';
    const nodes=[sidebar.firstChild,...sidebar.lastChild.children];
    for (const [i,key] of ["Panels","SessionHeader","HostFilter","Pinned","Groups","Workspaces","Recents","Custom"].entries()) {
      const click=()=>document.querySelector('[data-key="hideSidebar'+key+'"]').click();
      click();await new Promise(r=>setTimeout(r,85));
      if(nodes.some((node,j)=>node.checkVisibility()===(j===i)))throw Error("section toggle "+key);
      click();await new Promise(r=>setTimeout(r,85));
      if(!nodes[i].checkVisibility())throw Error("section restore "+key);
    }
    sidebar.remove();
    const themes=document.querySelectorAll('.rt-themes button').length;
    document.body.style.setProperty("--dsw-specific-sidebar-fill","rgb(1, 2, 3)");
    document.body.setAttribute("data-ds-dark-theme","");
    const choose = async (key,value)=>{
      const select=document.querySelector('[data-key="'+key+'"]');
      select.value=value;
      select.dispatchEvent(new Event('change'));
      await Promise.resolve();
    };
    await choose("compactTabs","compact");
    await choose("statusStyle","wave");
    await choose("statusSort","2");
    if(values.sortProjectTabsByStatus || !values.sortThreadTabsByStatus) throw Error("sort");
    document.querySelector('[data-key="showTabClose"]').click();
    await new Promise(r=>setTimeout(r,200));
    const applied=values.theme==='native' && !document.documentElement.getAttributeNames().some(n=>n.includes('tabfold-theme-')) && getComputedStyle(document.body).getPropertyValue('--remu-sidebar').trim()==='rgb(1, 2, 3)';
    const tabs=!!document.querySelector('.remu-single-chrome');
    const timeline=document.createElement('div');
    timeline.dataset.groupTimelineScroll="";
    const groupPage=document.createElement('section');
    groupPage.dataset.groupChatPage="demo";
    groupPage.append(timeline);
    document.querySelector("main").append(groupPage);
    await wait();
    const originalScan=SidebarIndex.prototype.scan;
    let scans=0;
    SidebarIndex.prototype.scan=function(...args){scans++;return originalScan.apply(this,args)};
    for(let n=0;n<10;n++){
      timeline.append(document.createElement("p"));
      await new Promise(r=>setTimeout(r,80));
    }
    const messageScans=scans;
    groupPage.dataset.groupChatPage="other";
    await wait();
    if(messageScans!==0||scans===messageScans) throw Error("message scans "+messageScans+" total "+scans);
    SidebarIndex.prototype.scan=originalScan;
    close();dispose();
    document.body.textContent=JSON.stringify({copied,isolated,themes,applied,tabs,
      compact:values.compactTabs,wave:values.waveStatus,buttons:values.showTabClose, preserved:values.pinnedProjects[0],clean:!('enableAgentBrowser' in values),
      off:!document.documentElement.hasAttribute("data-cx-ext-tabfold-hide-sidebar-header")&&!document.documentElement.hasAttribute("data-cx-ext-tabfold-stabilize-controls")&&callbacks.size===0&&!document.documentElement.hasAttribute('data-cx-ext-tabfold-theme-rose-velvet')});
  }catch(e){document.body.textContent=String(e.stack)}
  `;
  const {outputFiles}=await build({stdin:{contents:input,resolveDir:process.cwd()},format:'esm',bundle:true,write:false});
  const html=path.join(dir,'sample.html');
  await writeFile(html,'<!DOCTYPE html><meta charset=utf-8><style>'+await readFile('src/web/style.css','utf8')+'</style><main><section data-cx-region="conversation"></section></main><div id="settings"></div><script type="module">'+outputFiles[0].text+'</script>');
  const {stdout}=await promisify(execFile)(process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless','--no-first-run','--disable-background-networking','--virtual-time-budget=7500','--dump-dom','--user-data-dir='+path.join(dir,'profile'),pathToFileURL(html).href],{timeout:20000,maxBuffer:3000000});
  const text=stdout.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1]?.trim();
  assert.ok(text?.startsWith('{'),text?.slice(0,470));
  assert.deepEqual(JSON.parse(text),{copied:true,isolated:true,themes:0,applied:true,tabs:true,compact:true,wave:true,buttons:false,preserved:'test',clean:true,off:true});
});
