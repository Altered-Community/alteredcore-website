import { TestBed } from '@angular/core/testing';
import type { Card } from '../card-models';
import { AcCardTile } from './card-tile';

const card = { reference: 'ALT_CORE_B_YZ_17_R1', name: 'Le Kraken', faction: { code: 'YZ' } } as unknown as Card;

describe('AcCardTile', () => {
  function render(inputs: Record<string, unknown>): HTMLElement {
    const fixture = TestBed.createComponent(AcCardTile);
    fixture.componentRef.setInput('card', card);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows « + » when editing a deck', () => {
    expect(render({}).querySelector('button[aria-label="Ajouter Le Kraken au deck"]')).not.toBeNull();
  });

  it('says why a card cannot be added instead of a disabled « + »', () => {
    const el = render({ max: 0, blockedReason: 'Cartes uniques interdites en Standard No Unique' });
    expect(el.querySelector('button')).toBeNull();
    expect(el.querySelector('.blocked')?.getAttribute('title')).toBe('Cartes uniques interdites en Standard No Unique');
    expect(el.querySelector('.blocked .ac-sr-only')?.textContent).toBe('Cartes uniques interdites en Standard No Unique');
  });

  it('shows only the card in the card browser (plain)', () => {
    const el = render({ plain: true, quantity: 2 });
    expect(el.querySelector('button')).toBeNull();
    expect(el.querySelector('.qty')).toBeNull();
    expect(el.getAttribute('aria-label')).toBe('Le Kraken');
  });

  it('marks nested Unique card decorative inside zoom button and exposes accessible summary via aria-describedby (V-M19)', () => {
    const uniqueCard = {
      reference: 'ALT_CORE_B_AX_04_U_42',
      name: { fr: 'Élémentaire de Kélon' },
      faction: { code: 'AX' },
      mainCost: 2,
      recallCost: 3,
      forestPower: 1,
      mountainPower: 2,
      oceanPower: 0,
      mainEffect: { fr: '{J} Piochez une carte.' },
    } as unknown as Card;
    const fixture = TestBed.createComponent(AcCardTile);
    fixture.componentRef.setInput('card', uniqueCard);
    fixture.componentRef.setInput('zoomable', true);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const zoomBtn = el.querySelector<HTMLButtonElement>('button.visual.zoom')!;
    const uniqueEl = zoomBtn.querySelector('ac-unique-card')!;
    expect(uniqueEl.getAttribute('aria-hidden')).toBe('true');
    expect([...uniqueEl.querySelectorAll('.ac-card-biomes [role="listitem"]')].map((n) => n.textContent?.trim())).toEqual(['1', '2', '0']);

    const descId = zoomBtn.getAttribute('aria-describedby');
    expect(descId).toBeTruthy();
    const summary = el.querySelector(`#${descId}`);
    expect(summary).not.toBeNull();
    expect(summary!.closest('button')).toBeNull();
    expect(summary!.textContent).toContain('Forêt 1');
    expect(summary!.textContent).toContain('Piochez une carte.');
  });
});
