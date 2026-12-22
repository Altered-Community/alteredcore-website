import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { initRuntimeBootstrap, resetRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { CollectionService, type CollectionSummary } from '../../shared/domain/collection.service';
import { AcOverlayService } from '../../../ui/overlay';
import { CollectionPage } from './collection.page';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC32_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Builds an uncompressed ZIP File with valid IEEE CRC-32 checksums for testing importZip(). */
function buildZipFile(entries: { name: string; text: string }[], filename = 'export.zip'): File {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const data = enc.encode(e.text);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(8, 0, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(10, 0, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, cdSize, true);
  eocd.setUint32(16, offset, true);
  return new File([...parts, ...central, new Uint8Array(eocd.buffer)] as BlobPart[], filename, {
    type: 'application/zip',
  });
}

describe('CollectionPage', () => {
  const initialSummary: CollectionSummary = {
    enabled: true,
    lineCount: 1,
    totalQty: 3,
    byRarity: { C: 3, R: 0, E: 0, U: 0 },
    updatedAt: null,
    text: '3 ALT_CORE_B_AX_01_C',
  };

  let collStub: {
    getSummary: ReturnType<typeof vi.fn>;
    saveText: ReturnType<typeof vi.fn>;
    clearAll: ReturnType<typeof vi.fn>;
    importEntries: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    const script = document.createElement('script');
    script.id = 'ac-bootstrap';
    script.type = 'application/json';
    script.textContent = JSON.stringify({ baseUrl: '' });
    document.body.appendChild(script);
    initRuntimeBootstrap(document);
    localStorage.setItem('coll_disclaimer_ok', 'true');

    collStub = {
      getSummary: vi.fn().mockResolvedValue(initialSummary),
      saveText: vi.fn().mockResolvedValue({ ok: true, ...initialSummary }),
      clearAll: vi.fn().mockResolvedValue({ ok: true, ...initialSummary, lineCount: 0, totalQty: 0, text: '' }),
      importEntries: vi.fn().mockResolvedValue({
        ok: true,
        enabled: true,
        lineCount: 1,
        totalQty: 2,
        byRarity: { C: 2, R: 0, E: 0, U: 0 },
        updatedAt: null,
        text: '2 ALT_CORE_B_LY_05_C',
      }),
    };

    TestBed.configureTestingModule({
      imports: [CollectionPage],
      providers: [
        provideRouter([]),
        { provide: DOCUMENT, useValue: document },
        { provide: CollectionService, useValue: collStub },
        { provide: AcOverlayService, useValue: { open: () => ({ afterClosed: of(true) }) } },
      ],
    });
  });

  afterEach(() => {
    localStorage.removeItem('coll_disclaimer_ok');
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();
  });

  it('never calls importEntries() when ZIP contains an empty or unparseable CSV (protects existing collection from wipe)', async () => {
    const fixture = TestBed.createComponent(CollectionPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const emptyZip = buildZipFile([
      { name: 'export/clear/collection.csv', text: 'card_reference;card_name;rarity;quantity\nINVALID_ROW;Foo;COMMON;0\n' },
    ]);
    const comp = fixture.componentInstance as unknown as {
      zipFile: { set: (f: File | null) => void };
      zipStatus: () => { tone: string; text: string } | null;
      text: () => string;
      importZip: () => Promise<void>;
    };
    comp.zipFile.set(emptyZip);
    await comp.importZip();
    fixture.detectChanges();

    expect(collStub.importEntries).not.toHaveBeenCalled();
    expect(collStub.clearAll).not.toHaveBeenCalled();
    expect(comp.zipStatus()?.tone).toBe('danger');
    expect(comp.text()).toBe('3 ALT_CORE_B_AX_01_C');
  });

  it('reads clear/collection.csv (not raw/collection.csv) and imports parsed cards', async () => {
    const fixture = TestBed.createComponent(CollectionPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const zip = buildZipFile([
      { name: 'export/raw/collection.csv', text: 'card_reference;card_name;rarity;quantity\nALT_CORE_B_BR_99_C;Wrong;COMMON;5\n' },
      { name: 'export/clear/collection.csv', text: 'card_reference;card_name;rarity;quantity\nALT_CORE_B_LY_05_C;Right;COMMON;2\n' },
    ]);
    const comp = fixture.componentInstance as unknown as {
      zipFile: { set: (f: File | null) => void };
      zipStatus: () => { tone: string; text: string } | null;
      importZip: () => Promise<void>;
    };
    comp.zipFile.set(zip);
    await comp.importZip();
    fixture.detectChanges();

    expect(collStub.importEntries).toHaveBeenCalledTimes(1);
    expect(collStub.importEntries).toHaveBeenCalledWith([
      { cardReference: 'ALT_CORE_B_LY_05_C', quantity: 2, isFoil: false },
    ]);
    expect(comp.zipStatus()?.tone).toBe('success');
  });

  it('provides an accessible label on the collection textarea', async () => {
    const fixture = TestBed.createComponent(CollectionPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const textarea = el.querySelector<HTMLTextAreaElement>('textarea.coll-textarea');
    expect(textarea).toBeTruthy();
    const ariaLabel = textarea!.getAttribute('aria-label');
    const labelledBy = textarea!.getAttribute('aria-labelledby');
    expect(Boolean(ariaLabel || labelledBy)).toBe(true);
    if (labelledBy) {
      const labelEl = el.querySelector(`#${labelledBy}`);
      expect(labelEl?.textContent?.trim().length).toBeGreaterThan(0);
    }
  });

  it('uses distinct messages for empty CSV vs missing CSV, save/clear errors, and prevents concurrent mutations (WND-015, WND-068)', async () => {
    let resolveImport!: (v: CollectionSummary) => void;
    collStub.importEntries.mockReturnValue(
      new Promise<CollectionSummary>((r) => {
        resolveImport = r;
      }),
    );
    collStub.saveText.mockRejectedValue(new Error('save boom'));
    collStub.clearAll.mockRejectedValue(new Error('clear boom'));

    const fixture = TestBed.createComponent(CollectionPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    // WND-068: no stray space before comma after altered.gg link
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('personal-data ,');
    expect(el.textContent).toContain('personal-data,');

    const comp = fixture.componentInstance as unknown as {
      zipFile: { set: (f: File | null) => void };
      zipStatus: () => { tone: string; text: string } | null;
      notice: () => { tone: string; text: string } | null;
      importZip: () => Promise<void>;
      save: (e: Event) => Promise<void>;
      clear: () => Promise<void>;
    };

    // Missing CSV vs empty CSV emit distinct danger texts
    comp.zipFile.set(buildZipFile([{ name: 'other.txt', text: 'hello' }]));
    await comp.importZip();
    const missingText = comp.zipStatus()?.text;

    comp.zipFile.set(buildZipFile([{ name: 'clear/collection.csv', text: 'card_reference;quantity\nBAD;0\n' }]));
    await comp.importZip();
    const emptyText = comp.zipStatus()?.text;
    expect(missingText).toBeTruthy();
    expect(emptyText).toBeTruthy();
    expect(emptyText).not.toBe(missingText);

    // Concurrent save() is blocked while importZip() is in flight
    comp.zipFile.set(buildZipFile([{ name: 'clear/collection.csv', text: 'card_reference;quantity\nALT_CORE_B_LY_05_C;2\n' }]));
    const inFlight = comp.importZip();
    await new Promise((r) => setTimeout(r, 10));
    await comp.save(new Event('submit'));
    expect(collStub.saveText).not.toHaveBeenCalled();

    resolveImport(initialSummary);
    await inFlight;

    // Save/clear failure messages do not say "charger"
    await comp.save(new Event('submit'));
    expect(comp.notice()?.tone).toBe('danger');
    expect(comp.notice()?.text).not.toContain('charger');

    await comp.clear();
    expect(comp.notice()?.tone).toBe('danger');
    expect(comp.notice()?.text).not.toContain('charger');
  });

  it('shows a Retry button when initial load fails (WND-015)', async () => {
    collStub.getSummary.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(initialSummary);
    const fixture = TestBed.createComponent(CollectionPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector<HTMLElement>('[role="alert"]');
    expect(alert).toBeTruthy();
    const retryBtn = alert!.querySelector<HTMLButtonElement>('button')!;
    expect(retryBtn).toBeTruthy();

    retryBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(collStub.getSummary).toHaveBeenCalledTimes(2);
    expect(el.querySelector('textarea.coll-textarea')).toBeTruthy();
  });

  it('disables the collection textarea while save is in flight (NCD-008)', async () => {
    let resolveSave!: (v: CollectionSummary) => void;
    collStub.saveText.mockReturnValue(
      new Promise<CollectionSummary>((r) => {
        resolveSave = r;
      }),
    );
    const fixture = TestBed.createComponent(CollectionPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const textarea = el.querySelector<HTMLTextAreaElement>('textarea.coll-textarea')!;
    expect(textarea.disabled).toBe(false);

    const comp = fixture.componentInstance as unknown as { save: (e: Event) => Promise<void> };
    const saving = comp.save(new Event('submit'));
    fixture.detectChanges();
    expect(textarea.disabled).toBe(true);

    resolveSave(initialSummary);
    await saving;
    fixture.detectChanges();
    expect(textarea.disabled).toBe(false);
  });
});
