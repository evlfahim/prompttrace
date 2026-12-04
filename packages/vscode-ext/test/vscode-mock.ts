export class EventEmitter<T = any> {
  private listeners: ((e: T) => void)[] = [];
  get event() { return (fn: (e: T) => void) => { this.listeners.push(fn); return { dispose: () => {} }; }; }
  fire(e?: T) { for (const l of this.listeners) l(e as T); }
  dispose() {}
}
export class ThemeIcon { constructor(public id: string) {} }
export class TreeItem {
  label: string; collapsibleState: any; description?: string; tooltip?: string; iconPath?: any;
  constructor(label: string, collapsibleState: any) { this.label = label; this.collapsibleState = collapsibleState; }
}
export const TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 };
export const StatusBarAlignment = { Left: 1, Right: 2 };
export const ProgressLocation = { Notification: 15 };
export const window = {
  createTreeView: (_id: string, _opts: any) => ({ dispose: () => {} }),
  createStatusBarItem: (_loc: any, _prio: any) => ({ text: '', tooltip: '', command: '', show() {}, hide() {}, dispose: () => {} }),
  showQuickPick: async (items: any[]) => items[0],
  showTextDocument: async () => ({}),
  showInformationMessage: async () => undefined,
  showWarningMessage: async () => undefined,
  showErrorMessage: async () => undefined,
  withProgress: async (_opts: any, task: () => Promise<unknown>) => task(),
};
export const workspace = {
  openTextDocument: async (opts: any) => ({ language: opts.language, getText: () => opts.content }),
  getConfiguration: (_section?: string) => ({ get: (_key: string, _default?: any) => globalThis.__ptConfig?.[_key] ?? _default }),
};
export const commands = {
  registerCommand: (_id: string, _fn: any) => ({ dispose: () => {} }),
  executeCommand: async () => undefined,
};
