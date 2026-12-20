import { TestBed } from '@angular/core/testing';
import type { RarityCounts } from '../../chips';
import type { RarityLimit } from '../card-models';
import { AcRarityLimits, rarityBadgeItems } from './rarity-limits';

const COUNTS: RarityCounts = { C: 20, R: 12, E: 3, U: 4 };

describe('AcRarityLimits', () => {
  it('renders all 4 rarities in order for standard capped formats', () => {
    const limits: RarityLimit[] = [
      { key: 'R', count: 12, limit: 15 },
      { key: 'E', count: 3, limit: 3 },
      { key: 'U', count: 4, limit: 3 },
    ];
    expect(rarityBadgeItems(limits, COUNTS).map((e) => ({ key: e.key, text: e.text, tone: e.tone }))).toEqual([
      { key: 'C', text: '20', tone: 'neutral' },
      { key: 'R', text: '12/15', tone: 'neutral' },
      { key: 'E', text: '3/3', tone: 'green' },
      { key: 'U', text: '4/3', tone: 'red' },
    ]);

    const fixture = TestBed.createComponent(AcRarityLimits);
    fixture.componentRef.setInput('limits', limits);
    fixture.componentRef.setInput('counts', COUNTS);
    fixture.detectChanges();
    const badges = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('ac-badge'));
    expect(badges.map((b) => b.textContent?.trim())).toEqual(['20', '12/15', '3/3', '4/3']);
    expect(badges[0].getAttribute('aria-label')).toBe('Commune : 20');
    expect(badges[1].getAttribute('aria-label')).toBe('Rare : 12 sur 15 maximum');
    expect(badges[2].getAttribute('aria-label')).toBe('Exaltée : 3 sur 3 maximum');
    expect(badges[3].getAttribute('aria-label')).toBe('Unique : 4 sur 3 maximum');
  });

  it('renders C, uncapped R/E, and capped U for partial-cap formats like Singleton', () => {
    const limits: RarityLimit[] = [{ key: 'U', count: 4, limit: 5 }];
    const fixture = TestBed.createComponent(AcRarityLimits);
    fixture.componentRef.setInput('limits', limits);
    fixture.componentRef.setInput('counts', COUNTS);
    fixture.detectChanges();
    const badges = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('ac-badge'));
    expect(badges.map((b) => b.textContent?.trim())).toEqual(['20', '12', '3', '4/5']);
    expect(badges[1].getAttribute('aria-label')).toBe('Rare : 12');
    expect(badges[2].getAttribute('aria-label')).toBe('Exaltée : 3');
    expect(badges[3].getAttribute('aria-label')).toBe('Unique : 4 sur 5 maximum');
  });

  it('renders all 4 uncapped rarity badges without /limit for Sealed/Sandbox', () => {
    const fixture = TestBed.createComponent(AcRarityLimits);
    fixture.componentRef.setInput('limits', []);
    fixture.componentRef.setInput('counts', COUNTS);
    fixture.detectChanges();
    const badges = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('ac-badge'));
    expect(badges.map((b) => b.textContent?.trim())).toEqual(['20', '12', '3', '4']);
    expect(badges.every((b) => !b.textContent?.includes('/'))).toBe(true);
  });

  it('preserves legacy commons + limits behavior when counts is omitted', () => {
    const limits: RarityLimit[] = [{ key: 'R', count: 2, limit: 15 }];
    const fixture = TestBed.createComponent(AcRarityLimits);
    fixture.componentRef.setInput('limits', limits);
    fixture.componentRef.setInput('commons', 7);
    fixture.detectChanges();
    const badges = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('ac-badge'));
    expect(badges.map((b) => b.textContent?.trim())).toEqual(['7', '2/15']);
  });
});
