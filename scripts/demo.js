import {WorkspaceTabsController} from '../src/web/workspace-tabs.ts'
import {TabActivity} from '../src/web/tab-activity.ts'
import {normalizeSettings} from '../src/shared/settings.ts'
import {DockPreview} from '../src/web/dock-preview.ts'
import {openProjectIconModal} from '../src/web/picker-modal.ts'
const page=document.body.id, $=s=>document.querySelector(s)
const settings=normalizeSettings({iconPackStyle:'vector',workspaceTabColors:{p:{tabAccentColor:'blue'}},threadIcons:{a:{preset:'line-terminal'},b:{preset:'line-laptop'},c:{preset:'line-code'}}})
if(page==='tabs'){
 const dom={mark(el,k){el.setAttribute('data-cx-ext-tabfold-'+k,'')},unmark(el,k){el.removeAttribute('data-cx-ext-tabfold-'+k)},mount(el,pos){const container=document.createElement('div');el[pos](container);return {container,dispose:()=>container.remove()}}}
 const sessions=new Map(['首页布局','移动端适配','搜索交互','接口文档','图标更新'].map((title,i)=>{let id='abcde'[i];return [id,{id,title,projectKey:'pppqr'[i],status:i===0?'running':''}]}))
 const projects=new Map(['TabFold','Backend','Frontend'].map((label,i)=>{let key='pqr'[i];return [key,{key,label,sessionIds:[...sessions.keys()].filter(id=>sessions.get(id).projectKey===key)}]}))
 const index={projects,sessions,tree:{parents:{},handoffs:{},nodes:{}},isArchived:()=>false,isPendingArchive:()=>false}
 const tabs=new WorkspaceTabsController(dom,{resolveProjectIcon:key=>({preset:'line-'+({p:'laptop',q:'terminal',r:'phone'})[key],color:'blue'}),describeHarness:()=>undefined,openNativeThread(){}})
 const tabActivity=new TabActivity()
 for(const id of 'edcab')tabs.sync({tabActivity,doc:document,settings,index,locale:'zh-CN',isDark:false,activeSession:{id,workspaceId:sessions.get(id).projectKey}})
}else if(page==='colors'){
 openProjectIconModal({host:{container:document.body},project:{key:'p',label:'TabFold'},settings,locale:'zh-CN',onSave(){}})
 for(const c of ['line-laptop','blue'])$('[data-choice="'+c+'"]').click()
 document.activeElement.blur()
}else{
 const result={thread:{id:'b'},cursor:{epoch:'1'},activeTurnId:'turn',interactions:[{threadId:'b',requestId:1,kind:'question',request:{method:'item/tool/requestUserInput'},interaction:{type:'question',questions:[{id:'q',type:'choice',prompt:'小屏幕上如何显示导航？',multiple:false,options:[{label:'收进菜单'},{label:'保留图标'}]}]}}],
 turnPlan:{turnId:'turn',plan:['检查页面宽度','调整移动端导航','验证触控区域'].map((step,i)=>({step,status:['completed','inProgress','pending'][i]}))},
 turnsPage:{data:[{id:'turn',status:'inProgress',items:[{type:'agentMessage',text:'已调整卡片间距。**导航栏**在窄屏上仍会换行。'}]}]}}
 window.fetch=async()=>Response.json({result})
 new DockPreview().show($('aside button'),{kind:'thread',id:'b',subtitle:'TabFold',title:'移动端适配',status:'waiting'},true,'zh-CN',false,()=>{})
}
