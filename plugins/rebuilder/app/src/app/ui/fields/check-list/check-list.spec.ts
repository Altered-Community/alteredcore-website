import { TestBed } from '@angular/core/testing';
import { AcCheckList } from './check-list';

describe('AcCheckList search field (touch keyboard)', () => {
  function setup() {
    const fixture = TestBed.createComponent(AcCheckList);
    fixture.componentRef.setInput('label', 'effet');
    fixture.componentRef.setInput('options', [
      { id: 1, text: 'Épuisé' },
      { id: 2, text: 'Défausser' },
    ]);
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type=search]')!;
    const writes: string[] = [];
    const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: () => native.get!.call(input) as string,
      set: (v: string) => {
        writes.push(v);
        native.set!.call(input, v);
      },
    });
    /** What the keyboard does: the field changes, then `input`. */
    const type = (text: string) => {
      native.set!.call(input, text);
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const shown = () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('.option')].map((o) => o.textContent?.trim());
    return { fixture, input, writes, type, shown };
  }

  it('never writes back what the user typed (an accent composed by the keyboard stays)', () => {
    const { input, writes, type, shown } = setup();
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    type('d');
    type('dé');
    input.dispatchEvent(new CompositionEvent('compositionend'));
    type('déf');
    expect(writes).toEqual([]);
    expect(input.value).toBe('déf');
    expect(shown()).toEqual(['Défausser']);
  });

  it('ignores Enter while a word is composed, picks the first match after', () => {
    const { fixture, input, writes, type } = setup();
    const picked: number[][] = [];
    fixture.componentInstance.values.subscribe((v) => picked.push(v.map((o) => o.id)));
    type('épu');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, cancelable: true }));
    fixture.detectChanges();
    expect(picked).toEqual([]);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    fixture.detectChanges();
    expect(picked).toEqual([[1]]);
    // Emptied after the pick: the one write.
    expect(writes).toEqual(['']);
    expect(input.value).toBe('');
  });
});
