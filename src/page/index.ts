import manifest from '../../manifest.json';
import { mark } from './brand.js';
import { DEFAULT_SETTINGS, normalizeSettings, serializeSettings, type RemuStudioSettings } from '../shared/settings.js';
import { detectLocale } from '../shared/i18n.js';

interface PageApi {
  locale: string;
  colorScheme: 'light' | 'dark';
  onLocaleChange(cb: (locale: string) => void): () => void;
  onColorSchemeChange(cb: (scheme: 'light' | 'dark') => void): () => void;
  storage: {
    get(): Promise<Record<string, unknown>>;
    set(data: Record<string, unknown>): Promise<unknown>;
    onChange(cb: (data: Record<string, unknown>) => void): () => void;
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

type BoolKey = {
  [K in keyof RemuStudioSettings]-?: RemuStudioSettings[K] extends boolean ? K : never;
}[keyof RemuStudioSettings];

const tabToggles: ReadonlyArray<readonly [BoolKey, string, string]> = [
  ['showGroupTabs', '群聊标签', 'Group tabs'],
  ['enableSquadBar', '子会话标签', 'Branch tabs'],
  ['showTabClose', '关闭按钮', 'Close buttons'],
  ['showProjectHost', '项目设备名', 'Project device names'],
  ['enableTabShortcuts', '快捷键', 'Keyboard shortcuts'],
  ['enableUnreadGlow', '未读提醒', 'Unread highlights'],
];

const visualToggles: ReadonlyArray<readonly [BoolKey, string, string]> = [
  ['flushCanvas', '无边距内容区', 'Edge-to-edge content'],
  ['compactConversationHeader', '精简对话顶栏', 'Compact chat header'],
  ['showPanelBack', '返回会话按钮', 'Back to chat button'],
  ['sidebarAgentIcons', '侧栏会话图标', 'Sidebar chat icons'],
  ['enableSubthreadFolding', '折叠子会话', 'Fold branch chats'],
  ['openSubthreadsInFloatingWindow', '浮窗打开子会话', 'Float branch chats'],
];

const sidebarVisibilityToggles: ReadonlyArray<readonly [BoolKey, string, string]> = [
  ['hideSidebarHeader', '标识与新会话', 'Logo and new chat'],
  ['hideSidebarHistoryNav', '前进与后退', 'History navigation'],
  ['hideSidebarSessionHeader', '会话标题与操作', 'Session heading and actions'],
  ['hideSidebarHostFilter', '设备筛选栏', 'Device filters'],
  ['hideSidebarPinned', '置顶', 'Pinned'],
  ['hideSidebarGroups', '群聊', 'Group chats'],
  ['hideSidebarWorkspaces', '工作区', 'Workspaces'],
  ['hideSidebarRecents', '最近', 'Recent conversations'],
  ['hideSidebarCustom', '自定义分区', 'Custom sections'],
  ['hideSidebarPanels', '插件与面板入口', 'Plugin and panel shortcuts'],
  ['hideSidebarDeviceFooter', '左下角设备名称行', 'Bottom-left device switcher row'],
];

export async function mount(root: HTMLElement, api: PageApi) {
  let settings = normalizeSettings(await api.storage.get());
  let locale = detectLocale(api.locale);
  let dark = api.colorScheme === 'dark';
  let disposed = false;
  let saving = false;
  let confirmReset = false;
  let resetTimer: number | null = null;
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en);
  const page = el('div', '', 'rt-page');
  const status = el('span', '', 'rt-status');
  status.setAttribute('role', 'status');
  root.replaceChildren(page);

  async function save(change: Partial<RemuStudioSettings>, msg?: string) {
    if (saving || disposed) return;
    const next = normalizeSettings({ ...settings, ...change });
    saving = true;
    page.inert = true;
    try {
      await api.storage.set(serializeSettings(next));
      settings = next;
      status.textContent = msg ?? t('已保存', 'Saved');
    } catch {
      status.textContent = t('保存失败，请重试', 'Save failed. Try again.');
    } finally {
      saving = false;
      page.inert = false;
      render();
    }
  }

  function makeToggle(key: BoolKey, labelText: string, inverted = false) {
    const row = el('label', '', 'rt-row');
    const text = el('span', labelText, 'rt-row-label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.key = key;
    box.checked = inverted ? !settings[key] : settings[key];
    box.onchange = () => void save({ [key]: inverted ? !box.checked : box.checked });
    row.append(text, box);
    return row;
  }

  function makeSelect(key: string, title: string, current: string,
    items: [string,string][], patch: (value:string) => Partial<RemuStudioSettings>) {
    const row = el('label', '', 'rt-row');
    const text = el('span', title, 'rt-row-label');
    const list = document.createElement('select');
    list.dataset.key = key;
    for (const [value, name] of items) list.add(new Option(name, value, false, current === value));
    list.onchange = () => void save(patch(list.value));
    row.append(text, list);
    return row;
  }

  function makeSection(title: string, content: HTMLElement) {
    const card = el('section', '', 'rt-card');
    card.append(el('h2', title), content);
    return card;
  }

  function exportConfig() {
    const payload = JSON.stringify(serializeSettings(settings), null, 2);
    try {
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'TabFold-settings.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Fallback to clipboard only.
    }
    void navigator.clipboard?.writeText(payload).catch(() => undefined);
    status.textContent = t('已导出 JSON 并复制到剪贴板', 'Exported JSON & copied');
  }

  async function importConfig(rawText: string) {
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid');
      const normalized = normalizeSettings(parsed);
      normalized.deviceAlias = settings.deviceAlias;
      await save(normalized, t('配置已导入并生效', 'Settings imported'));
    } catch {
      status.textContent = t('配置格式无效，请检查 JSON 内容', 'Invalid settings JSON');
    }
  }

  function render() {
    if (disposed) return;
    const focus = page.querySelector<HTMLElement>(':focus')?.dataset.key;
    page.dataset.mode = dark ? 'dark' : 'light';

    const header = el('header', '', 'rt-header');
    const titleWrap = el('div', '', 'rt-title-wrap');
    const icon = el('img', '', 'rt-brand');
    icon.alt = '';
    icon.width = icon.height = 30;
    icon.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(mark);
    titleWrap.append(
      icon,
      el('h1', manifest.page.title[locale]),
      el('span', 'v' + manifest.version, 'rt-version-pill'),
    );
    header.append(titleWrap, status);

    // 1. Tabs & interaction
    const tabsGrid = el('div', '', 'rt-options');
    for (const [key, zh, en] of tabToggles) tabsGrid.append(makeToggle(key, t(zh, en)));

    const tabsCard = makeSection(t('标签栏', 'Tabs'),tabsGrid);
    const tabsHead = el('div','','rt-tabs-head');
    tabsHead.append(tabsCard.firstElementChild!,makeToggle('showProjectRow',t('显示一级标签栏','Show project row')));
    tabsCard.prepend(tabsHead);
    for (const key of ['showGroupTabs','showProjectHost']) {
      tabsGrid.querySelector<HTMLInputElement>('[data-key="'+key+'"]')!.disabled = !settings.showProjectRow;
    }
    const sort = (settings.sortProjectTabsByStatus ? 1 : 0) + (settings.sortThreadTabsByStatus ? 2 : 0);
    const motion = settings.waveStatus ? 'wave' : settings.useTabLights ? settings.tabLightMotion : 'native';
    tabsGrid.append(
      makeSelect('statusSort',t('按状态排序','Sort by status'),String(sort),[
        ['0',t('关闭','Off')],['1',t('仅项目','Projects')],['2',t('仅会话','Chats')],['3',t('项目和会话','Both')],
      ], v=>({sortProjectTabsByStatus: v==='1'||v==='3',sortThreadTabsByStatus: v==='2'||v==='3'})),
      makeSelect('statusStyle',t('状态样式','Status style'),motion,[
        ['native',t('原生','Native')],['steady',t('静态圆点','Static dot')],['soft',t('柔和呼吸','Soft pulse')],
        ['clear',t('鲜明呼吸','Strong pulse')],['wave',t('动态波形','Waveform')],
      ],v=>({useTabLights:v!=='native',waveStatus:v==='wave',tabLightMotion:v==='steady'||v==='clear'?v:'soft'})),
      makeSelect('compactTabs',t('标签密度','Density'),settings.compactTabs?'compact':'normal',
        [['compact',t('紧凑','Compact')],['normal',t('标准','Standard')]],v=>({compactTabs:v==='compact'})),
    );
    const visualGrid = el('div', '', 'rt-options');
    for (const [key, zh, en] of visualToggles) visualGrid.append(makeToggle(key, t(zh, en)));
    const deviceGrid = el('div', '', 'rt-options');
    deviceGrid.append(makeToggle('showDeviceName',t('顶部设备名','Device name at top')));
    const aliasRow = el('label', '', 'rt-row');
    aliasRow.append(el('span', t('设备显示名', 'Device label'), 'rt-row-label'));
    const alias = document.createElement('input');
    alias.type = 'text';
    alias.maxLength = 64;
    alias.dataset.key = 'deviceAlias';
    alias.placeholder = t('自动识别', 'Automatic');
    alias.value = settings.deviceAlias;
    alias.onchange = () => void save({ deviceAlias: alias.value.trim() });
    alias.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) alias.blur(); };
    aliasRow.append(alias);
    deviceGrid.append(
      aliasRow,
      makeSelect('collapsedSidebarStyle', t('侧栏收起时', 'Collapsed style'),settings.collapsedSidebarStyle, [
        ['rail', t('图标轨', 'Icon rail')],['wheel', t('半圆轮盘', 'Wheel')],
        ['pill', t('悬浮胶囊', 'Floating pill')],['off', t('原生', 'Native')],
      ],v=>({collapsedSidebarStyle:v as RemuStudioSettings['collapsedSidebarStyle']})),
    );
    const hover = makeSelect('dockHover',t('悬浮展开','On hover'),settings.dockHover,
      [['all',t('全部展开','Full menu')],['single',t('仅当前图标','One icon')]],
      v=>({dockHover:v==='single'?'single':'all'}));
    const preview = makeSelect('dockPreview',t('悬浮预览','Preview'),settings.dockPreview,
      [['title',t('精简 · 标题','Title only')],['detail',t('详细 · 进度与回答','Progress & answers')]],
      v=>({dockPreview:v==='detail'?'detail':'title'}));
    deviceGrid.append(hover,preview);
    for (const [key, label] of [
      ['sidebarGroupLimit',t('群聊最多显示','Group chat limit')],
      ['sidebarRecentLimit',t('最近会话最多显示','Recent chat limit')],
    ] as const) {
      const row = el('label','','rt-row');
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '-1';
      input.step = '1';
      input.required = true;
      input.dataset.key = key;
      input.value = String(settings[key]);
      input.title = t('输入正整数或 -1','Enter a positive integer or -1');
      input.onkeydown = e => { if (e.key==='Enter') input.blur(); };
      input.onchange = () => {
        const value = input.valueAsNumber;
        if (!Number.isSafeInteger(value) || (value!==-1 && value<1)) {
          input.value = String(settings[key]);
          status.textContent = input.title;
          return;
        }
        void save({[key]:value});
      };
      row.append(el('span',label,'rt-row-label'),input);
      deviceGrid.append(row);
    }
    deviceGrid.append(el('span',t('-1 自动分配，两栏共 10 条','-1 shares 10 rows across both lists'),'rt-limit-hint'));

    for (const [key, zh, en] of sidebarVisibilityToggles) deviceGrid.append(makeToggle(key, t(zh, en), true));

    // 4. Sync & management
    const actionsRow = el('div', '', 'rt-btn-row');
    const exportBtn = el('button', t('导出配置', 'Export'), 'rt-btn rt-btn-primary');
    exportBtn.type = 'button';
    exportBtn.dataset.key = 'exportSettings';
    exportBtn.onclick = exportConfig;

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'application/json,.json';
    fileInput.hidden = true;
    fileInput.onchange = () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      void file.text().then((txt) => importConfig(txt));
      fileInput.value = '';
    };

    const importFileBtn = el('button', t('导入配置', 'Import'), 'rt-btn');
    importFileBtn.type = 'button';
    importFileBtn.dataset.key = 'importFile';
    importFileBtn.onclick = () => fileInput.click();

    importFileBtn.title = t('导入 JSON 并保留本机设备名','Import JSON and keep the local device name');
    actionsRow.append(importFileBtn, exportBtn, fileInput);

    if (settings.hiddenGroups.length > 0) {
      const restoreGroupsBtn = el(
        'button',
        t(`恢复已隐藏群聊 (${settings.hiddenGroups.length})`, `Restore hidden groups (${settings.hiddenGroups.length})`),
        'rt-btn',
      );
      restoreGroupsBtn.type = 'button';
      restoreGroupsBtn.dataset.key = 'restoreHiddenGroups';
      restoreGroupsBtn.onclick = () => void save({ hiddenGroups: [] }, t('已恢复全部群聊标签', 'Hidden groups restored'));
      actionsRow.append(restoreGroupsBtn);
    }

    const resetBtn = el(
      'button',
      confirmReset ? t('再次点击确认重置', 'Click again to reset') : t('恢复默认设置', 'Reset defaults'),
      confirmReset ? 'rt-btn rt-btn-danger' : 'rt-btn rt-btn-ghost',
    );
    resetBtn.type = 'button';
    resetBtn.dataset.key = 'resetDefaults';
    resetBtn.onclick = () => {
      if (!confirmReset) {
        confirmReset = true;
        if (resetTimer !== null) clearTimeout(resetTimer);
        resetTimer = window.setTimeout(() => { confirmReset = false; render(); }, 3500);
        render();
        return;
      }
      confirmReset = false;
      if (resetTimer !== null) clearTimeout(resetTimer);
      void save({ ...DEFAULT_SETTINGS, deviceAlias: settings.deviceAlias }, t('已恢复默认设置（保留设备名）', 'Defaults restored'));
    };
    actionsRow.append(resetBtn);

    const native = makeToggle('nativeHostUI', t('仅启用标签栏', 'Tabs only'));
    native.title = t('暂停侧栏和内容区调整，保留设置','Pause interface changes without losing settings');
    header.append(native);
    for (const grid of [deviceGrid,visualGrid]) {
      for (const input of grid.querySelectorAll<HTMLInputElement>('input, select')) input.disabled = settings.nativeHostUI;
    }
    if (settings.collapsedSidebarStyle==='wheel' || settings.collapsedSidebarStyle==='off') {
      for (const row of [hover,preview]) row.querySelector('select')!.disabled = true;
    }
    page.replaceChildren(header,
      tabsCard,
      makeSection(t('侧栏显示', 'Sidebar'),deviceGrid),
      makeSection(t('界面', 'Interface'),visualGrid),
      actionsRow,
    );
    if (focus) page.querySelector<HTMLElement>('[data-key="' + CSS.escape(focus) + '"]')?.focus({ preventScroll: true });
  }

  const stop = [
    api.storage.onChange((raw) => { settings = normalizeSettings(raw); render(); }),
    api.onLocaleChange((v) => { locale = detectLocale(v); render(); }),
    api.onColorSchemeChange((v) => { dark = v === 'dark'; render(); }),
  ];
  render();
  return () => {
    disposed = true;
    if (resetTimer !== null) clearTimeout(resetTimer);
    stop.forEach((off) => off());
    page.remove();
  };
}
