import { formatPreview } from "./preview-format.js";
import type { CollapsedDockItem } from "./collapsed-dock.js";
import type { StudioLocale } from "../shared/i18n.js";
import { describeTurn, excerpt, questionForm, readHost, snapshot, type Snapshot } from "./hover-thread.js";

function node(tag:string,cls:string,text="") {
  const el=document.createElement(tag);
  el.className=cls;
  el.textContent=text;
  return el;
}

function ago(value:number|undefined,zh:boolean) {
  if(!value) return "";
  const min=Math.floor((Date.now()-(value<1e12?value*1000:value))/60000);
  if(min<1) return zh?"刚刚":"Just now";
  if(min<60) return zh?min+" 分钟前":min+"m ago";
  if(min<1440) return Math.floor(min/60)+(zh?" 小时前":"h ago");
  return Math.floor(min/1440)+(zh?" 天前":"d ago");
}

export class DockPreview {
  private cleanup?:()=>void;
  private leave?:number;
  private card?:HTMLElement;
  private inside=false;
  contains(target:EventTarget|null) { return target instanceof Node && this.card?.contains(target); }
  get engaged() { return this.inside || !!this.contains(document.activeElement); }
  dismissSoon() {
    clearTimeout(this.leave);
    this.leave=window.setTimeout(()=>{if(!this.engaged)this.hide();},200);
  }
  hide() {
    clearTimeout(this.leave);
    this.cleanup?.();
    this.cleanup=undefined;
    this.card=undefined;
    this.inside=false;
  }

  show(anchor:HTMLElement,item:CollapsedDockItem,details:boolean,locale:StudioLocale,expanded:boolean,open:()=>void) {
    if(this.engaged) return;
    this.hide();
    const zh=locale==="zh-CN";
    const panel=anchor.closest<HTMLElement>(".remu-dock-panel")!;
    const card=this.card=node("div","remu-hover-card"+(details?" is-detailed":""));
    card.setAttribute("role",details?"dialog":"tooltip");
    card.setAttribute("aria-label",item.title);
    const title=node("div","remu-hover-title");
    title.append(node("span","remu-hover-name",item.title));
    card.append(title);
    const position=()=>{
      if(!anchor.isConnected) return;
      const box=anchor.getBoundingClientRect(),dock=panel.getBoundingClientRect();
      card.style.left=Math.max(6,Math.min((expanded?dock.left+244:dock.right)+6,innerWidth-card.offsetWidth-8))+"px";
      card.style.top=Math.max(6,Math.min(box.top+(box.height-card.offsetHeight)/2,innerHeight-card.offsetHeight-8))+"px";
    };
    const controller=new AbortController();
    let timer=0;
    this.cleanup=()=>{
      clearTimeout(timer);
      controller.abort();
      card.remove();
      window.removeEventListener("resize",position);
    };
    if(details) {
      card.onpointerenter=()=>{this.inside=true;clearTimeout(this.leave);};
      card.onpointerleave=()=>{this.inside=false;this.dismissSoon();};
      card.addEventListener("focusout",()=>this.dismissSoon());
      const close=document.createElement("button");
      close.type="button";close.textContent="×";close.setAttribute("aria-label",zh?"关闭":"Close");
      close.onclick=()=>this.hide();
      title.append(close);
      const meta=node("div","remu-hover-meta");
      const state=node("span","remu-hover-state");
      const status=(key:string,label:string)=>{state.dataset.status=key;state.textContent=label;};
      status(item.status,({
        waiting:zh?"待处理":"Needs input",running:zh?"运行中":"Running",
        "awaiting-subs":zh?"等待子会话":"Waiting for branches",done:zh?"有未读回复":"Unread reply",
        "":zh?"空闲":"Idle",
      })[item.status]);
      meta.append(state);
      const body=node("div","remu-hover-body",zh?"读取进展…":"Loading…");
      const foot=node("div","remu-hover-foot");
      const go=document.createElement("button");
      go.type="button";
      go.textContent=item.kind==="thread"?(zh?"打开会话":"Open chat"):(zh?"打开群聊":"Open group");
      go.onclick=()=>{this.hide();open();};
      foot.append(node("span","",item.subtitle),go);
      card.append(meta,body,foot);
      const row=(label:string,value?:string,cls="")=>{
        if(!value) return;
        const el=node("div","remu-progress-row "+cls);
        const message=node("div","remu-hover-message");
        formatPreview(message,value);
        el.append(node("span","",label),message);
        body.append(el);
      };
      const render=(data:Snapshot)=>{
        meta.replaceChildren(state);
        const info=describeTurn(data,zh);
        const pending=data.interactions?.find(p=>p.threadId===item.id);
        if(pending) status("waiting",pending.kind==="approval"?(zh?"等待审批":"Approval required"):(zh?"等待回答":"Answer needed"));
        else if(info.live && item.status!=="waiting") status("running",zh?"运行中":"Running");
        else if(!info.live && data.turnsPage.data[0]?.status==="completed" && item.status!=="done")
          status("",zh?"已完成":"Completed");
        if(info.total) {
          meta.append(node("span","",info.done+" / "+info.total));
          const bar=document.createElement("progress");
          bar.max=info.total;bar.value=info.done;
          bar.setAttribute("aria-label",zh?"已完成步骤":"Completed steps");
          body.append(bar);
        }
        if(info.updated) meta.append(node("span","",ago(info.updated,zh)));
        row(zh?"现在":"Now",info.now,"is-now");
        row(zh?"接着":"Next",info.next);
        row(zh?"刚才":"Last",info.previous);
        if(!info.live && info.reply!==info.previous) row(zh?"回复":"Reply",info.reply);
        row(zh?"请求":"Request",info.request);
        if(info.live && !pending && !controller.signal.aborted) {
          timer=window.setTimeout(async()=>{
            if (document.hidden || !card.isConnected) return;
            const fresh=await snapshot(item.id,AbortSignal.any([controller.signal,AbortSignal.timeout(5000)])).catch(()=>undefined);
            if(!fresh || !card.isConnected) return;
            body.replaceChildren();
            render(fresh);
            position();
          },8000);
        }
        if(pending) {
          const form=questionForm(data,pending,zh,position);
          if(form) body.append(form);
          else {
            row(zh?"待办":"Pending",pending.interaction.title || (zh?"请在原会话处理":"Review in chat"));
            go.textContent=zh?"打开会话处理":"Review in chat";
          }
        }
      };
      const load=async()=>{
        const signal=controller.signal;
        if(item.kind==="thread") {
          const data=await snapshot(item.id,signal).catch(()=>undefined);
          if(signal.aborted)return;
          if(data) {body.replaceChildren();render(data);return;}
          const turns=await readHost("ch/v1/rpc",{method:"thread/turns/list",params:{
            threadId:item.id,limit:2,sortDirection:"desc",itemsView:"full"}},signal);
          if(signal.aborted || !Array.isArray(turns?.data))return;
          body.replaceChildren();
          render({thread:{id:item.id},cursor:{epoch:""},turnsPage:turns,interactions:[]});
        } else {
          const method="codexhost/groups/messages/read";
          const result=await readHost(method,{type:"client-request",rpcId:crypto.randomUUID?.()??"remu-"+Date.now(),
            method,payload:{args:{roomId:item.id,limit:5}}},signal);
          if(signal.aborted)return;
          const messages=result?.value?.messages;
          if(!Array.isArray(messages))return;
          body.replaceChildren();
          const latest=messages.reverse().find(m=>["user","human","agent","assistant"].includes(m.senderType)&&excerpt(m.content));
          if(latest) {
            const user=["user","human"].includes(latest.senderType);
            row(user?(zh?"提问":"Question"):(zh?"回复":"Reply"),excerpt(latest.content));
            if(latest.createdAt)meta.append(node("span","",ago(latest.createdAt,zh)));
          }
        }
      };
      timer=window.setTimeout(async()=>{
        const timeout=window.setTimeout(()=>controller.abort(),6000);
        try {await load();} catch { /* Keep the link to the native conversation. */ }
        finally {
          clearTimeout(timeout);
          if(card.isConnected) {
            if(!body.childElementCount)body.textContent=zh?"暂无进度，打开查看详情":"Open chat for details";
            position();
          }
        }
      },180);
    }
    document.body.append(card);
    position();
    window.addEventListener("resize",position);
  }
}
