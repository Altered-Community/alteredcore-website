import { TestBed } from '@angular/core/testing';
import type { DeckGroup } from '../../shared/domain/deck-view';
import { DecklistTable } from './decklist-table';

const group: DeckGroup = {
  id: 'characters',
  label: 'Personnages',
  count: 3,
  distinct: 2,
  lines: [
    {
      quantity: 2,
      card: {
        reference: 'ALT_CORE_B_YZ_11_C',
        name: 'Baba',
        cardType: { reference: 'CHARACTER' },
        rarity: { reference: 'COMMON' },
        mainCost: 3,
        recallCost: 2,
        forestPower: 1,
        mountainPower: 2,
        oceanPower: 4,
      },
    },
    {
      quantity: 1,
      card: {
        reference: 'ALT_CORE_B_YZ_99_C',
        name: '',
        cardType: { reference: 'SPELL' },
        rarity: { reference: 'RARE' },
        mainCost: 1,
        recallCost: 1,
      },
    },
  ],
};

describe('DecklistTable', () => {
  it('renders a semantic table with accessible column headers and sr-only biome labels (WND-037, WND-073)', () => {
    const fixture = TestBed.createComponent(DecklistTable);
    fixture.componentRef.setInput('group', group);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const table = el.querySelector('table');
    expect(table).not.toBeNull();
    const headingId = el.querySelector('h2')!.id;
    expect(headingId).toBeTruthy();
    expect(table!.getAttribute('aria-labelledby')).toBe(headingId);

    const headers = Array.from(table!.querySelectorAll('thead th[scope="col"]'));
    expect(headers).toHaveLength(6);
    expect(headers.map((h) => h.textContent!.trim())).toEqual(['Qté', 'Carte', 'Coût', 'Forêt', 'Montagne', 'Océan']);
    expect(table!.querySelector('thead [aria-hidden="true"]')?.tagName.toLowerCase()).toBe('i');
    expect(table!.querySelector('thead tr')!.getAttribute('aria-hidden')).toBeNull();

    const rows = Array.from(table!.querySelectorAll('tbody tr'));
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Baba');
    expect(rows[1].textContent).toContain('ALT_CORE_B_YZ_99_C');
    expect(rows[1].querySelectorAll('td.val')[0].textContent!.trim()).toBe('—');
  });
});
