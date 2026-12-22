import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import type { CardRenderData } from '@ac/card-renderer';
import { initRuntimeBootstrap, resetRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { canLiveRenderCard } from './card-render-data';
import { AcRenderedCard } from './rendered-card';

describe('AcRenderedCard', () => {
  beforeEach(() => {
    const script = document.createElement('script');
    script.id = 'ac-bootstrap';
    script.type = 'application/json';
    script.textContent = JSON.stringify({
      baseUrl: '',
      services: { cdn: 'https://cdn.alteredcore.org', communityCdn: 'http://localhost:8008/storage/cdn' },
    });
    document.body.appendChild(script);
    initRuntimeBootstrap(document);
  });

  afterEach(() => {
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();
  });

  it('mounts a live card face and updates text when card inputs change', () => {
    TestBed.configureTestingModule({
      imports: [AcRenderedCard],
      providers: [{ provide: DOCUMENT, useValue: document }],
    });

    const fixture = TestBed.createComponent(AcRenderedCard);
    const card: CardRenderData = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: 'Élémentaire de Kélon',
      faction: { code: 'AX', name: 'Axiom' },
      cardType: { reference: 'CHARACTER', name: 'Personnage' },
      cardSubTypes: [{ reference: 'ELEMENTAL', name: 'Élémentaire' }],
      rarity: { reference: 'COMMON' },
      mainCost: 2,
      recallCost: 2,
      forestPower: 1,
      mountainPower: 3,
      oceanPower: 3,
      mainEffect: '{H} Mettez une carte de votre main en Réserve.',
    };

    fixture.componentRef.setInput('card', card);
    fixture.componentRef.setInput('locale', 'fr');
    fixture.componentRef.setInput('decorative', true);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelector('.ac-card-title')?.textContent).toBe('Élémentaire de Kélon');
    expect(host.querySelector('.ac-card-effects')?.textContent).toContain('Mettez une carte de votre main en Réserve.');

    fixture.componentRef.setInput('card', {
      ...card,
      mainEffect: '{H} Effet débutant (Avec rappel de règle).',
    });
    fixture.detectChanges();

    const faces = host.querySelectorAll('.ac-card-face');
    const latestFace = faces[faces.length - 1];
    expect(latestFace.querySelector('.ac-card-effects')?.textContent).toContain('Avec rappel de règle');

    fixture.destroy();
  });

  it('highlights Rare-vs-Common stat and effect divergences in gold when commonCard is provided', () => {
    TestBed.configureTestingModule({
      imports: [AcRenderedCard],
      providers: [{ provide: DOCUMENT, useValue: document }],
    });

    const fixture = TestBed.createComponent(AcRenderedCard);
    const commonCard: CardRenderData = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: 'Élémentaire de Kélon',
      faction: { code: 'AX', name: 'Axiom' },
      cardType: { reference: 'CHARACTER', name: 'Personnage' },
      rarity: { reference: 'COMMON' },
      mainCost: 2,
      recallCost: 2,
      forestPower: 1,
      mountainPower: 3,
      oceanPower: 3,
      mainEffect: '{H} Mettez une carte de votre main en Réserve.',
    };
    const rareCard: CardRenderData = {
      ...commonCard,
      reference: 'ALT_CORE_B_AX_04_R1',
      rarity: { reference: 'RARE' },
      mainCost: 3,
      forestPower: 2,
      mainEffect: '{H} Vous pouvez mettre une carte de votre main en Réserve.',
    };

    fixture.componentRef.setInput('card', rareCard);
    fixture.componentRef.setInput('locale', 'fr');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.is-rare-diff')).toBeNull();
    expect(host.querySelector('.ac-card-effects .gold')).toBeNull();

    fixture.componentRef.setInput('commonCard', commonCard);
    fixture.detectChanges();

    expect(host.querySelector('.ac-card-cost--main')?.classList.contains('is-rare-diff')).toBe(true);
    expect(host.querySelector('.ac-card-cost--recall')?.classList.contains('is-rare-diff')).toBe(false);
    expect(host.querySelector('.ac-card-biome-row--f')?.classList.contains('is-rare-diff')).toBe(true);
    expect(host.querySelector('.ac-card-biome-row--m')?.classList.contains('is-rare-diff')).toBe(false);
    expect(host.querySelector('.ac-card-effects .gold')?.textContent).toContain('Vous pouvez mettre');

    fixture.destroy();
  });

  it('rejects reference-only placeholders in canLiveRenderCard', () => {
    expect(canLiveRenderCard({ reference: 'ALT_ALIZE_B_LY_39_E', name: 'ALT_ALIZE_B_LY_39_E' })).toBe(false);
    expect(
      canLiveRenderCard({
        reference: 'ALT_ALIZE_B_LY_39_E',
        name: 'Tour de Passe-Passe',
        cardType: { reference: 'CHARACTER' },
      }),
    ).toBe(true);
  });
});
