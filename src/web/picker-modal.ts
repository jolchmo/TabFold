import {highlights} from "../shared/palette.js";
import {createIconTileElement, type CustomIconStyle, type TaskIconPresetId} from "../shared/icons.js";
import {tr, type StudioLocale} from "../shared/i18n.js";
import {createHarnessIconElement, createUiIconSvg, type HarnessIconSpec} from "../shared/ui-icons.js";
import {tabPair, type ProjectTabColors, type RemuStudioSettings, type TabColors, type ThreadDecoration} from "../shared/settings.js";
import type {IndexedProject, IndexedSession} from "./sidebar-index.js";
import {applyConversationTabColors, applyProjectTabColors, conversationTabMode, type ProjectTabAppearance} from "./tab-appearance.js";

const icons = [
  ["laptop","笔记本","Laptop"], ["monitor","显示器","Monitor"], ["smartphone","手机","Phone"],
  ["server","服务器","Server"], ["code-xml","代码","Code"], ["terminal","终端","Terminal"],
  ["folder","文件夹","Folder"], ["database","数据库","Database"], ["cloud","云端","Cloud"], ["globe","网络","Web"],
] as const;

type Base = {
  host: {container:HTMLElement}; locale: StudioLocale; settings: RemuStudioSettings;
};
type Icon = CustomIconStyle | null;
type GroupOptions = Base & {
  room: {id:string; title:string};
  onSave(colors:TabColors|null):void;
};
type ProjectOptions = Base & {
  project: IndexedProject; displayIcon?: CustomIconStyle;
  onSave(patch:{icon:Icon;tabColors:ProjectTabColors|null}):void;
};
type ThreadOptions = Base & {
  session: IndexedSession; projectTabAppearance:ProjectTabAppearance;
  harnessId?:string; harnessIconUrl?:string;
  observeAgent?:(update:(spec:HarnessIconSpec)=>void)=>()=>void;
  onSave(patch:{icon:Icon;decoration:ThreadDecoration|null}):void;
};

export function openGroupColorModal(opts:GroupOptions) { return openPicker(opts); }
export function openProjectIconModal(opts:ProjectOptions) { return openPicker(opts); }
export function openThreadStyleModal(opts:ThreadOptions) { return openPicker(opts); }

function openPicker(opts: ProjectOptions | ThreadOptions | GroupOptions) {
  const {settings,locale} = opts;
  const zh = locale === "zh-CN";
  const thread = "session" in opts;
  const isGroup = "room" in opts;
  const name = isGroup ? opts.room.title : thread ? opts.session.title || tr(locale,"untitledThread") : opts.project.label;
  const deco = thread ? settings.threadDecorations[opts.session.id] : undefined;
  const project = thread ? opts.projectTabAppearance : {colors:isGroup ? settings.groupTabColors[opts.room.id] : settings.workspaceTabColors[opts.project.key]};
  const initial = thread ? deco : project.colors;
  let icon:Icon = isGroup ? null : (thread ? settings.threadIcons[opts.session.id] : settings.workspaceIcons[opts.project.key]) ?? null;
  let agent:HarnessIconSpec = thread ? {harnessId:opts.harnessId,iconUrl:opts.harnessIconUrl,
    capturedSvg:opts.harnessIconUrl ? undefined : opts.session.harnessIconSvg} : {};
  // Undefined keeps legacy settings intact when changing only the icon.
  let chosen:TabColors|null|undefined;
  const backdrop = document.createElement("div");
  backdrop.className = "remu-modal-backdrop";
  const dialog = document.createElement("div");
  dialog.className = "remu-modal remu-appearance-modal";
  dialog.setAttribute("role","dialog");
  dialog.setAttribute("aria-modal","true");
  dialog.setAttribute("aria-label",name);
  backdrop.append(dialog);
  const header = document.createElement("div");
  header.className = "remu-modal-header";
  const title = document.createElement("h3");
  title.textContent = tr(locale, isGroup ? "groupPickerTitle" : thread ? "threadPickerTitle" : "projectPickerTitle");
  const preview = document.createElement("span");
  preview.className = "remu-color-sample";
  preview.title = name;
  const body = document.createElement("div");
  body.className = "remu-modal-body";
  const footer = document.createElement("div");
  footer.className = "remu-modal-footer";
  const button = (text:string, action:()=>void, cls = "") => {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls; b.textContent = text; b.onclick = action;
    return b;
  };
  const group = (label:string) => {
    const section = document.createElement("div");
    section.className = "remu-picker-section";
    const caption = document.createElement("div");
    caption.textContent = label;
    const grid = document.createElement("div");
    grid.className = "remu-picker-grid";
    grid.setAttribute("role","group");
    grid.setAttribute("aria-label",label);
    section.append(caption,grid);
    body.append(section);
    return grid;
  };
  const colors = group(zh ? "顶线高亮" : "Top accent");
  const glyphs = group(zh ? "图标" : "Icon");
  const tintGrid = group(zh ? "图标颜色" : "Icon color");
  const tintSection = tintGrid.parentElement!;
  if (isGroup) { glyphs.parentElement!.remove(); tintSection.remove(); }
  const option = (key:string, label:string, run:()=>void) => {
    const b = button("",run);
    b.dataset.choice = key;
    b.title = label;
    b.setAttribute("aria-label",label);
    return b;
  };
  const automatic = thread ? (zh ? "跟随 Agent" : "Follow Agent") : (zh ? "自动图标" : "Automatic icon");
  const autoIcon = button(automatic,()=>{icon=null;render();},"remu-auto-icon");
  const iconStyle = (preset:TaskIconPresetId):CustomIconStyle =>
    ({preset,color:"slate",colorMode:"monochrome",source:"manual"});
  function render() {
    const dark = document.body.hasAttribute("data-ds-dark-theme");
    const focus = (document.activeElement as HTMLElement|null)?.dataset.choice;
    const current = chosen === undefined ? initial : chosen ?? undefined;
    const pair = tabPair(current,dark);
    const isAuto = chosen === null || (chosen === undefined && (thread ? !conversationTabMode(deco) :
      !initial?.light && !initial?.dark && !initial?.tabAccentColor && !initial?.tabBackgroundColor));
    const auto = option("auto",thread ? (zh ? "跟随项目" : "Follow project") : (zh ? "默认" : "Default"),()=>{chosen=null;render();});
    auto.className = "remu-no-line";
    auto.setAttribute("aria-pressed",String(isAuto));
    colors.replaceChildren(auto);
    for (const [key,label,light,night] of highlights) {
      const color = dark ? night : light;
      const b = option(key,zh ? label+"色" : key,()=>{
        chosen = {light:{tabAccentColor:light},dark:{tabAccentColor:night}};
        render();
      });
      b.className = "remu-swatch";
      b.style.setProperty("--choice",color);
      b.setAttribute("aria-pressed",String(!isAuto && pair.tabAccentColor?.toLowerCase() === color));
      colors.append(b);
    }
    glyphs.replaceChildren();
    if (!isGroup) for (const [key,label,en] of icons) {
      const style = iconStyle(`line-${key}`);
      const b = option(style.preset,zh ? label : en,()=>{icon={...style,tint:icon?.tint ?? "auto"};render();});
      b.setAttribute("aria-pressed",String(!icon?.agentIcon && icon?.preset === style.preset));
      b.append(createIconTileElement(style,{size:22,shape:"squircle",isDark:dark}));
      glyphs.append(b);
    }
    tintSection.hidden = !icon || !!icon.agentIcon || !icon.preset.startsWith("line-");
    autoIcon.setAttribute("aria-pressed",String(!icon));
    const display = icon ?? (!thread && !isGroup ? opts.displayIcon : undefined);
    const glyph = display ? createIconTileElement(display,{size:17,shape:"squircle",isDark:dark})
      : thread ? createHarnessIconElement({...agent,size:14}) : createUiIconSvg(isGroup ? "chat" : "folder",15);
    const text = document.createElement("span");
    text.textContent = name;
    preview.replaceChildren(glyph,text);
    preview.style.removeProperty("--remu-tab-accent");
    delete preview.dataset.remuHighlight;
    if (thread) applyConversationTabColors(preview,chosen === undefined ? deco : chosen ? {...chosen,tabColorMode:"custom"} : undefined,project,true,dark);
    else applyProjectTabColors(preview,{colors:current},true,dark);
    tintGrid.replaceChildren();
    if (!tintSection.hidden && icon) {
      const tint = icon.tint ?? "auto";
      const accent = preview.style.getPropertyValue("--remu-tab-accent").toLowerCase();
      const inherited = highlights.find(([, ,light,night])=>(dark?night:light)===accent)?.[0];
      const selected = tint==="auto" ? inherited : tint==="neutral" ? "grey" : tint;
      const setTint = (value:CustomIconStyle["tint"]) => {
        if (icon) icon = {...icon,tint:value,colorMode:"monochrome"};
        render();
      };
      const reset = option("ink-auto",zh?"无独立颜色，跟随高亮":"No override · follow accent",()=>setTint("auto"));
      reset.className = "remu-no-line";
      reset.setAttribute("aria-pressed",String(!selected));
      tintGrid.append(reset);
      for (const [key,label,light,night] of highlights) {
        const b = option("ink-"+key,zh?label+"色图标":key+" icon",()=>setTint(key));
        b.className = "remu-swatch";
        b.style.setProperty("--choice",dark?night:light);
        b.setAttribute("aria-pressed",String(key===selected));
        tintGrid.append(b);
      }
    }
    if (focus) dialog.querySelector<HTMLElement>('[data-choice="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true});
  }
  let stop:(()=>void)|undefined;
  const observer = new MutationObserver(render);
  const close = () => {
    observer.disconnect(); stop?.(); stop=undefined;
    window.removeEventListener("keydown",escape,true);
    backdrop.remove();
  };
  function escape(e:KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  }
  function save() {
    if (isGroup) opts.onSave(chosen === undefined ? project.colors ?? null : chosen);
    else if (thread) {
      const decoration = chosen === undefined ? deco ?? null :
        chosen ? {...chosen,tabColorMode:"custom" as const,borderStyle:"standard" as const} : null;
      opts.onSave({icon,decoration});
    } else opts.onSave({icon,tabColors:chosen === undefined ? project.colors ?? null : chosen});
    close();
  }
  header.append(title,preview);
  if (!isGroup) footer.append(autoIcon);
  footer.append(button(tr(locale,"cancel"),close,"remu-btn-ghost"),button(tr(locale,"save"),save,"remu-btn-primary"));
  dialog.append(header,body,footer);
  if (thread) stop = opts.observeAgent?.(next=>{
    if (next.harnessId===agent.harnessId && next.iconUrl===agent.iconUrl && next.capturedSvg===agent.capturedSvg) return;
    agent=next;
    if (!icon) render();
  });
  observer.observe(document.body,{attributes:true,attributeFilter:["data-ds-dark-theme"]});
  window.addEventListener("keydown",escape,true);
  backdrop.onclick = e => {if (e.target===backdrop) close();};
  render();
  opts.host.container.append(backdrop);
  return close;
}
