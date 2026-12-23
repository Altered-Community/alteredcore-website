import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ART_CONFIG, type CardRenderInput } from '../../../core/card-renderer.service';
import { ALTERED_CORE, EMBED_MOUNT } from '../../../embed/host';
import { CardPreview } from './card-preview';

const SAMPLE_CARD: CardRenderInput = {
  reference: 'ALT_ALIZE_B_LY_39_E',
  cardTypeReference: 'SPELL',
  factionReference: 'LY',
  rarityReference: 'E',
  setReference: 'ALIZE',
  collectorNumberFormatted: 'TBF-039-E-FR',
  artistName: 'Test Artist',
  name: { en_US: 'Sleight of Hand', fr_FR: 'Tour de Passe-Passe' },
  mainEffect: { fr_FR: 'Piochez une carte.' },
  echoEffect: {},
  subTypes: [],
  mainCost: 2,
  recallCost: 2,
  forestPower: null,
  mountainPower: null,
  oceanPower: null,
  reserve: null,
  permanent: null,
  artConfig: { ...DEFAULT_ART_CONFIG },
  setLogoUrl: null,
};

describe('CardPreview', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CardPreview],
      providers: [
        {
          provide: ALTERED_CORE,
          useValue: {
            version: 1,
            baseUrl: '',
            siteName: 'AlteredCore',
            lang: 'fr',
            theme: 'dark',
            csrf: 'tok',
            services: {},
            page: {
              plugin: 'card-referential',
              slug: 'cardref-cards',
              basePath: '',
              subPath: '',
              assetsUrl: '',
              apiUrl: '/api/card-referential/',
              mount: 'shadow',
            },
            fetch: globalThis.fetch,
            setTitle: () => undefined,
            getMount: () => {
              throw new Error('unused');
            },
          },
        },
        {
          provide: EMBED_MOUNT,
          useValue: { root: document, host: document.body },
        },
      ],
    });
  });

  it('shows cardback placeholder and disables drag-crop when source artwork fails to load', () => {
    const fixture = TestBed.createComponent(CardPreview);
    fixture.componentRef.setInput('card', SAMPLE_CARD);
    fixture.componentRef.setInput('artUrl', '/papi/card-referential/source-art?reference=ALT_ALIZE_B_LY_39_E');
    fixture.componentRef.setInput('editableArt', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const artImg = el.querySelector('.ac-card-art-img') as HTMLImageElement;
    expect(artImg).not.toBeNull();

    // Simulate HTTP 404 on source-art proxy -> fallback to ALT_OFFICIAL_CARDBACK.png
    artImg.dispatchEvent(new Event('error'));
    expect(artImg.src).toContain('/assets/card-renderer/img/ALT_OFFICIAL_CARDBACK.png');
    artImg.dispatchEvent(new Event('load'));
    fixture.detectChanges();

    expect(el.querySelector('.cr-art-placeholder-badge')?.textContent).toContain('Aucune illustration');
    expect(el.querySelector('.cr-card-stage')?.classList.contains('cr-card-stage--editable')).toBe(false);
    expect(el.querySelector('.cr-preview-hint')?.textContent).toContain('Aucune illustration associée');
  });

  it('hides placeholder badge and enables drag-crop when real artwork loads', () => {
    const fixture = TestBed.createComponent(CardPreview);
    fixture.componentRef.setInput('card', SAMPLE_CARD);
    fixture.componentRef.setInput('artUrl', 'blob:http://localhost/custom-art');
    fixture.componentRef.setInput('editableArt', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const artImg = el.querySelector('.ac-card-art-img') as HTMLImageElement;
    artImg.dispatchEvent(new Event('load'));
    fixture.detectChanges();

    expect(el.querySelector('.cr-art-placeholder-badge')).toBeNull();
    expect(el.querySelector('.cr-card-stage')?.classList.contains('cr-card-stage--editable')).toBe(true);
    expect(el.querySelector('.cr-preview-hint')?.textContent).toContain('Glissez directement');
  });

  it('colors and uncolors Rare divergences live as stats and effects are edited against commonCard', () => {
    const commonCard = {
      reference: 'ALT_CORE_B_LY_20_C',
      name: { fr_FR: 'Asmodée' },
      cardType: { reference: 'CHARACTER', name: { fr_FR: 'Personnage' } },
      cardRarity: { reference: 'COMMON' },
      mainCost: 6,
      recallCost: 6,
      forestPower: 5,
      mountainPower: 5,
      oceanPower: 5,
      mainEffect: { fr_FR: '{H} Mettez une carte de votre main en Réserve.' },
      echoEffect: {},
    };

    const rareInput: CardRenderInput = {
      ...SAMPLE_CARD,
      reference: 'ALT_CORE_B_LY_20_R1',
      cardTypeReference: 'CHARACTER',
      rarityReference: 'R',
      mainCost: 5,
      recallCost: 6,
      forestPower: 4,
      mountainPower: 5,
      oceanPower: 5,
      mainEffect: { fr_FR: '{H} Vous pouvez mettre une carte de votre main en Réserve.' },
      echoEffect: {},
      commonCard,
    };

    const fixture = TestBed.createComponent(CardPreview);
    fixture.componentRef.setInput('card', rareInput);
    fixture.componentRef.setInput('activeLang', 'fr');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ac-card-cost--main')?.classList.contains('is-rare-diff')).toBe(true);
    expect(el.querySelector('.ac-card-cost--recall')?.classList.contains('is-rare-diff')).toBe(false);
    expect(el.querySelector('.ac-card-biome-row--f')?.classList.contains('is-rare-diff')).toBe(true);
    expect(el.querySelector('.ac-card-biome-row--m')?.classList.contains('is-rare-diff')).toBe(false);
    expect(el.querySelector('.ac-card-effects .gold')?.textContent).toBe('Vous pouvez mettre');

    // Edit stats and effect back to match Common -> gold highlights disappear live
    fixture.componentRef.setInput('card', {
      ...rareInput,
      mainCost: 6,
      forestPower: 5,
      mainEffect: { fr_FR: '{H} Mettez une carte de votre main en Réserve.' },
    });
    fixture.detectChanges();

    expect(el.querySelector('.ac-card-cost--main')?.classList.contains('is-rare-diff')).toBe(false);
    expect(el.querySelector('.ac-card-biome-row--f')?.classList.contains('is-rare-diff')).toBe(false);
    expect(el.querySelector('.ac-card-effects .gold')).toBeNull();
  });

  it('switches between printed, beginner, and expert reminder modes and respects printedDisabled', () => {
    const fixture = TestBed.createComponent(CardPreview);
    fixture.componentRef.setInput('card', SAMPLE_CARD);
    fixture.componentRef.setInput('reminderMode', 'expert');
    fixture.componentRef.setInput('printedDisabled', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.cr-preview-reminders .ac-segmented button'));
    expect(buttons).toHaveLength(3);
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(false);
    expect(buttons[2].disabled).toBe(false);
    expect(buttons[2].getAttribute('aria-pressed')).toBe('true');

    // Clicking disabled Printed button does not switch mode
    buttons[0].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.reminderMode()).toBe('expert');

    // Switching to Beginner works
    buttons[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.reminderMode()).toBe('beginner');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');

    // Enabling Printed allows switching back to Printed
    fixture.componentRef.setInput('printedDisabled', false);
    fixture.detectChanges();
    expect(buttons[0].disabled).toBe(false);
    buttons[0].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.reminderMode()).toBe('printed');
  });

  it('hides the Printed button when hidePrinted is true and restores it when false', () => {
    const fixture = TestBed.createComponent(CardPreview);
    fixture.componentRef.setInput('card', SAMPLE_CARD);
    fixture.componentRef.setInput('reminderMode', 'expert');
    fixture.componentRef.setInput('hidePrinted', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    let buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.cr-preview-reminders .ac-segmented button'));
    expect(buttons).toHaveLength(2);
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Débutant', 'Expert']);
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');

    fixture.componentRef.setInput('hidePrinted', false);
    fixture.detectChanges();
    buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.cr-preview-reminders .ac-segmented button'));
    expect(buttons).toHaveLength(3);
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Imprimé', 'Débutant', 'Expert']);
  });
});
