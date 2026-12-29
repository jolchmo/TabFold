import { formatPreview, previewText as excerpt } from "./preview-format.js";
export {excerpt};
type Step = {step:string;status:"pending"|"inProgress"|"completed"};
type Item = {type:string;phase?:string;text?:string;content?:{type:string;text?:string}[]};
type Turn = {id:string; status:string; items:Item[]; startedAt?:number; completedAt?:number};
type Question = {id:string;prompt:string;type:"text"|"choice";optional?:boolean;secret?:boolean;
  multiple?:boolean;allowOther?:boolean;options?:{label:string;description?:string}[]};
type Pending = {threadId:string; requestId:string|number;kind:string;request:{method:string};
  interaction:{type:string;title?:string;questions?:Question[]}};
export type Snapshot = {
  thread:{id:string;updatedAt?:number}; cursor:{epoch:string}; activeTurnId?:string;
  turnsPage:{data:Turn[]}; turnPlan?:{turnId:string;plan:Step[]};
  threadProgress?:{turnId?:string;stage?:string;atMs?:number}; interactions:Pending[];
};

export async function readHost(path:string, body:unknown, signal:AbortSignal) {
  const response=await fetch(new URL("./api/"+path,document.baseURI),{
    method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
    headers:{"content-type":"application/json"},body:JSON.stringify(body),signal});
  if (!response.ok) throw Error("Host unavailable");
  const data=await response.json();
  if (data.error || !("result" in data) || data.result?.ok===false) throw Error("Host rejected request");
  return data.result;
}

export async function snapshot(id:string, signal:AbortSignal):Promise<Snapshot> {
  const data=await readHost("ch/v1/snapshot",{threadId:id,acknowledgeHistory:false,truncateToolOutput:true},signal);
  if(data?.thread?.id!==id || !Array.isArray(data.turnsPage?.data)) throw Error("No matching snapshot");
  return data;
}

export function describeTurn(data:Snapshot,zh:boolean) {
  const turn=data.turnsPage.data.find(t=>t.id===data.activeTurnId) ?? data.turnsPage.data[0];
  const plan=data.turnPlan?.turnId===turn?.id ? data.turnPlan?.plan ?? [] : [];
  const completed=plan.filter(x=>x.status==="completed");
  const current=plan.find(x=>x.status==="inProgress");
  const next=plan.find(x=>x.status==="pending");
  const items=[...(turn?.items??[])].reverse();
  const prompt=items.find(i=>i.type==="userMessage");
  const request=excerpt(prompt?.content?.filter(c=>c.type==="text").map(c=>c.text).join(" "));
  const reply=excerpt(items.find(i=>i.type==="agentMessage" && i.text)?.text);
  const progress=data.threadProgress;
  const live=!!data.activeTurnId || turn?.status==="inProgress" || turn?.status==="running";
  const stages:Record<string,string>=zh?{
    replyStarted:"正在回复",replyReceived:"已收到回复",toolStarted:"正在使用工具",toolCompleted:"工具执行完毕",
    commandCompleted:"命令执行完毕",awaitingInput:"等待输入",sleeping:"等待中",
  }:{replyStarted:"Replying",replyReceived:"Reply received",toolStarted:"Using a tool",toolCompleted:"Tool finished",
    commandCompleted:"Command finished",awaitingInput:"Waiting for input",sleeping:"Waiting"};
  const stage=live && (!progress?.turnId || progress.turnId===turn?.id) ? stages[progress?.stage??""] : "";
  const now=current?.step || (live ? reply || stage : "");
  const previous=completed.at(-1)?.step || (now && now!==reply ? reply : "");
  return {live,request,reply,now,next:next?.step,previous,stage,done:completed.length,total:plan.length,
    updated:progress?.atMs ?? turn?.completedAt ?? data.thread.updatedAt ?? turn?.startedAt};
}

function supported(p:Pending) {
  return p.kind==="question" && p.interaction.type==="question" &&
    ["item/tool/requestUserInput","request_user_input_async"].includes(p.request?.method) &&
    !!p.interaction.questions?.length && p.interaction.questions.every(q=>!q.secret && !!q.id &&
      (q.type==="text" || (q.type==="choice" && !!q.options?.length)));
}

// Use the host's explicit question/answer protocol only. No approvals or general chat sends.
export function questionForm(data:Snapshot,p:Pending,zh:boolean, layout:()=>void) {
  if (!supported(p) || !data.cursor?.epoch || p.threadId!==data.thread.id) return;
  const form=document.createElement("form");
  form.className="remu-quick-answer";
  const readers: (()=>[string,{answers:string[]}])[]=[];
  for(const q of p.interaction.questions!) {
    const field=document.createElement("fieldset");
    const legend=document.createElement("legend");
    formatPreview(legend,q.prompt);
    field.append(legend);
    const choices:HTMLInputElement[]=[];
    for(const opt of q.options??[]) {
      const label=document.createElement("label");
      const input=document.createElement("input");
      input.type=q.multiple?"checkbox":"radio";
      input.name="answer-"+readers.length;
      input.value=opt.label;
      choices.push(input);
      const words=document.createElement("span");
      formatPreview(words,opt.label);
      if(opt.description) {
        const hint=document.createElement("small");
        formatPreview(hint,opt.description);
        words.append(hint);
      }
      label.append(input,words);
      field.append(label);
    }
    const text=document.createElement("textarea");
    if(q.type==="text" || q.allowOther) {
      text.rows=2;
      text.placeholder=zh?"输入回答…":"Your answer…";
      text.setAttribute("aria-label",q.prompt);
      field.append(text);
      if(!q.multiple) {
        text.oninput=()=>{if(text.value.trim()) for(const c of choices)c.checked=false;};
        for(const c of choices)c.onchange=()=>{if(c.checked)text.value="";};
      }
    }
    readers.push(()=>{
      const answers=choices.filter(c=>c.checked).map(c=>c.value);
      if(text.value.trim()) answers.push(text.value.trim());
      return [q.id,{answers}];
    });
    form.append(field);
  }
  const send=document.createElement("button");
  send.type="submit";
  send.textContent=zh?"提交回答":"Submit answer";
  form.append(send);
  const ready=()=>{send.disabled=readers.some((read,i)=>!p.interaction.questions![i].optional && !read()[1].answers.length);};
  form.oninput=ready;
  form.onchange=ready;
  form.onkeydown=e=>{if(e.key!=="Escape") e.stopPropagation();};
  ready();
  form.onsubmit=async e=>{
    e.preventDefault();
    if(send.disabled) return;
    const answers=Object.fromEntries(readers.map(read=>read()));
    send.disabled=true;
    for(const field of form.querySelectorAll("fieldset")) field.disabled=true;
    send.textContent=zh?"正在核对…":"Checking…";
    try {
      const fresh=await snapshot(p.threadId,AbortSignal.timeout(5000));
      const match=fresh.interactions.find(x=>x.threadId===p.threadId && x.requestId===p.requestId);
      if(!form.isConnected || fresh.cursor.epoch!==data.cursor.epoch || !match || !supported(match) ||
         JSON.stringify(match.interaction)!==JSON.stringify(p.interaction)) {
        send.textContent=zh?"问题已变化，请重新查看":"Question changed. Reopen preview.";
        return;
      }
      const reply=await readHost("ch/v1/respond",{epoch:data.cursor.epoch,threadId:p.threadId,requestId:p.requestId,
        result:{answers}},AbortSignal.timeout(10000));
      if(reply?.resolved!==true) throw Error("Unconfirmed response");
      form.replaceChildren(zh?"已提交回答":"Answer submitted");
      const badge=form.closest(".remu-hover-card")?.querySelector<HTMLElement>(".remu-hover-state");
      if(badge) {badge.dataset.status="";badge.textContent=zh?"已回答":"Answered";}
    } catch {
      send.textContent=zh?"未确认提交，请打开会话核对":"Unconfirmed. Check in chat.";
    } finally { layout(); }
  };
  return form;
}
