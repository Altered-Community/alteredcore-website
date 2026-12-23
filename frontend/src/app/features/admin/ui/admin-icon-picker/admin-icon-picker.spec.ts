import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AdminIconPicker } from './admin-icon-picker';

describe('AdminIconPicker', () => {
  it('opens icon grid, filters icons, and selects a Lucide icon name', () => {
    TestBed.configureTestingModule({});
    const fixture = TestBed.createComponent(AdminIconPicker);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const toggleBtn = el.querySelector<HTMLButtonElement>('button[acButton]');
    toggleBtn?.click();
    fixture.detectChanges();

    const search = el.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search).not.toBeNull();
    if (search) {
      search.value = 'trophy';
      search.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();

    const tiles = el.querySelectorAll<HTMLButtonElement>('.admin-icon-picker__tile');
    expect(tiles.length).toBeGreaterThan(0);
    tiles[0].click();
    fixture.detectChanges();

    expect(fixture.componentInstance.value()).toBe('trophy');
    expect(el.querySelector('.admin-icon-picker__grid')).toBeNull();
  });
});
