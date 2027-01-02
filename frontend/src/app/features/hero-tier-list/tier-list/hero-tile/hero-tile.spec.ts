import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../../core/bootstrap/site-bootstrap.service';
import type { Hero } from '../../core/heroes';
import { HeroTile } from './hero-tile';

const SIERRA: Hero = {
  id: 'AX-001',
  name: 'Sierra & Oddball',
  faction: 'AX',
  reference: 'ALT_CORE_B_AX_01_C',
  set: 'CORE',
};

const KOJO: Hero = {
  id: 'BR-001',
  name: 'Kojo & Booda',
  faction: 'BR',
  reference: 'ALT_CORE_B_BR_01_C',
  set: 'CORE',
};

describe('HeroTile', () => {
  beforeEach(() => {
    setRuntimeConfigForTests({
      services: { cdn: 'https://cdn.example', cardApi: 'https://cards.example' },
    });
  });

  afterEach(() => {
    resetRuntimeConfigForTests();
    TestBed.resetTestingModule();
  });

  it('renders faction token, tooltip, optional name strip, and marks loaded on img load', () => {
    TestBed.configureTestingModule({ imports: [HeroTile] });
    const fixture = TestBed.createComponent(HeroTile);
    fixture.componentRef.setInput('hero', SIERRA);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.getAttribute('title')).toBe('Sierra & Oddball · Axiom');
    expect(host.style.getPropertyValue('--ac-hero-tile-faction')).toBe('var(--ac-faction-axiom)');
    expect(host.querySelector('.name')?.textContent?.trim()).toBe('Sierra & Oddball');

    const img = host.querySelector<HTMLImageElement>('img')!;
    expect(img.getAttribute('src')).toBe('https://cdn.example/illustrations/CORE/ALT_CORE_B_AX_01_C_FRAMELESS_T1.webp');
    expect(img.getAttribute('crossorigin')).toBe('anonymous');
    expect(host.querySelector('.art')?.classList.contains('is-loaded')).toBe(false);

    img.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(host.querySelector('.art')?.classList.contains('is-loaded')).toBe(true);

    fixture.componentRef.setInput('showName', false);
    fixture.detectChanges();
    expect(host.querySelector('.name')).toBeNull();
  });

  it('steps through fallback art sources on error, hides img when exhausted, and resets on hero change', () => {
    TestBed.configureTestingModule({ imports: [HeroTile] });
    const fixture = TestBed.createComponent(HeroTile);
    fixture.componentRef.setInput('hero', SIERRA);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(host.querySelector('img')?.getAttribute('src')).toContain('/illustrations_hd/CORE/ALT_CORE_B_AX_01_C_FRAMELESS_T1.jpg');

    host.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(host.querySelector('img')?.getAttribute('src')).toContain('/cards/assets/CORE/ALT_CORE_B_AX_01_C.webp');

    host.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(host.querySelector('img')).toBeNull();

    // Switching hero resets back to the first source
    fixture.componentRef.setInput('hero', KOJO);
    fixture.detectChanges();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example/illustrations/CORE/ALT_CORE_B_BR_01_C_FRAMELESS_T1.webp');
  });
});
