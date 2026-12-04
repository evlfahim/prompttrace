import * as vscode from 'vscode';
import * as path from 'node:path';
import * as os from 'node:os';
import { TraceStore, replay } from '@prompttrace/core';
import { listTraceItems, totalSpend, costBadgeText, traceDetailMarkdown } from './panel.js';

export interface ExtensionContextLike {
  subscriptions: { dispose(): unknown }[];
  globalState?: { get<T>(key: string, defaultValue?: T): T | undefined; update(key: string, value: unknown): Thenable<void> };
  workspaceState?: { get<T>(key: string, defaultValue?: T): T | undefined; update(key: string, value: unknown): Thenable<void> };
  extensionUri?: { fsPath: string };
}

function defaultDbPath(): string {
  const dir = process.env.PROMPTTRACE_HOME ?? path.join(os.homedir(), '.prompttrace');
  return path.join(dir, 'traces.db');
}

function getStore(context: ExtensionContextLike): TraceStore {
  const configured = vscode.workspace.getConfiguration('prompttrace').get<string>('dbPath');
  const fallback = context.globalState?.get<string>('prompttrace.dbPath');
  const path = (configured && configured.trim()) ? configured : (fallback && fallback.trim() ? fallback : undefined);
  return new TraceStore(path ?? defaultDbPath());
}

class TraceTreeProvider implements vscode.TreeDataProvider<{ id: string }> {
  private _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChange.event;
  constructor(private store: TraceStore) {}
  refresh() { this._onDidChange.fire(); }
  getTreeItem(el: { id: string }): vscode.TreeItem {
    const t = this.store.get(el.id);
    const item = new vscode.TreeItem(t ? t.model : el.id, vscode.TreeItemCollapsibleState.None);
    if (t) {
      item.description = `${t.prompt.slice(0, 50).replace(/\n/g, ' ')}`;
      item.tooltip = `${t.model}\n${t.prompt}`;
      item.iconPath = new vscode.ThemeIcon(t.failureReason ? 'error' : 'check');
    }
    return item;
  }
  getChildren(): { id: string }[] {
    return this.store.list({ limit: 50, order: 'desc' }).map((t) => ({ id: t.id }));
  }
}

export function activate(context: ExtensionContextLike): void {
  const store = getStore(context);
  const provider = new TraceTreeProvider(store);
  const tree = vscode.window.createTreeView('prompttrace.traces', { treeDataProvider: provider });
  context.subscriptions.push(tree);

  const badge = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  badge.command = 'prompttrace.showCosts';
  const refreshBadge = () => {
    try {
      const total = totalSpend(store);
      badge.text = `$(graph) PromptTrace: $${total.toFixed(4)}`;
      badge.tooltip = 'Total recorded spend — click to show details';
      badge.show();
    } catch {
      badge.hide();
    }
  };
  refreshBadge();
  context.subscriptions.push(badge);

  const showDetail = vscode.commands.registerCommand('prompttrace.showTrace', async (el?: { id: string }) => {
    const id = el?.id ?? (await vscode.window.showQuickPick(listTraceItems(store, 20).map((i) => ({ label: i.label, description: i.description, detail: i.detail, id: i.id })), { placeHolder: 'Select a trace' }))?.id;
    if (!id) return;
    const t = store.get(id);
    if (!t) { vscode.window.showWarningMessage('Trace not found'); return; }
    const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: traceDetailMarkdown(t) });
    await vscode.window.showTextDocument(doc, { preview: true });
  });

  const replayCmd = vscode.commands.registerCommand('prompttrace.replay', async (el?: { id: string }) => {
    const id = el?.id ?? (await vscode.window.showQuickPick(listTraceItems(store, 20).map((i) => ({ label: i.label, description: i.description, detail: i.detail, id: i.id })), { placeHolder: 'Select a trace to replay' }))?.id;
    if (!id) return;
    const t = store.get(id);
    if (!t) { vscode.window.showWarningMessage('Trace not found'); return; }
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Replaying ${t.id.slice(0, 8)}…` }, async () => {
      try {
        const result = await replay(store, id, async () => ({ output: t.output ?? '', model: t.model }), { store });
        provider.refresh();
        refreshBadge();
        vscode.window.showInformationMessage(`Replay ${result.outputMatch ? 'matched' : 'differed'} — cost Δ ${result.costDelta !== null ? result.costDelta.toFixed(4) : 'n/a'}`);
      } catch (err: any) {
        vscode.window.showErrorMessage(`Replay failed: ${err?.message ?? err}`);
      }
    });
  });

  const showCosts = vscode.commands.registerCommand('prompttrace.showCosts', async () => {
    const total = totalSpend(store);
    const items = listTraceItems(store, 10);
    const pick = await vscode.window.showQuickPick([
      { label: `Total spend: $${total.toFixed(4)}`, description: 'click to refresh' },
      ...items.map((i) => ({ label: i.label, description: i.description, detail: i.detail, id: i.id })),
    ], { placeHolder: 'PromptTrace costs' });
    if (pick && (pick as any).id) await vscode.commands.executeCommand('prompttrace.showTrace', { id: (pick as any).id });
  });

  const refresh = vscode.commands.registerCommand('prompttrace.refresh', () => { provider.refresh(); refreshBadge(); });

  context.subscriptions.push(showDetail, replayCmd, showCosts, refresh);
}

export function deactivate(): void {}
