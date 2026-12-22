import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { AuthSession } from '../../../core/auth/auth.service';
import { DecksApiService } from '../../shared/domain/decks-api.service';
import { crc32 } from '../../../core/zip';
import type { Deck, DeckWrite } from '../../shared/domain/models';
import { EquinoxImport } from './equinox-import';

/** A ZIP with one stored entry. */
function zipFile(name: string, text: string): File {
  const enc = new TextEncoder();
  const path = enc.encode(name);
  const data = enc.encode(text);
  const crc = crc32(data);
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true);
  local.setUint32(14, crc, true);
  local.setUint32(18, data.length, true);
  local.setUint32(22, data.length, true);
  local.setUint16(26, path.length, true);
  const cd = new DataView(new ArrayBuffer(46));
  cd.setUint32(0, 0x02014b50, true);
  cd.setUint32(16, crc, true);
  cd.setUint32(20, data.length, true);
  cd.setUint32(24, data.length, true);
  cd.setUint16(28, path.length, true);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, 1, true);
  eocd.setUint16(10, 1, true);
  eocd.setUint32(12, 46 + path.length, true);
  eocd.setUint32(16, 30 + path.length + data.length, true);
  return new File([local.buffer, path, data, cd.buffer, path, eocd.buffer] as BlobPart[], 'export.zip');
}

const CSV = ['id;name;format;hero;x;ref;x;qty', 'd1;Alpha;standard;ALT_HERO;x;ALT_A;x;3', 'd2;Beta;nuc;ALT_HERO;x;ALT_B;x;2', 'd3;;standard;ALT_HERO;x;ALT_C;x;1'].join('\n');

class SignedIn extends AuthSession {
  readonly isLoggedIn = signal(true).asReadonly();
  readonly username = signal<string | null>('alice').asReadonly();
  login(): void {
    void 0;
  }
}

interface Harness {
  pickFile(file: File | null): void;
  start(): Promise<void>;
  retry(index: number): void;
  togglePause(): void;
  cancel(): void;
  phase(): string;
  progress(): number;
  rows(): { deck: { name: string }; status: string; attempts: number }[];
}

describe('EquinoxImport', () => {
  let created: DeckWrite[];
  let failNext: number;
  let mine: Deck[];
  let mineError: number;
  let listAllMineSpy: ReturnType<typeof vi.fn>;
  let listMineSpy: ReturnType<typeof vi.fn>;

  function setup(): { cmp: Harness; el: HTMLElement; detect: () => void } {
    created = [];
    listAllMineSpy = vi.fn(() => (mineError ? throwError(() => new HttpErrorResponse({ status: mineError })) : of(mine)));
    listMineSpy = vi.fn(() => of({ member: mine }));
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthSession, useValue: new SignedIn() },
        {
          provide: DecksApiService,
          useValue: {
            listAllMine: listAllMineSpy,
            listMine: listMineSpy,
            get: (id: string) => of(mine.find((d) => d.id === id)),
            create: (body: DeckWrite) => {
              if (failNext > 0) {
                failNext--;
                return throwError(() => new HttpErrorResponse({ status: 503 }));
              }
              created.push(body);
              return of({ id: `new-${created.length}`, name: body.name } as Deck);
            },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(EquinoxImport);
    fixture.detectChanges();
    return {
      cmp: fixture.componentInstance as unknown as Harness,
      el: fixture.nativeElement as HTMLElement,
      detect: () => fixture.detectChanges(),
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    failNext = 0;
    mine = [];
    mineError = 0;
  });
  afterEach(() => vi.useRealTimers());

  async function run(cmp: Harness): Promise<void> {
    cmp.pickFile(zipFile('export/decks.csv', CSV));
    const started = cmp.start();
    await vi.advanceTimersByTimeAsync(5000);
    await started;
  }

  it('creates each valid deck private, hero first, one per second; a deck without name fails at once', async () => {
    const { cmp } = setup();
    await run(cmp);
    expect(created).toEqual([
      { name: 'Alpha', format: 'standard', isPublic: false, isDraft: false, deckCards: [{ cardReference: 'ALT_HERO', quantity: 1 }, { cardReference: 'ALT_A', quantity: 3 }] },
      { name: 'Beta', format: 'nuc', isPublic: false, isDraft: false, deckCards: [{ cardReference: 'ALT_HERO', quantity: 1 }, { cardReference: 'ALT_B', quantity: 2 }] },
    ]);
    expect(cmp.rows().map((r) => r.status)).toEqual(['imported', 'imported', 'failedFinal']);
    expect(cmp.phase()).toBe('done');
  });

  it('delegates existing-deck lookup to DecksApiService.listAllMine() so accounts with >= 100 decks do not duplicate or loop listMine', async () => {
    mine = [
      ...Array.from({ length: 105 }, (_, i) => ({ id: `d-${i}`, name: `Existing ${i}` })),
      { id: 'old-alpha', name: 'Alpha', deckCards: [{ cardReference: 'ALT_A', quantity: 3 }, { cardReference: 'ALT_HERO', quantity: 1 }] },
    ];
    const { cmp } = setup();
    await run(cmp);
    expect(listAllMineSpy).toHaveBeenCalledTimes(1);
    expect(listMineSpy).not.toHaveBeenCalled();
    expect(cmp.rows().map((r) => r.status)).toEqual(['skipped', 'imported', 'failedFinal']);
  });

  it('stops before importing when the session has no token', async () => {
    mineError = 401;
    const { cmp } = setup();
    await run(cmp);
    expect(cmp.phase()).toBe('pick');
    expect(created).toEqual([]);
  });

  it('imports everything, with a design-system warning notice, when the account decks cannot be listed', async () => {
    mineError = 502;
    mine = [{ id: 'old', name: 'Alpha', deckCards: [{ cardReference: 'ALT_A', quantity: 3 }, { cardReference: 'ALT_HERO', quantity: 1 }] }];
    const { cmp, el, detect } = setup();
    await run(cmp);
    detect();
    expect(created.map((d) => d.name)).toEqual(['Alpha', 'Beta']);
    expect(el.querySelector('.ac-notice.ac-notice--warning')).not.toBeNull();
    expect(el.querySelector('p.notice')).toBeNull();
  });

  it('creates two identical decks of one export, as the site does (only account decks are duplicates)', async () => {
    const { cmp } = setup();
    cmp.pickFile(zipFile('decks.csv', ['id;name;format;hero;x;ref;x;qty', 'd1;Same;standard;ALT_HERO;x;ALT_A;x;1', 'd2;Same;standard;ALT_HERO;x;ALT_A;x;1'].join('\n')));
    const started = cmp.start();
    await vi.advanceTimersByTimeAsync(5000);
    await started;
    expect(created.map((d) => d.name)).toEqual(['Same', 'Same']);
  });

  it('skips a deck already in the account with the same name and cards', async () => {
    mine = [{ id: 'old', name: 'alpha ', deckCards: [{ cardReference: 'ALT_A', quantity: 3 }, { cardReference: 'ALT_HERO', quantity: 1 }] }];
    const { cmp } = setup();
    await run(cmp);
    expect(cmp.rows().map((r) => r.status)).toEqual(['skipped', 'imported', 'failedFinal']);
    expect(created.map((d) => d.name)).toEqual(['Beta']);
  });

  it('stops on a failed deck until « Réessayer »', async () => {
    failNext = 1;
    const { cmp } = setup();
    await run(cmp);
    expect(cmp.rows().map((r) => r.status)).toEqual(['failed', 'pending', 'failedFinal']);
    expect(cmp.phase()).toBe('importing');
    cmp.retry(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(cmp.rows().map((r) => r.status)).toEqual(['imported', 'imported', 'failedFinal']);
  });

  it('gives a deck up after 3 failed attempts and goes on', async () => {
    failNext = 3;
    const { cmp: again } = setup();
    await run(again);
    again.retry(0);
    await vi.advanceTimersByTimeAsync(2000);
    again.retry(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(again.rows()[0]).toMatchObject({ status: 'failedFinal', attempts: 3 });
    expect(again.rows()[1].status).toBe('imported');
  });

  it('pauses after the current deck, resumes, and cancels what is left', async () => {
    const { cmp } = setup();
    cmp.pickFile(zipFile('decks.csv', CSV));
    const started = cmp.start();
    await vi.advanceTimersByTimeAsync(0);
    await started;
    cmp.togglePause();
    await vi.advanceTimersByTimeAsync(5000);
    expect(cmp.phase()).toBe('paused');
    const importedWhilePaused = created.length;
    expect(importedWhilePaused).toBeLessThanOrEqual(1);
    cmp.cancel();
    expect(cmp.phase()).toBe('done');
    expect(cmp.rows().filter((r) => r.status === 'cancelled').length).toBe(2 - importedWhilePaused);
  });

  it('skips POST /api/decks when cancelled mid-dedup, normalizes unknown format to standard, and reaches 100% progress on cancel after failure (WND-021)', async () => {
    // Unknown format normalized to 'standard'
    const { cmp } = setup();
    cmp.pickFile(zipFile('clear/decks.csv', ['id;name;format;hero;x;ref;x;qty', 'd1;Legacy;legacy_altered_gg;ALT_HERO;x;ALT_A;x;1'].join('\n')));
    const p1 = cmp.start();
    await vi.advanceTimersByTimeAsync(2000);
    await p1;
    expect(created[0].format).toBe('standard');

    // Progress reaches 100% when cancelling while a row is in 'failed' state
    TestBed.resetTestingModule();
    failNext = 1;
    const failedRun = setup();
    await run(failedRun.cmp);
    expect(failedRun.cmp.rows()[0].status).toBe('failed');
    failedRun.cmp.cancel();
    expect(failedRun.cmp.phase()).toBe('done');
    expect(failedRun.cmp.progress()).toBe(100);

    // Cancelling while decksApi.get() dedup lookup is pending prevents POST /api/decks
    TestBed.resetTestingModule();
    const getSubject = new Subject<Deck>();
    const createSpy = vi.fn(() => of({ id: 'should-not-create' } as Deck));
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthSession, useValue: new SignedIn() },
        {
          provide: DecksApiService,
          useValue: {
            listAllMine: () => of([{ id: 'old-alpha', name: 'Alpha' } as Deck]),
            get: () => getSubject.asObservable(),
            create: createSpy,
          },
        },
      ],
    });
    const fix = TestBed.createComponent(EquinoxImport);
    const inst = fix.componentInstance as unknown as Harness;
    inst.pickFile(zipFile('clear/decks.csv', ['id;name;format;hero;x;ref;x;qty', 'd1;Alpha;standard;ALT_HERO;x;ALT_A;x;3'].join('\n')));
    const pending = inst.start();
    await vi.advanceTimersByTimeAsync(0);
    inst.cancel();
    getSubject.next({ id: 'old-alpha', name: 'Alpha', deckCards: [{ cardReference: 'ALT_OTHER', quantity: 1 }] } as Deck);
    getSubject.complete();
    await vi.advanceTimersByTimeAsync(100);
    await pending;
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('bounds deck name to 150 chars without newlines and skips HTTP calls after component destroy (NDK-003, NDK-010)', async () => {
    const longName = `${'A'.repeat(100)}\n${'B'.repeat(80)}`;
    const { cmp } = setup();
    cmp.pickFile(zipFile('clear/decks.csv', `id;name;format;hero;x;ref;x;qty\nd1;"${longName}";standard;ALT_HERO;x;ALT_A;x;1`));
    const p = cmp.start();
    await vi.advanceTimersByTimeAsync(2000);
    await p;
    expect(created[0].name).toHaveLength(150);
    expect(created[0].name).not.toContain('\n');

    // Destroying during decksApi.get() dedup lookup prevents POST /api/decks.
    TestBed.resetTestingModule();
    const getSubject = new Subject<Deck>();
    const createSpy = vi.fn(() => of({ id: 'should-not-create' } as Deck));
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthSession, useValue: new SignedIn() },
        {
          provide: DecksApiService,
          useValue: {
            listAllMine: () => of([{ id: 'old-alpha', name: 'Alpha' } as Deck]),
            get: () => getSubject.asObservable(),
            create: createSpy,
          },
        },
      ],
    });
    const fix = TestBed.createComponent(EquinoxImport);
    const inst = fix.componentInstance as unknown as Harness;
    inst.pickFile(zipFile('clear/decks.csv', 'id;name;format;hero;x;ref;x;qty\nd1;Alpha;standard;ALT_HERO;x;ALT_A;x;3'));
    const pending = inst.start();
    await vi.advanceTimersByTimeAsync(0);
    fix.destroy();
    getSubject.next({ id: 'old-alpha', name: 'Alpha', deckCards: [{ cardReference: 'ALT_OTHER', quantity: 1 }] } as Deck);
    getSubject.complete();
    await vi.advanceTimersByTimeAsync(100);
    await pending;
    expect(createSpy).not.toHaveBeenCalled();
  });
});
