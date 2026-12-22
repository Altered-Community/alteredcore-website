import { TestBed } from '@angular/core/testing';
import type { Card } from '../card-models';
import { AcCardSnapshot } from '../rendered-card/card-snapshot.service';
import { AcCardTile } from '../card-tile/card-tile';
import { AcUniqueCard } from './unique-card';

/** Shape of `/api/cards` without `locale` (text fields are locale maps). */
const unique: Card = {
  reference: 'ALT_CORE_B_OR_17_U_4785',
  collectorNumberFormatedId: 'BTG-137-U-4785',
  transfuge: true,
  name: { fr: 'Jeanne d’Arc', en: 'Joan of Arc' },
  faction: { code: 'AX', name: 'Axiom' },
  rarity: { reference: 'UNIQUE' },
  cardType: { reference: 'CHARACTER', name: { fr: 'Personnage', en: 'Character' } },
  cardSubTypes: [{ reference: 'SOLDIER', name: { fr: 'Soldat' } }],
  mainCost: 4,
  recallCost: 3,
  forestPower: 3,
  mountainPower: 2,
  oceanPower: 0,
  mainEffect: { fr: '{H} [Sabotez].  {J} Piochez une carte.' },
  echoEffect: [],
};

describe('AcUniqueCard', () => {
  function render(card: Card): HTMLElement {
    const fixture = TestBed.createComponent(AcUniqueCard);
    fixture.componentRef.setInput('card', card);
    fixture.componentRef.setInput('eager', true);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('prints the unique’s own stats, text and collector number', () => {
    const el = render(unique);
    expect(el.querySelector('.ac-card-title')?.textContent).toBe('Jeanne d’Arc');
    expect(el.querySelector('.ac-card-type')?.textContent).toBe('Personnage - Soldat');
    expect(el.querySelector('.ac-card-cost--main')?.textContent?.trim()).toBe('4');
    expect(el.querySelector('.ac-card-cost--recall')?.textContent?.trim()).toBe('3');
    expect([...el.querySelectorAll('.ac-card-biomes [role="listitem"]')].map((li) => li.getAttribute('aria-label'))).toEqual(['Forêt 3', 'Montagne 2', 'Océan 0']);
    const lines = [...el.querySelectorAll('.ac-card-effects .ac-card-line')].map((p) => p.textContent);
    expect(lines[0]).toMatch(/Sabotez\.$/);
    expect(lines[1]).toMatch(/Piochez une carte\.$/);
    expect(el.querySelector('.ac-card-effects .b')?.textContent).toBe('Sabotez');
    expect(el.querySelector('.ac-card-foot')?.textContent).toContain('BTG-137-U-4785');
    expect(el.querySelector('.ac-card-frame-img')?.getAttribute('src')).toContain('ALT_AX_U_FRAME_CHARACTER_T3.png');
  });

  it('draws on the unique illustration, not the common print', () => {
    const img = render(unique).querySelector('.ac-card-art-img');
    expect(img?.getAttribute('src')).toBe('https://cdn.alteredcore.org/illustrations/CORE/ALT_CORE_B_OR_17_U_FRAMELESS_T3.webp');
  });

  it('uses the FUGUE set logo SVG for FUGUE uniques', () => {
    const el = render({ ...unique, reference: 'ALT_FUGUE_B_AX_01_U_1' });
    expect(el.querySelector('.ac-card-set-logo')?.getAttribute('src')).toContain('FUGUE.svg');
  });

  it('promotes short 4-line uniques to tall frames (T2/T4) and scales main font down', () => {
    const fourLines =
      "Si j'ai au moins 1 boost : Je suis [Éternel].  À la tombée de la Nuit — Je perds 1 boost.  {J} Je gagne 1 boost.  {R} [Ravitaillez].";
    const elNoEcho = render({ ...unique, mainEffect: { fr: fourLines }, echoEffect: [] });
    expect(elNoEcho.querySelector('.ac-card-frame-img')?.getAttribute('src')).toContain('ALT_AX_U_FRAME_CHARACTER_T4.png');
    expect(elNoEcho.querySelectorAll('.ac-card-effects .ac-card-line').length).toBe(4);
    expect((elNoEcho.querySelector('.ac-card-effects') as HTMLElement).style.fontSize).toBe('4.167cqw'); // 31px on 744px

    const elEcho = render({ ...unique, mainEffect: { fr: fourLines }, echoEffect: [{ fr: '{D} : [Ravitaillez].' }] });
    expect(elEcho.querySelector('.ac-card-frame-img')?.getAttribute('src')).toContain('ALT_AX_U_FRAME_CHARACTER_T2.png');
    expect((elEcho.querySelector('.ac-card-effects') as HTMLElement).classList.contains('is-flex')).toBe(true);
  });

  it('keeps the illustration alone when a deck line has no stats', () => {
    const el = render({ reference: 'ALT_CORE_B_OR_17_U_4785', name: 'Jeanne d’Arc' });
    expect(el.querySelector('.ac-card-cost')).toBeNull();
    expect(el.querySelector('.ac-card-biomes')).toBeNull();
    expect(el.querySelector('.ac-card-effects')).toBeNull();
    expect(el.querySelector('.ac-card-title')?.textContent).toBe('Jeanne d’Arc');
  });

  it('acquires and releases snapshot keys across card changes and destroy', async () => {
    const acquired: string[] = [];
    const released: string[] = [];
    const stub = {
      acquire: (key: string) => acquired.push(key),
      release: (key: string) => released.push(key),
      snapshot: async (key: string) => `blob:${key.slice(0, 8)}`,
    };
    TestBed.configureTestingModule({ providers: [{ provide: AcCardSnapshot, useValue: stub }] });
    const fixture = TestBed.createComponent(AcUniqueCard);
    fixture.componentRef.setInput('card', unique);
    fixture.componentRef.setInput('eager', true);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    try {
      fixture.detectChanges();
      const markArtLoaded = () => {
        const img = (fixture.nativeElement as HTMLElement).querySelector<HTMLImageElement>('.ac-card-art-img')!;
        Object.defineProperty(img, 'complete', { value: true, configurable: true });
        Object.defineProperty(img, 'naturalWidth', { value: 100, configurable: true });
      };
      markArtLoaded();
      (fixture.nativeElement as HTMLElement).dispatchEvent(new Event('pointerdown'));
      await new Promise((r) => setTimeout(r, 25));
      fixture.detectChanges();
      expect(acquired.length).toBe(1);
      expect(released.length).toBe(0);

      fixture.componentRef.setInput('card', { ...unique, mainCost: 5 });
      fixture.detectChanges();
      markArtLoaded();
      expect(released).toEqual([acquired[0]]);

      (fixture.nativeElement as HTMLElement).dispatchEvent(new Event('pointerdown'));
      await new Promise((r) => setTimeout(r, 25));
      fixture.detectChanges();
      expect(acquired.length).toBe(2);

      // Hydrating faction or foot (collector number / artist) invalidates the snapshot key (NUM-004)
      fixture.componentRef.setInput('card', { ...unique, mainCost: 5, faction: { code: 'BR', name: 'Bravos' } });
      fixture.detectChanges();
      markArtLoaded();
      expect(released).toEqual([acquired[0], acquired[1]]);

      (fixture.nativeElement as HTMLElement).dispatchEvent(new Event('pointerdown'));
      await new Promise((r) => setTimeout(r, 25));
      fixture.detectChanges();
      expect(acquired.length).toBe(3);

      fixture.componentRef.setInput('card', {
        ...unique,
        mainCost: 5,
        faction: { code: 'BR', name: 'Bravos' },
        artists: [{ name: 'Jane Doe' }],
      });
      fixture.detectChanges();
      expect(released).toEqual([acquired[0], acquired[1], acquired[2]]);

      fixture.destroy();
      expect(released).toEqual([acquired[0], acquired[1], acquired[2]]);
    } finally {
      (fixture.nativeElement as HTMLElement).remove();
    }
  });
});

describe('AcCardTile with a unique', () => {
  it('renders the unique face and keeps the add button', () => {
    const fixture = TestBed.createComponent(AcCardTile);
    fixture.componentRef.setInput('card', unique);
    fixture.componentRef.setInput('max', 1);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ac-unique-card')).not.toBeNull();
    expect(el.querySelector('button[aria-label="Ajouter Jeanne d’Arc au deck"]')).not.toBeNull();
  });

  it('uses phrasing-only elements inside a zoomable card tile button (no nested flow or button elements)', () => {
    const fixture = TestBed.createComponent(AcCardTile);
    fixture.componentRef.setInput('card', unique);
    fixture.componentRef.setInput('zoomable', true);
    fixture.componentRef.setInput('quantity', 1);
    fixture.componentRef.setInput('max', 1);
    fixture.detectChanges();
    const zoomBtn = (fixture.nativeElement as HTMLElement).querySelector('button.visual.zoom');
    expect(zoomBtn).not.toBeNull();
    expect(zoomBtn!.querySelector('ul, li, div, p, button')).toBeNull();
  });

  it('sets aria-hidden on decorative AcUniqueCard and warms snapshot immediately on contextmenu/focusin/pointerenter (V-M19)', async () => {
    const preloads: number[] = [];
    const acquired: string[] = [];
    const stub = {
      preload: () => preloads.push(1),
      acquire: (key: string) => acquired.push(key),
      release: () => undefined,
      snapshot: async (key: string) => `blob:${key.slice(0, 8)}`,
      snapshotBlob: async () => new Blob(['png'], { type: 'image/png' }),
    };
    TestBed.configureTestingModule({ providers: [{ provide: AcCardSnapshot, useValue: stub }] });
    const fixture = TestBed.createComponent(AcUniqueCard);
    fixture.componentRef.setInput('card', unique);
    fixture.componentRef.setInput('decorative', true);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    try {
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;
      expect(host.getAttribute('aria-hidden')).toBe('true');

      const img = host.querySelector<HTMLImageElement>('.ac-card-art-img')!;
      Object.defineProperty(img, 'complete', { value: true, configurable: true });
      Object.defineProperty(img, 'naturalWidth', { value: 100, configurable: true });
      for (const el of host.querySelectorAll('img')) {
        el.dispatchEvent(new Event('load'));
      }

      // Concurrent immediate events must warm once without a 150ms stall or double-acquire.
      host.dispatchEvent(new Event('pointerenter'));
      host.dispatchEvent(new Event('contextmenu'));
      host.dispatchEvent(new Event('focusin'));
      await new Promise((r) => setTimeout(r, 15));
      fixture.detectChanges();
      expect(preloads.length).toBeGreaterThanOrEqual(1);
      expect(acquired.length).toBe(1);

      const blob = await fixture.componentInstance.captureBlob();
      expect(blob).toBeInstanceOf(Blob);
    } finally {
      (fixture.nativeElement as HTMLElement).remove();
    }
  });

  it('suppresses snapshotting when snapshotEnabled is false', async () => {
    const acquired: string[] = [];
    const stub = {
      preload: () => undefined,
      acquire: (key: string) => acquired.push(key),
      release: () => undefined,
      snapshot: async (key: string) => `blob:${key.slice(0, 8)}`,
      snapshotBlob: async () => null,
    };
    TestBed.configureTestingModule({ providers: [{ provide: AcCardSnapshot, useValue: stub }] });
    const fixture = TestBed.createComponent(AcUniqueCard);
    fixture.componentRef.setInput('card', unique);
    fixture.componentRef.setInput('eager', true);
    fixture.componentRef.setInput('snapshotEnabled', false);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    try {
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;
      const img = host.querySelector<HTMLImageElement>('.ac-card-art-img')!;
      Object.defineProperty(img, 'complete', { value: true, configurable: true });
      Object.defineProperty(img, 'naturalWidth', { value: 100, configurable: true });
      img.dispatchEvent(new Event('load'));
      host.dispatchEvent(new Event('pointerenter'));
      host.dispatchEvent(new Event('pointerdown'));
      await new Promise((r) => setTimeout(r, 20));
      expect(acquired).toEqual([]);
    } finally {
      (fixture.nativeElement as HTMLElement).remove();
    }
  });

  it('refuses to snapshot when art fell back to the placeholder logo', async () => {
    const acquired: string[] = [];
    const stub = {
      preload: () => undefined,
      acquire: (key: string) => acquired.push(key),
      release: () => undefined,
      snapshot: async (key: string) => `blob:${key.slice(0, 8)}`,
      snapshotBlob: async () => null,
    };
    TestBed.configureTestingModule({ providers: [{ provide: AcCardSnapshot, useValue: stub }] });
    const fixture = TestBed.createComponent(AcUniqueCard);
    fixture.componentRef.setInput('card', unique);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    try {
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;
      const img = host.querySelector<HTMLImageElement>('.ac-card-art-img')!;
      // Exhaust all fallback URLs so onArtStatus('fallback') fires.
      for (let i = 0; i < 10; i++) {
        img.dispatchEvent(new Event('error'));
      }
      Object.defineProperty(img, 'complete', { value: true, configurable: true });
      Object.defineProperty(img, 'naturalWidth', { value: 100, configurable: true });
      host.dispatchEvent(new Event('pointerdown'));
      await new Promise((r) => setTimeout(r, 20));
      expect(acquired).toEqual([]);
    } finally {
      (fixture.nativeElement as HTMLElement).remove();
    }
  });
});
