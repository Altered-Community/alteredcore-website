import {
  CARD_LOCALES,
  type FragmentReminderEntry,
  type KeywordEntry,
  type ReminderEntry,
  type ReminderMode,
} from './models';

export interface ComposableEffectLine {
  slot: 'MAIN_EFFECT' | 'ECHO_EFFECT' | null;
  trigger: { id?: number; text: Record<string, string>; type?: 'Trigger' | 'Condition' | 'Output' } | null;
  condition: { id?: number; text: Record<string, string>; type?: 'Trigger' | 'Condition' | 'Output' } | null;
  output: { id?: number; text: Record<string, string>; type?: 'Trigger' | 'Condition' | 'Output' } | null;
  reminders?: readonly string[] | null;
}

const KEYWORD_TOKEN_RE_SRC = '(\\$?)\\[([A-Z0-9_]+)\\]';
const TOUGH_KEYWORD_VALUE_RE = /\[TOUGH(?:_[A-Z]+)*_(\d+)\]/;
const BRACE_NUMBER_RE = /\{(\d+)\}/;

function isEmptySentinel(text: string | undefined): boolean {
  return text !== undefined && text.trim() === '[]';
}

/**
 * Exact-locale lookup for CardApi effect text composition: falls back only to `en_US`,
 * never to an unrelated locale (unlike UI display helper `localizedValue`).
 */
export function localizedDictValue(dict: Record<string, string> | undefined | null, locale: string): string {
  if (!dict) return '';
  const primary = dict[locale];
  if (primary) return primary;
  return dict['en_US'] || '';
}

function conceptMatchesKeyword(concept: string, keywordRef: string): boolean {
  if (keywordRef === concept) return true;
  if (keywordRef.startsWith(`${concept}_`)) return true;
  if (concept === 'ASCEND' && keywordRef.includes('ASCEN')) return true;
  return false;
}

function extractPlaceholderNumber(rawTexts: readonly string[]): string | null {
  for (const raw of rawTexts) {
    const m = TOUGH_KEYWORD_VALUE_RE.exec(raw);
    if (m) return m[1];
  }
  for (const raw of rawTexts) {
    const m = BRACE_NUMBER_RE.exec(raw);
    if (m) return m[1];
  }
  return null;
}

function substitutePlaceholder(text: string, value: string | null): string {
  return value !== null && text.includes('{X}') ? text.replaceAll('{X}', `{${value}}`) : text;
}

/**
 * Resolve `[KEYWORD]` / `$[KEYWORD]` placeholders in one fragment for a locale,
 * mirroring `CardApi/Cards/EffectText.cs`.
 */
export function resolveEffectText(
  text: string | undefined,
  locale: string,
  keywordsByRef: ReadonlyMap<string, KeywordEntry>,
  includeLegacyDollarReminders = true,
): string {
  if (!text || !text.includes('[')) return text ?? '';
  const reminders: string[] = [];
  const tokenRe = new RegExp(KEYWORD_TOKEN_RE_SRC, 'g');
  const rendered = text.replace(tokenRe, (match, dollar: string, code: string) => {
    const keyword = keywordsByRef.get(code);
    if (!keyword) return match;
    if (includeLegacyDollarReminders && dollar) {
      const reminder = localizedDictValue(keyword.description, locale);
      if (reminder) reminders.push(reminder);
    }
    const label = localizedDictValue(keyword.displayWeb ?? keyword.name, locale);
    return label ? `[${label}]` : '';
  });
  if (reminders.length === 0) return rendered;
  return `${rendered.trimEnd()}${reminders.map((r) => ` (${r})`).join('')}`;
}

interface RenderedPart {
  isTrigger: boolean;
  raw: string;
  rendered: string;
}

function tryInsertInline(
  parts: readonly RenderedPart[],
  mutableRendered: string[],
  reminder: ReminderEntry,
  resolvedText: string,
  locale: string,
  kwMap: ReadonlyMap<string, KeywordEntry>,
): boolean {
  const insertion = ` (${resolvedText.trim()})`;
  if (reminder.concept) {
    for (let i = 0; i < parts.length; i++) {
      const raw = parts[i].raw;
      const tokenRe = new RegExp(KEYWORD_TOKEN_RE_SRC, 'g');
      let searchFrom = 0;
      let match: RegExpExecArray | null;
      while ((match = tokenRe.exec(raw)) !== null) {
        const tokenRef = match[2];
        const kw = kwMap.get(tokenRef);
        if (!kw) continue;
        const display = localizedDictValue(kw.displayWeb ?? kw.name, locale);
        if (!display) continue;
        const renderedToken = `[${display}]`;
        const idx = mutableRendered[i].indexOf(renderedToken, searchFrom);
        if (idx < 0) continue;
        const afterToken = idx + renderedToken.length;
        searchFrom = afterToken;
        if (!conceptMatchesKeyword(reminder.concept, tokenRef)) continue;
        const remainder = mutableRendered[i].slice(afterToken).replace(/^[.,:;\s\u00a0]+/, '');
        const hasMoreParts = i < parts.length - 1;
        if (!parts[i].isTrigger && remainder.length === 0 && !hasMoreParts) continue;
        mutableRendered[i] = `${mutableRendered[i].slice(0, afterToken)}${insertion}${mutableRendered[i].slice(afterToken)}`;
        return true;
      }
    }
  }
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i].isTrigger) continue;
    const dashIdx = mutableRendered[i].lastIndexOf('—');
    if (dashIdx <= 0) continue;
    let insertAt = dashIdx;
    while (insertAt > 0 && /\s/.test(mutableRendered[i][insertAt - 1])) insertAt--;
    mutableRendered[i] = `${mutableRendered[i].slice(0, insertAt)}${insertion}${mutableRendered[i].slice(insertAt)}`;
    return true;
  }
  return false;
}

/**
 * Compose localized `mainEffect` and `echoEffect` maps from ability lines, mirroring
 * `CardApi/Cards/EffectText.cs` across `printed`, `beginner`, and `expert` reminder modes.
 */
export function composeEffectTexts(
  lines: readonly ComposableEffectLine[],
  keywords: readonly KeywordEntry[] = [],
  remindersCatalog: readonly ReminderEntry[] = [],
  mode: ReminderMode = 'printed',
  fragmentReminders: readonly FragmentReminderEntry[] = [],
): { mainEffect: Record<string, string>; echoEffect: Record<string, string> } {
  const kwMap = new Map(keywords.map((k) => [k.reference, k]));
  const remMap = new Map(remindersCatalog.map((r) => [r.id, r]));
  const fragRemMap = new Map<number, FragmentReminderEntry[]>();
  if (mode === 'beginner' && fragmentReminders.length > 0) {
    for (const link of fragmentReminders) {
      const list = fragRemMap.get(link.fragmentId);
      if (list) list.push(link);
      else fragRemMap.set(link.fragmentId, [link]);
    }
    for (const list of fragRemMap.values()) {
      list.sort((a, b) => a.order - b.order || a.reminderId.localeCompare(b.reminderId));
    }
  }

  const seenCardReminderIds = new Set<string>();
  const seenCardConcepts = new Set<string>();
  const selectLineReminders = (line: ComposableEffectLine): ReminderEntry[] => {
    if (mode === 'expert' || remMap.size === 0) return [];
    if (mode === 'printed') {
      return (line.reminders ?? [])
        .map((id) => remMap.get(id))
        .filter((r): r is ReminderEntry => !!r);
    }
    const partIds = [line.trigger?.id, line.condition?.id, line.output?.id].filter(
      (id): id is number => typeof id === 'number',
    );
    const out: ReminderEntry[] = [];
    for (const fid of partIds) {
      for (const link of fragRemMap.get(fid) ?? []) {
        const rem = remMap.get(link.reminderId);
        if (!rem || seenCardReminderIds.has(rem.id)) continue;
        seenCardReminderIds.add(rem.id);
        const concept = rem.concept ?? '';
        if (concept && concept !== 'TOUGH') {
          if (seenCardConcepts.has(concept)) continue;
          seenCardConcepts.add(concept);
        }
        out.push(rem);
      }
    }
    return out;
  };

  const includeLegacyDollar = mode === 'printed';
  const preparedLines = lines.map((line) => ({
    line,
    reminders: selectLineReminders(line),
  }));

  const joinLine = (line: ComposableEffectLine, lineReminders: readonly ReminderEntry[], loc: string): string => {
    const rawEntries: { isTrigger: boolean; raw: string }[] = [];
    const slots: { isTrigger: boolean; part: { text: Record<string, string> } | null }[] = [
      { isTrigger: true, part: line.trigger },
      { isTrigger: false, part: line.condition },
      { isTrigger: false, part: line.output },
    ];
    for (const s of slots) {
      if (!s.part) continue;
      const raw = localizedDictValue(s.part.text, loc);
      if (!isEmptySentinel(raw) && raw.trim().length > 0) {
        rawEntries.push({ isTrigger: s.isTrigger, raw });
      }
    }

    if (rawEntries.length === 0 && lineReminders.length === 0) return '';

    const renderedParts: RenderedPart[] = [];
    for (const entry of rawEntries) {
      const rendered = resolveEffectText(entry.raw, loc, kwMap, includeLegacyDollar);
      if (rendered.trim().length > 0) {
        renderedParts.push({ isTrigger: entry.isTrigger, raw: entry.raw, rendered });
      }
    }
    if (renderedParts.length === 0 && lineReminders.length === 0) return '';
    if (lineReminders.length === 0) {
      return renderedParts.map((p) => p.rendered).join(' ');
    }

    const placeholderVal = extractPlaceholderNumber(rawEntries.map((r) => r.raw));
    const mutableRendered = renderedParts.map((p) => p.rendered);
    const endTexts: string[] = [];

    for (const reminder of lineReminders) {
      const rawRem = localizedDictValue(reminder.text, loc);
      if (!rawRem.trim()) continue;
      const resolved = substitutePlaceholder(rawRem, placeholderVal);
      if (reminder.position === 'inline' && tryInsertInline(renderedParts, mutableRendered, reminder, resolved, loc, kwMap)) {
        continue;
      }
      endTexts.push(resolved.trim());
    }

    const lineText = mutableRendered.join(' ').trimEnd();
    if (endTexts.length === 0) return lineText;
    return lineText ? `${lineText} (${endTexts.join(' ')})` : `(${endTexts.join(' ')})`;
  };

  const mainEffect: Record<string, string> = {};
  const echoEffect: Record<string, string> = {};
  for (const loc of CARD_LOCALES) {
    const mainLines = preparedLines
      // CardApi has no slot for a line without a trigger: it is a main ability.
      .filter((p) => p.line.slot !== 'ECHO_EFFECT')
      .map((p) => joinLine(p.line, p.reminders, loc))
      .filter(Boolean);
    const echoLines = preparedLines
      .filter((p) => p.line.slot === 'ECHO_EFFECT')
      .map((p) => joinLine(p.line, p.reminders, loc))
      .filter(Boolean);
    if (mainLines.length > 0) mainEffect[loc] = mainLines.join('\n');
    if (echoLines.length > 0) echoEffect[loc] = echoLines.join('\n');
  }
  return { mainEffect, echoEffect };
}
