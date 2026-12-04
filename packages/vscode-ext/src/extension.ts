export interface ExtensionContextLike {
  subscriptions: { dispose(): unknown }[];
}

export function activate(context: ExtensionContextLike): void {
  context.subscriptions.push({ dispose: () => undefined });
}

export function deactivate(): void {}
