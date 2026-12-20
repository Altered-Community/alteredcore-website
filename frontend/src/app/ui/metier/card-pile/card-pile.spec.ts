import { TestBed } from '@angular/core/testing';
import { cardLocale } from '../../../core/i18n/locale.service';
import { PrintedImageAvailability } from '../card-art/printed-image-availability';
import type { Card } from '../card-models';
import { AcCardPile } from './card-pile';

const SAMPLE_CARD: Card = {
  reference: 'ALT_CORE_B_AX_99_C',
  name: 'Kelon Cylinder',
};

describe('AcCardPile (NUM-003)', () => {
  afterEach(() => {
    TestBed.inject(PrintedImageAvailability).clear();
    TestBed.resetTestingModule();
  });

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

  it('falls back to live <ac-rendered-card> when the front print image is missing', () => {
    const unprintedCard: Card = {
      reference: 'ALT_ALIZE_B_LY_39_E',
      name: { fr: 'Tour de Passe-Passe' },
      faction: { code: 'LY', name: 'Lyra' },
      rarity: { reference: 'EXALTED' },
      cardType: { reference: 'SPELL', name: { fr: 'Sort' } },
      mainCost: 1,
      recallCost: 1,
      mainEffect: { fr: 'Échangez une carte.' },
    };

    const availability = TestBed.inject(PrintedImageAvailability);
    availability.markMissing('ALT_ALIZE_B_LY_39_E', cardLocale());

    const fixture = TestBed.createComponent(AcCardPile);
    fixture.componentRef.setInput('card', unprintedCard);
    fixture.componentRef.setInput('quantity', 1);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.face.front ac-rendered-card')).not.toBeNull();
    expect(el.querySelector('.face.front ac-card-art')).toBeNull();
  });

  it('highlights the brush button when an ownership warning is present without marking the pile as a legality issue', () => {
    const fixture = TestBed.createComponent(AcCardPile);
    fixture.componentRef.setInput('card', SAMPLE_CARD);
    fixture.componentRef.setInput('quantity', 2);
    fixture.componentRef.setInput('illustrations', true);
    fixture.componentRef.setInput('warning', 'Seulement 0 exemplaire possédé');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.classList).not.toContain('issue');
    expect(el.querySelector('.marker')).toBeNull();
    const brush = el.querySelector<HTMLButtonElement>('button.illustrate');
    expect(brush?.classList).toContain('warn');
    expect(brush?.getAttribute('aria-label')).toBe('Choisir les illustrations de Kelon Cylinder');
    expect(brush?.getAttribute('aria-description')).toBe('Seulement 0 exemplaire possédé');
    expect(brush?.getAttribute('title')).toContain('Seulement 0 exemplaire possédé');
  });
});
