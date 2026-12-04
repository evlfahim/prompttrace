import { describe, it, expect } from 'vitest';
import { appTitle } from '../src/main.js';

describe('web scaffold', () => {
  it('renders app title', () => {
    expect(appTitle()).toBe('PromptTrace');
  });
});
