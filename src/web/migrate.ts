// Run once per profile and origin. Keep both the old extension and any existing
// new layout intact. Only copy the small set of keys the tabs actually use.
export function copyLayout(storage: Storage, names: string[]): void {
  for (const name of names) {
    try {
      const key = "tabfold:" + name;
      if (storage.getItem(key) !== null) continue;
      const previous = storage.getItem("remu-tabs:" + name) ?? storage.getItem("remu-studio:" + name);
      if (previous !== null) storage.setItem(key, previous);
    } catch { /* A restricted webview may have no writable storage. */ }
  }
}

export function migrateLayout(): void {
  try {
    copyLayout(window.localStorage, ["subthread-folds:v1", "workspace-split:v1", "meta-cache:v1", "opened-subtabs:v1", "tab-activity-read:v1", "group-positions:v1"]);
    copyLayout(window.sessionStorage, ["last-session-id", "closed-tabs:v1", "pane-id"]);
  } catch { /* Access to window.localStorage can itself throw. */ }
}
