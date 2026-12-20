import { TestBed } from '@angular/core/testing';
import type { Card } from '../card-models';
import { AcDeckRow } from './deck-row';

const card: Card = { reference: 'ALT_CORE_B_LY_10_C', name: 'Chanteuse', cardType: { reference: 'CHARACTER' } };

describe('AcDeckRow', () => {
  function render(inputs: Record<string, unknown>): HTMLElement {
    const fixture = TestBed.createComponent(AcDeckRow);
    fixture.componentRef.setInput('card', card);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('marks a line that breaks a rule, with the reasons', () => {
    const el = render({ quantity: 2, issues: ['Hors de la faction du héros', 'Carte bannie'] });
    expect(el.classList).toContain('invalid');
    expect(el.querySelector('.issue')?.getAttribute('aria-label')).toBe('Hors de la faction du héros · Carte bannie');
  });

  it('shows no marker on a valid line', () => {
    const el = render({ quantity: 2 });
    expect(el.classList).not.toContain('invalid');
    expect(el.querySelector('.issue')).toBeNull();
  });

  it('replaces the stepper by the reason when the card cannot be added', () => {
    const el = render({ max: 0, blockedReason: 'Cartes uniques interdites en Standard No Unique' });
    expect(el.querySelector('ac-stepper')).toBeNull();
    expect(el.querySelector('.blocked')?.getAttribute('title')).toBe('Cartes uniques interdites en Standard No Unique');
  });

  it('shows Unique faction, OOF tag, serial, powers, costs alongside stepper, and effect preview in detailed mode (FV-2)', () => {
    const unique: Card = {
      reference: 'ALT_CORE_B_OR_17_U_4785',
      collectorNumberFormatedId: 'BTG-137-U-4785',
      name: { fr: 'Jeanne d’Arc' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'UNIQUE' },
      cardType: { reference: 'CHARACTER' },
      mainCost: 4,
      recallCost: 3,
      forestPower: 3,
      mountainPower: 2,
      oceanPower: 0,
      mainEffect: { fr: '{H} [Sabotez].' },
      echoEffect: { fr: '{D} : Piochez.' },
    };
    const fixture = TestBed.createComponent(AcDeckRow);
    fixture.componentRef.setInput('card', unique);
    fixture.componentRef.setInput('detailed', true);
    fixture.componentRef.setInput('zoomable', true);
    fixture.componentRef.setInput('quantity', 0);
    fixture.componentRef.setInput('max', 1);
    const zoomed = vi.fn();
    fixture.componentInstance.zoom.subscribe(zoomed);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('img.faction')?.getAttribute('alt')).toBe('Axiom');
    expect(el.querySelector('.oof')?.textContent?.trim()).toBe('HF');
    expect(el.querySelector('.serial')?.textContent?.trim()).toBe('BTG-137-U-4785');
    expect(el.querySelectorAll('.powers .pow')).toHaveLength(3);
    expect(el.querySelector('.costs .main')?.textContent?.trim()).toBe('4');
    expect(el.querySelector('.costs .res')?.textContent?.trim()).toBe('3');
    expect(el.querySelector('ac-stepper')).not.toBeNull();
    expect(el.querySelector('.effect-preview')?.textContent).toContain('Sabotez');
    expect(el.querySelector('.effect-preview')?.textContent).toContain('Piochez');

    el.querySelector<HTMLButtonElement>('button.name-btn')!.click();
    expect(zoomed).toHaveBeenCalledTimes(1);
  });

  it('shows OOF tag for out-of-faction Rares (R2) in detailed mode', () => {
    const oofRare: Card = {
      reference: 'ALT_CORE_B_AX_04_R2',
      name: 'Élémentaire',
      faction: { code: 'BR', name: 'Bravos' },
      rarity: { reference: 'RARE' },
      mainCost: 2,
      recallCost: 2,
    };
    const fixture = TestBed.createComponent(AcDeckRow);
    fixture.componentRef.setInput('card', oofRare);
    fixture.componentRef.setInput('detailed', true);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.oof')).not.toBeNull();
  });

  it('renders an ownership warning as a brush indicator and emits warningClick when actionable', () => {
    const fixture = TestBed.createComponent(AcDeckRow);
    fixture.componentRef.setInput('card', card);
    fixture.componentRef.setInput('warning', 'Seulement 0 exemplaire possédé');
    fixture.componentRef.setInput('warningAction', true);
    const clicked = vi.fn();
    fixture.componentInstance.warningClick.subscribe(clicked);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.classList).not.toContain('invalid');
    const warnBtn = el.querySelector<HTMLButtonElement>('button.warning--btn');
    expect(warnBtn).not.toBeNull();
    expect(warnBtn!.getAttribute('aria-label')).toBe('Seulement 0 exemplaire possédé');
    warnBtn!.click();
    expect(clicked).toHaveBeenCalledTimes(1);
  });
});
