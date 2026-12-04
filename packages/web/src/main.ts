export function appTitle(): string {
  return 'PromptTrace';
}

const root = typeof document !== 'undefined' ? document.getElementById('root') : null;
if (root) {
  root.textContent = appTitle();
}
