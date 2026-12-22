import { TestBed } from '@angular/core/testing';
import type { Card } from '../card-models';
import { AcCardPile } from './card-pile';

const SAMPLE_CARD: Card = {
  reference: 'ALT_CORE_B_AX_99_C',
  name: 'Kelon Cylinder',
};

describe('AcCardPile (NUM-003)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('orders 3-copy back layers from back-most prints[2] to middle prints[1] and renders prints[0] on front', () => {
    const fixture = TestBed.createComponent(AcCardPile);
    fixture.componentRef.setInput('card', SAMPLE_CARD);
    fixture.componentRef.setInput('quantity', 3);
    fixture.componentRef.setInput('prints', ['ALT_CORE_B_AX_01_C', 'ALT_CORE_A_AX_01_C', 'ALT_CORE_P_AX_01_C']);
    fixture.componentRef.setInput('issues', ['Trop d’exemplaires']);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const layers = [...el.querySelectorAll<HTMLElement>('.face.layer')];
    expect(layers).toHaveLength(2);
    expect(layers[0].style.getPropertyValue('--i')).toBe('0');
    expect(layers[1].style.getPropertyValue('--i')).toBe('1');

    const inst = fixture.componentInstance as unknown as {
      frontReference: () => string;
      layers: () => { i: number; reference: string }[];
    };
    expect(inst.layers()).toEqual([
      { i: 0, reference: 'ALT_CORE_P_AX_01_C' },
      { i: 1, reference: 'ALT_CORE_A_AX_01_C' },
    ]);
    expect(inst.frontReference()).toBe('ALT_CORE_B_AX_01_C');
    expect(el.style.getPropertyValue('--pile-behind')).toBe('2');
    expect(el.querySelector('.marker')?.getAttribute('aria-label')).toBe('Trop d’exemplaires');
  });

  it('falls back to card.reference when prints is null or shorter than quantity', () => {
    const fixture = TestBed.createComponent(AcCardPile);
    fixture.componentRef.setInput('card', SAMPLE_CARD);
    fixture.componentRef.setInput('quantity', 3);
    fixture.componentRef.setInput('prints', ['ALT_CORE_B_AX_01_C']);
    fixture.detectChanges();

    const inst = fixture.componentInstance as unknown as {
      frontReference: () => string;
      layers: () => { i: number; reference: string }[];
    };
    expect(inst.frontReference()).toBe('ALT_CORE_B_AX_01_C');
    expect(inst.layers()).toEqual([
      { i: 0, reference: 'ALT_CORE_B_AX_99_C' },
      { i: 1, reference: 'ALT_CORE_B_AX_99_C' },
    ]);
  });
});
