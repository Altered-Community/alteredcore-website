import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminMediaFile, AdminMediaFolder } from '../../core/admin.models';
import { AdminMediaLibraryPage } from './media-library.page';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason?: unknown): void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const FOLDERS: AdminMediaFolder[] = [
  { name: 'news', count: 2 },
  { name: 'projects', count: 0 },
];

const NEWS_FILES: AdminMediaFile[] = [
  {
    path: 'uploads/news/hero.webp',
    url: '/uploads/news/hero.webp',
    name: 'hero.webp',
    size: 48120,
  },
];

const PROJECT_FILES: AdminMediaFile[] = [
  {
    path: 'uploads/projects/banner.png',
    url: '/uploads/projects/banner.png',
    name: 'banner.png',
    size: 10240,
  },
];

function createSessionStub() {
  return {
    canCreate: vi.fn(() => true),
    canDelete: vi.fn(() => true),
    notify: vi.fn(),
  };
}

function dispatchFileSelection(input: HTMLInputElement, files: File[]): void {
  const fileList = {
    length: files.length,
    item: (index: number) => files[index] ?? null,
    [Symbol.iterator]: function* () {
      yield* files;
    },
    ...Object.fromEntries(files.map((file, idx) => [idx, file])),
  };
  Object.defineProperty(input, 'files', { value: fileList, configurable: true });
  input.dispatchEvent(new Event('change'));
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminMediaLibraryPage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
  fixture.detectChanges();
}

describe('AdminMediaLibraryPage', () => {
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (originalClipboardDescriptor) {
      Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
    } else {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
    TestBed.resetTestingModule();
  });

  it('loads folders and images, switches folders, and creates a sanitized new folder', async () => {
    const foldersWithNew: AdminMediaFolder[] = [...FOLDERS, { name: 'my-events', count: 0 }];
    const api = {
      listMediaFolders: vi
        .fn()
        .mockResolvedValueOnce({ folders: FOLDERS })
        .mockResolvedValueOnce({ folders: foldersWithNew }),
      listMediaFiles: vi.fn().mockImplementation((folder: string) =>
        Promise.resolve({ folder, images: folder === 'news' ? NEWS_FILES : [] }),
      ),
      createMediaFolder: vi.fn().mockResolvedValue({ folder: 'my-events' }),
      uploadMediaFile: vi.fn(),
      deleteMediaFile: vi.fn().mockResolvedValue({ ok: true }),
    };
    const session = createSessionStub();

    TestBed.configureTestingModule({
      imports: [AdminMediaLibraryPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
      ],
    });

    const fixture = TestBed.createComponent(AdminMediaLibraryPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(api.listMediaFolders).toHaveBeenCalledTimes(1);
    expect(api.listMediaFiles).toHaveBeenCalledWith('news');
    expect(el.textContent).toContain('hero.webp');
    expect(el.textContent).toContain('47.0 Ko');

    // Switch folder to projects
    const chips = Array.from(el.querySelectorAll<HTMLButtonElement>('.media-folders .ac-chip'));
    expect(chips.length).toBe(2);
    chips[1].click();
    await flush(fixture);
    expect(api.listMediaFiles).toHaveBeenCalledWith('projects');
    expect(el.textContent).toContain('Aucune image dans ce dossier.');

    // Open new folder form and reject invalid folder name
    const newFolderBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Nouveau dossier'),
    );
    expect(newFolderBtn).toBeDefined();
    newFolderBtn!.click();
    fixture.detectChanges();

    const folderInput = el.querySelector<HTMLInputElement>('#media-new-folder')!;
    const folderForm = el.querySelector<HTMLFormElement>('form.media-folder-form')!;
    folderInput.value = '!!!';
    folderInput.dispatchEvent(new Event('input'));
    folderForm.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(api.createMediaFolder).not.toHaveBeenCalled();
    expect(el.querySelector('.ac-field__error')?.textContent).toContain('Nom de dossier invalide');

    // Submit valid name that gets sanitized before API call
    folderInput.value = '  My Events!  ';
    folderInput.dispatchEvent(new Event('input'));
    folderForm.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.createMediaFolder).toHaveBeenCalledWith('my-events');
    expect(session.notify).toHaveBeenCalledWith('Dossier créé.');
    expect(api.listMediaFolders).toHaveBeenCalledTimes(2);
    expect(api.listMediaFiles).toHaveBeenLastCalledWith('my-events');
    expect(el.querySelector('form.media-folder-form')).toBeNull();
    const updatedChips = Array.from(el.querySelectorAll<HTMLButtonElement>('.media-folders .ac-chip'));
    const createdChip = updatedChips.find((c) => c.textContent?.includes('my-events'));
    expect(createdChip?.getAttribute('aria-pressed')).toBe('true');
  });

  it('uploads multiple files via DOM file input change event and refreshes folder contents', async () => {
    const api = {
      listMediaFolders: vi.fn().mockResolvedValue({ folders: FOLDERS }),
      listMediaFiles: vi.fn().mockResolvedValue({ folder: 'news', images: NEWS_FILES }),
      uploadMediaFile: vi.fn().mockResolvedValue(NEWS_FILES[0]),
    };
    const session = createSessionStub();

    TestBed.configureTestingModule({
      imports: [AdminMediaLibraryPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
      ],
    });

    const fixture = TestBed.createComponent(AdminMediaLibraryPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const fileInput = el.querySelector<HTMLInputElement>('#media-upload-input')!;
    const file1 = new File(['a'], 'a.png', { type: 'image/png' });
    const file2 = new File(['b'], 'b.png', { type: 'image/png' });

    dispatchFileSelection(fileInput, [file1, file2]);
    await flush(fixture);

    expect(api.uploadMediaFile).toHaveBeenCalledTimes(2);
    expect(api.uploadMediaFile).toHaveBeenNthCalledWith(1, 'news', file1);
    expect(api.uploadMediaFile).toHaveBeenNthCalledWith(2, 'news', file2);
    expect(session.notify).toHaveBeenCalledWith(expect.stringContaining('2'));
    expect(api.listMediaFiles).toHaveBeenCalledTimes(2);
    expect(api.listMediaFolders).toHaveBeenCalledTimes(2);
  });

  it('notifies warning on partial upload failure and danger when all uploads fail', async () => {
    const api = {
      listMediaFolders: vi.fn().mockResolvedValue({ folders: FOLDERS }),
      listMediaFiles: vi.fn().mockResolvedValue({ folder: 'news', images: NEWS_FILES }),
      uploadMediaFile: vi
        .fn()
        .mockResolvedValueOnce(NEWS_FILES[0])
        .mockRejectedValueOnce(new HttpErrorResponse({ status: 413, error: { error: 'File too large (max 5 MB).' } }))
        .mockRejectedValueOnce(
          new HttpErrorResponse({
            status: 400,
            error: { error: 'Invalid or unsafe SVG file (scripts blocked).', code: 'validation_error' },
          }),
        ),
    };
    const session = createSessionStub();

    TestBed.configureTestingModule({
      imports: [AdminMediaLibraryPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
      ],
    });

    const fixture = TestBed.createComponent(AdminMediaLibraryPage);
    await flush(fixture);

    const fileInput = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#media-upload-input')!;

    // Partial failure: 1 uploaded, 1 failed -> warning toast
    dispatchFileSelection(fileInput, [
      new File(['ok'], 'ok.png', { type: 'image/png' }),
      new File(['bad'], 'bad.png', { type: 'image/png' }),
    ]);
    await flush(fixture);

    expect(session.notify).toHaveBeenLastCalledWith(expect.stringContaining('1'), 'warning');
    expect(session.notify).toHaveBeenLastCalledWith(expect.stringContaining('File too large (max 5 MB).'), 'warning');

    // Total failure: 0 uploaded, 1 failed -> danger toast includes server validation detail
    dispatchFileSelection(fileInput, [new File(['fail'], 'fail.svg', { type: 'image/svg+xml' })]);
    await flush(fixture);

    expect(session.notify).toHaveBeenLastCalledWith(expect.stringContaining('1'), 'danger');
    expect(session.notify).toHaveBeenLastCalledWith(
      expect.stringContaining('Invalid or unsafe SVG file (scripts blocked).'),
      'danger',
    );
  });

  it('respects confirm dialog when deleting an image (cancel vs confirm)', async () => {
    const api = {
      listMediaFolders: vi.fn().mockResolvedValue({ folders: FOLDERS }),
      listMediaFiles: vi.fn().mockResolvedValue({ folder: 'news', images: NEWS_FILES }),
      deleteMediaFile: vi.fn().mockResolvedValue({ ok: true }),
    };
    const session = createSessionStub();
    const overlay = {
      open: vi
        .fn()
        .mockReturnValueOnce({ afterClosed: of(false) })
        .mockReturnValueOnce({ afterClosed: of(true) }),
    };

    TestBed.configureTestingModule({
      imports: [AdminMediaLibraryPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: AcOverlayService, useValue: overlay },
      ],
    });

    const fixture = TestBed.createComponent(AdminMediaLibraryPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const deleteBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Supprimer"]')!;

    // Cancel keeps image untouched
    deleteBtn.click();
    await flush(fixture);
    expect(api.deleteMediaFile).not.toHaveBeenCalled();
    expect(el.textContent).toContain('hero.webp');

    // Confirm removes image and refreshes counts
    deleteBtn.click();
    await flush(fixture);
    expect(api.deleteMediaFile).toHaveBeenCalledWith('news', 'hero.webp');
    expect(session.notify).toHaveBeenCalledWith('Image supprimée.');
    expect(el.textContent).not.toContain('hero.webp');
    expect(api.listMediaFolders).toHaveBeenCalledTimes(2);
  });

  it('rejects stale folder file responses during rapid folder switching', async () => {
    const staleProjects = createDeferred<{ folder: string; images: AdminMediaFile[] }>();
    const freshNews = createDeferred<{ folder: string; images: AdminMediaFile[] }>();
    const api = {
      listMediaFolders: vi.fn().mockResolvedValue({ folders: FOLDERS }),
      listMediaFiles: vi
        .fn()
        .mockResolvedValueOnce({ folder: 'news', images: [] })
        .mockReturnValueOnce(staleProjects.promise)
        .mockReturnValueOnce(freshNews.promise),
    };

    TestBed.configureTestingModule({
      imports: [AdminMediaLibraryPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
      ],
    });

    const fixture = TestBed.createComponent(AdminMediaLibraryPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const chips = Array.from(el.querySelectorAll<HTMLButtonElement>('.media-folders .ac-chip'));
    expect(chips.length).toBe(2);
    expect(el.textContent).not.toContain('hero.webp');

    // Switch rapidly: projects (slow) -> news (fast)
    chips[1].click();
    fixture.detectChanges();
    chips[0].click();
    fixture.detectChanges();

    // Fresh news response resolves first
    freshNews.resolve({ folder: 'news', images: NEWS_FILES });
    await flush(fixture);
    expect(el.textContent).toContain('hero.webp');
    expect(el.textContent).not.toContain('banner.png');
    expect(chips[0].getAttribute('aria-pressed')).toBe('true');

    // Late projects response must be discarded
    staleProjects.resolve({ folder: 'projects', images: PROJECT_FILES });
    await flush(fixture);
    expect(el.textContent).toContain('hero.webp');
    expect(el.textContent).not.toContain('banner.png');
    expect(chips[0].getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.admin-loading')).toBeNull();
  });

  it('clears copiedPath reset timer after 1500ms and cancels pending timer on destroy', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const api = {
      listMediaFolders: vi.fn().mockResolvedValue({ folders: FOLDERS }),
      listMediaFiles: vi.fn().mockResolvedValue({ folder: 'news', images: NEWS_FILES }),
    };
    const session = createSessionStub();

    TestBed.configureTestingModule({
      imports: [AdminMediaLibraryPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
      ],
    });

    const fixture = TestBed.createComponent(AdminMediaLibraryPage);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const copyBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Copier l’URL"]')!;

    copyBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith('/uploads/news/hero.webp');
    expect(copyBtn.getAttribute('aria-label')).toBe('URL copiée');

    // Timer resets copied state after 1500ms
    await vi.advanceTimersByTimeAsync(1500);
    fixture.detectChanges();
    expect(copyBtn.getAttribute('aria-label')).toBe('Copier l’URL');

    // Re-trigger copy and destroy component before timeout fires -> clearTimeout called
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    copyBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(copyBtn.getAttribute('aria-label')).toBe('URL copiée');

    fixture.destroy();
    expect(clearSpy).toHaveBeenCalled();
  });
});
