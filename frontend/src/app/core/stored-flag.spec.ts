import { effect, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { storedFlag } from './stored-flag';

describe('storedFlag', () => {
  const key = 'rebuilder.test.flag';
  afterEach(() => localStorage.removeItem(key));

  it('starts from the default when nothing is stored', () => {
    expect(storedFlag(key, true)()).toBe(true);
  });

  it('remembers the last value', () => {
    storedFlag(key, true).set(false);
    expect(localStorage.getItem(key)).toBe('false');
    expect(storedFlag(key, true)()).toBe(false);
  });

  it('ignores a stored value that is not a boolean', () => {
    localStorage.setItem(key, 'yes');
    expect(storedFlag(key, false)()).toBe(false);
  });

  it('reads untracked inside update() so calling update() in an effect does not self-trigger', () => {
    const flag = storedFlag(key, false);
    const trigger = signal(0);
    let runs = 0;
    TestBed.runInInjectionContext(() => {
      effect(() => {
        trigger();
        runs++;
        flag.update((v) => !v);
      });
    });
    TestBed.flushEffects();
    expect(runs).toBe(1);
    expect(flag()).toBe(true);
  });
});
