import { TestBed } from '@angular/core/testing';
import { effect, signal } from '@angular/core';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { Card } from '../card-models';
import { PrintedImageAvailability } from '../card-art/printed-image-availability';
import { RICH_CARD_LOADER } from '../../rich-content/rich-card-loader';
import { CommonCardBaselineService } from '../rendered-card/common-card-baseline.service';
import { AcCardFace } from './card-face';

const printedCard: Card = {
  reference: 'ALT_CORE_B_AX_01_C',
  name: { fr: 'Automate', en: 'Automaton' },
  faction: { code: 'AX', name: 'Axiom' },
  rarity: { reference: 'C' },
  cardType: { reference: 'CHARACTER', name: { fr: 'Personnage', en: 'Character' } },
  mainCost: 2,
  recallCost: 2,
  forestPower: 2,
  mountainPower: 1,
  oceanPower: 1,
  mainEffect: { fr: '{H} Piochez.' },
};

const uniqueCard: Card = {
  ...printedCard,
  reference: 'ALT_CORE_B_AX_01_U_42',
  rarity: { reference: 'UNIQUE' },
};

describe('AcCardFace', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({});
  });

  it('renders <ac-unique-card> for Unique references and passes snapshotEnabled', () => {
    const fixture = TestBed.createComponent(AcCardFace);
    fixture.componentRef.setInput('card', uniqueCard);
    fixture.componentRef.setInput('snapshotEnabled', false);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ac-unique-card')).not.toBeNull();
    expect(el.querySelector('ac-card-art')).toBeNull();
    expect(el.querySelector('ac-rendered-card')).toBeNull();
  });

  it('renders <ac-card-art> with explicit locale for printed cards', () => {
    const fixture = TestBed.createComponent(AcCardFace);
    fixture.componentRef.setInput('card', printedCard);
    fixture.componentRef.setInput('locale', 'en');
    fixture.componentRef.setInput('eager', true);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ac-card-art')).not.toBeNull();
    const img = el.querySelector('ac-card-art img');
    expect(img?.getAttribute('src')).toContain('/en/');
  });

  it('falls back to <ac-rendered-card> when a FAN card has hasCommunityImages === false', () => {
    const fanCard: Card = {
      ...printedCard,
      reference: 'FAN_SET_B_AX_01_C',
      hasCommunityImages: false,
    };
    const fixture = TestBed.createComponent(AcCardFace);
    fixture.componentRef.setInput('card', fanCard);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ac-rendered-card')).not.toBeNull();
    expect(el.querySelector('ac-card-art')).toBeNull();
  });

  it('switches to <ac-rendered-card> when <ac-card-art> reports imageMissing', () => {
    const fixture = TestBed.createComponent(AcCardFace);
    fixture.componentRef.setInput('card', printedCard);
    fixture.componentRef.setInput('eager', true);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ac-card-art')).not.toBeNull();
    const img = el.querySelector('ac-card-art img')!;
    for (let i = 0; i < 4; i++) {
      img.dispatchEvent(new Event('error'));
      fixture.detectChanges();
    }
    expect(el.querySelector('ac-rendered-card')).not.toBeNull();
  });

  it('delegates captureBlob() to the active face child', async () => {
    const fixture = TestBed.createComponent(AcCardFace);
    fixture.componentRef.setInput('card', printedCard);
    fixture.detectChanges();
    await expect(fixture.componentInstance.captureBlob()).resolves.toBeNull();
  });

  it('resolves and passes the Common baseline to <ac-rendered-card> for an unprinted Rare', async () => {
    const fanRare: Card = {
      ...printedCard,
      reference: 'FAN_SET_B_AX_01_R1',
      rarity: { reference: 'RARE' },
      mainCost: 3,
      hasCommunityImages: false,
    };
    const fanCommon: Card = {
      ...printedCard,
      reference: 'FAN_SET_B_AX_01_C',
      rarity: { reference: 'COMMON' },
      mainCost: 2,
    };
    const loader = vi.fn(() => of(fanCommon));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: RICH_CARD_LOADER, useValue: loader }],
    });
    TestBed.inject(CommonCardBaselineService).clear();

    const fixture = TestBed.createComponent(AcCardFace);
    fixture.componentRef.setInput('card', fanRare);
    fixture.componentRef.setInput('locale', 'fr');
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(loader).toHaveBeenCalledWith('FAN_SET_B_AX_01_C', 'fr');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ac-rendered-card .ac-card-cost--main.is-rare-diff')).not.toBeNull();
    expect(el.querySelector('ac-rendered-card .ac-card-cost--recall.is-rare-diff')).toBeNull();
    fixture.destroy();
  });
});

describe('PrintedImageAvailability', () => {
  it('re-notifies subscribers when an expired negative entry is marked missing again and clears signals', () => {
    vi.useFakeTimers();
    try {
      const svc = TestBed.inject(PrintedImageAvailability);
      svc.clear();
      const observed: string[] = [];
      TestBed.runInInjectionContext(() => {
        effect(() => {
          observed.push(svc.status('ALT_CORE_B_AX_01_C', 'fr'));
        });
      });
      TestBed.flushEffects();
      svc.markMissing('ALT_CORE_B_AX_01_C', 'fr');
      TestBed.flushEffects();
      expect(svc.status('ALT_CORE_B_AX_01_C', 'fr')).toBe('missing');

      // Expire the 60s negative TTL and re-mark missing.
      vi.advanceTimersByTime(60_000);
      expect(svc.status('ALT_CORE_B_AX_01_C', 'fr')).toBe('unknown');
      const trigger = signal(0);
      TestBed.runInInjectionContext(() => {
        effect(() => {
          trigger();
          observed.push(`re:${svc.status('ALT_CORE_B_AX_01_C', 'fr')}`);
        });
      });
      TestBed.flushEffects();
      svc.markMissing('ALT_CORE_B_AX_01_C', 'fr');
      TestBed.flushEffects();
      expect(observed).toContain('re:missing');

      svc.clear();
      TestBed.flushEffects();
      expect(svc.status('ALT_CORE_B_AX_01_C', 'fr')).toBe('unknown');
      expect(observed.at(-1)).toBe('re:unknown');
    } finally {
      vi.useRealTimers();
    }
  });
});
