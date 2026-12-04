import { describe, it, expect } from 'vitest';
import { greet, CORE_VERSION } from '../src/index.js';

describe('core scaffold', () => {
  it('exports a greeting', () => {
    expect(greet()).toBe('prompttrace core');
  });
  it('exposes a version', () => {
    expect(CORE_VERSION).toBe('0.1.0');
  });
});
