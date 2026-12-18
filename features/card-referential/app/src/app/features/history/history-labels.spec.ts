import { describe, expect, it } from 'vitest';
import type { AdminContext } from '../../core/models';
import { categoryLabel, domainLabel, domainSectionLabel, hasDomainEditPerm, levelLabel, operationLabel } from './history-labels';

describe('history-labels', () => {
  it('maps domains, levels, categories, and operations to non-empty labels', () => {
    expect(domainLabel('cards')).toBeTruthy();
    expect(domainLabel('effects')).toBeTruthy();
    expect(domainLabel('catalog')).toBeTruthy();
    expect(domainLabel('lore_rulings')).toBeTruthy();
    expect(domainLabel('formats_banlists')).toBeTruthy();
    expect(domainLabel('custom_domain')).toBe('custom_domain');

    expect(levelLabel(1)).toBeTruthy();
    expect(levelLabel(2)).toBeTruthy();
    expect(levelLabel(3)).toBeTruthy();
    expect(levelLabel(null)).toBe('');

    expect(categoryLabel('form')).toBeTruthy();
    expect(categoryLabel('rewording')).toBeTruthy();
    expect(categoryLabel('correction')).toBeTruthy();
    expect(categoryLabel('balancing')).toBeTruthy();
    expect(categoryLabel(null)).toBe('');

    expect(operationLabel('create')).toBeTruthy();
    expect(operationLabel('delete')).toBeTruthy();
    expect(operationLabel('update')).toBeTruthy();
  });

  it('evaluates domain edit permissions strictly', () => {
    const sections = {
      cards: { access: true, canEdit: true, canPublish: false },
      effects: { access: true, canEdit: false, canPublish: false },
      catalog: { access: false, canEdit: false, canPublish: false },
      lore: { access: true, canEdit: true },
      rulings: { access: false, canEdit: false },
      history: { access: true, canEdit: false },
      releases: { access: false, canEdit: false },
      index: { access: false, canEdit: false },
      formats: { access: false, canEdit: false },
      banlists: { access: true, canEdit: true },
    } as AdminContext['sections'];

    expect(hasDomainEditPerm(sections, 'cards')).toBe(true);
    expect(hasDomainEditPerm(sections, 'effects')).toBe(false);
    expect(hasDomainEditPerm(sections, 'lore')).toBe(true);
    expect(hasDomainEditPerm(sections, 'banlists')).toBe(true);
    expect(hasDomainEditPerm(sections, 'formats')).toBe(false);
    expect(hasDomainEditPerm(sections, 'unknown')).toBe(false);
    expect(hasDomainEditPerm(undefined, 'cards')).toBe(false);

    expect(domainSectionLabel('cards')).toBeTruthy();
    expect(domainSectionLabel('lore')).toBeTruthy();
    expect(domainSectionLabel('banlists')).toBeTruthy();
    expect(domainSectionLabel('custom')).toBe('custom');
  });
});
