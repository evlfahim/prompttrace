import { describe, it, expect } from 'vitest';
import { activate } from '../src/extension.js';

describe('vscode-ext scaffold', () => {
  it('activates without throwing', () => {
    const ctx = { subscriptions: [] as { dispose(): unknown }[] };
    expect(() => activate(ctx)).not.toThrow();
    expect(ctx.subscriptions.length).toBe(1);
  });
});
