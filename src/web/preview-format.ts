import { marked, type Token } from "marked";

const entities:Record<string,string> = {amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" "};
function decode(text:string) {
  return text.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-fA-F]{1,6});/g,(raw,key:string)=>{
    if (key[0]!=="#") return entities[key];
    const code=key[1]==="x"?parseInt(key.slice(2),16):Number(key.slice(1));
    return code>0 && code<=0x10ffff ? String.fromCodePoint(code) : raw;
  });
}

// Extract before truncating: the group roster can be longer than the preview.
export function previewText(value:unknown) {
  if(typeof value!=="string") return "";
  let text=value.replace(/<environment_context>[\s\S]*?<\/environment_context>/g,"")
    .replace(/<oai-mem-citation>[\s\S]*?<\/oai-mem-citation>/g,"").trim();
  if(/^<codexhost_group\b/.test(text)) {
    let user="",last="";
    for(const match of text.matchAll(/<msg\b([^>]*)>([\s\S]*?)<\/msg>/g)) {
      const content=match[2].trim();
      if(!content) continue;
      last=content;
      if(/\bsender_type=["'](?:user|human)["']/.test(match[1])) user=content;
    }
    text=decode(user||last);
  }
  return text.replace(/^[\s\S]*?## My request:\s*/,"").replace(/\r\n?/g,"\n").trim().slice(0,2048);
}

// Render only known formatting. Raw HTML stays text and images never trigger a request.
export function formatPreview(target:HTMLElement, text:string) {
  const out=document.createDocumentFragment();
  function render(parent:HTMLElement|DocumentFragment,tokens:Token[],depth=0) {
    if(depth>12) return;
    let block=false;
    for(const t of tokens) {
      if(t.type==="space") continue;
      if(block) parent.append(document.createElement("br"));
      block=["paragraph","heading","list","table","blockquote","code"].includes(t.type);
      switch(t.type) {
        case "br": case "hr": parent.append(document.createElement("br"));break;
        case "strong": case "heading": case "em": case "del": case "link": case "blockquote": {
          const el=document.createElement(t.type==="heading"?"strong":t.type==="link"||t.type==="blockquote"?"span":t.type);
          if(t.type==="link")el.className="remu-preview-link";
          if(t.type==="blockquote")el.append("› ");
          render(el,t.tokens ?? [],depth+1);
          parent.append(el);break;
        }
        case "code": case "codespan": {
          const code=document.createElement("code");
          code.textContent=t.text;
          parent.append(code);break;
        }
        case "list":
          t.items.forEach((li:Token,i:number)=>{
            if(i)parent.append(document.createElement("br"));
            parent.append(t.ordered?String(Number(t.start)+i)+". ":"• ");
            if("tokens" in li && li.tokens)render(parent,li.tokens,depth+1);
          });break;
        case "table":
          for(const [i,cells] of [t.header,...t.rows].entries()){
            if(i)parent.append(document.createElement("br"));
            for(const [j,cell] of cells.entries()){
              if(j)parent.append(" · ");
              const el=document.createElement(i?"span":"strong");
              render(el,cell.tokens,depth+1);parent.append(el);
            }
          }break;
        case "html": parent.append(t.raw);break;
        default:
          if("tokens" in t && t.tokens)render(parent,t.tokens,depth+1);
          else parent.append(decode("text" in t?t.text:t.raw));
      }
    }
  }
  try {
    render(out,marked.lexer(text,{gfm:true,breaks:true}));
    target.replaceChildren(out);
  } catch { target.textContent=text; }
}
