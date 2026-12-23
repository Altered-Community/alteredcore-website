import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayRef, AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminMediaFile, AdminMediaFolder } from '../../core/admin.models';
import {
  AdminMediaPickerModal,
  openAdminMediaPicker,
  type AdminMediaPickerModalData,
} from './admin-media-picker-modal.overlay';

const FOLDERS: AdminMediaFolder[] = [
  { name: 'news', count: 2 },
  { name: 'projects', count: 1 },
];

const NEWS_FILES: AdminMediaFile[] = [
  {
    path: 'uploads/news/hero.webp',
    url: '/uploads/news/hero.webp',
    name: 'hero.webp',
    size: 1024,
  },
  {
    path: 'uploads/news/banner.png',
    url: '/uploads/news/banner.png',
    name: 'banner.png',
    size: 2048,
  },
];

const PROJECT_FILES: AdminMediaFile[] = [
  {
    path: 'uploads/projects/deck.png',
    url: '/uploads/projects/deck.png',
    name: 'deck.png',
    size: 4096,
  },
];

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function setInputFiles(input: HTMLInputElement, files: File[]): void {
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: files,
  });
  input.dispatchEvent(new Event('change'));
}

describe('AdminMediaPickerModal', () => {
  let originalCreateObjectUrl: PropertyDescriptor | undefined;
  let originalRevokeObjectUrl: PropertyDescriptor | undefined;
  let createObjectUrlSpy: ReturnType<typeof vi.fn<(obj: Blob | MediaSource) => string>>;
  let revokeObjectUrlSpy: ReturnType<typeof vi.fn<(url: string) => void>>;

  let apiMock: {
    listMediaFolders: ReturnType<typeof vi.fn<() => Promise<{ folders: AdminMediaFolder[] }>>>;
    listMediaFiles: ReturnType<typeof vi.fn<(folder: string) => Promise<{ folder: string; images: AdminMediaFile[] }>>>;
    uploadMediaFile: ReturnType<typeof vi.fn<(folder: string, file: File) => Promise<AdminMediaFile>>>;
  };
  let closeSpy: ReturnType<typeof vi.fn<(result?: AdminMediaFile | null) => void>>;

  function mount(data: AdminMediaPickerModalData): ComponentFixture<AdminMediaPickerModal> {
    const ref = new AcOverlayRef<AdminMediaFile | null, AdminMediaPickerModalData>(data);
    ref.dialogRef = { close: closeSpy };
    TestBed.configureTestingModule({
      imports: [AdminMediaPickerModal],
      providers: [
        { provide: AdminApiService, useValue: apiMock },
        { provide: AcOverlayRef, useValue: ref },
      ],
    });
    const fixture = TestBed.createComponent(AdminMediaPickerModal);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    originalCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    originalRevokeObjectUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    let blobSeq = 0;
    createObjectUrlSpy = vi.fn(() => `blob:preview-${++blobSeq}`);
    revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy,
    });

    closeSpy = vi.fn();
    apiMock = {
      listMediaFolders: vi.fn<() => Promise<{ folders: AdminMediaFolder[] }>>().mockResolvedValue({ folders: FOLDERS }),
      listMediaFiles: vi
        .fn<(folder: string) => Promise<{ folder: string; images: AdminMediaFile[] }>>()
        .mockImplementation((folder: string) =>
          Promise.resolve({ folder, images: folder === 'projects' ? PROJECT_FILES : NEWS_FILES }),
        ),
      uploadMediaFile: vi.fn<(folder: string, file: File) => Promise<AdminMediaFile>>().mockResolvedValue(PROJECT_FILES[0]),
    };
  });

  afterEach(() => {
    if (originalCreateObjectUrl) {
      Object.defineProperty(URL, 'createObjectURL', originalCreateObjectUrl);
    } else {
      Reflect.deleteProperty(URL, 'createObjectURL');
    }
    if (originalRevokeObjectUrl) {
      Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectUrl);
    } else {
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('binds [selected] on folder options after async folder loading and exposes aria-label on controls', async () => {
    const foldersDeferred = createDeferred<{ folders: AdminMediaFolder[] }>();
    apiMock.listMediaFolders.mockReturnValue(foldersDeferred.promise);

    const fixture = mount({ folder: 'projects', allowFolderSwitch: true });
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector('select.media-modal__folder')).toBeNull();
    expect(el.querySelector('ac-tabs [role="tab"]')).not.toBeNull();
    expect(el.querySelector('input[type="search"]')?.getAttribute('aria-label')?.trim()).toBeTruthy();

    foldersDeferred.resolve({ folders: FOLDERS });
    await flush();
    fixture.detectChanges();

    const select = el.querySelector<HTMLSelectElement>('select.media-modal__folder');
    expect(select).not.toBeNull();
    expect(select?.getAttribute('aria-label')?.trim()).toBeTruthy();
    expect(select?.value).toBe('projects');

    const options = Array.from(select?.querySelectorAll('option') ?? []);
    expect(options.length).toBe(2);
    expect(options[0].value).toBe('news');
    expect(options[0].selected).toBe(false);
    expect(options[1].value).toBe('projects');
    expect(options[1].selected).toBe(true);

    const tabs = el.querySelectorAll<HTMLButtonElement>('ac-tabs [role="tab"]');
    tabs[1].click();
    fixture.detectChanges();

    const uploadSelect = el.querySelector<HTMLSelectElement>('#media-modal-upload-folder');
    expect(uploadSelect).not.toBeNull();
    expect(el.querySelector('label[for="media-modal-upload-folder"]')).not.toBeNull();
    expect(el.querySelector('label[for="media-modal-file"]')).not.toBeNull();
    const uploadOptions = Array.from(uploadSelect?.querySelectorAll('option') ?? []);
    expect(uploadOptions[1].selected).toBe(true);
  });

  it('guards against out-of-order folder load responses and stale rejections via loadSeq', async () => {
    const newsReq = createDeferred<{ folder: string; images: AdminMediaFile[] }>();
    const projectsReq = createDeferred<{ folder: string; images: AdminMediaFile[] }>();
    const failingNewsReq = createDeferred<{ folder: string; images: AdminMediaFile[] }>();
    const freshProjectsReq = createDeferred<{ folder: string; images: AdminMediaFile[] }>();

    apiMock.listMediaFiles
      .mockReturnValueOnce(newsReq.promise)
      .mockReturnValueOnce(projectsReq.promise)
      .mockReturnValueOnce(failingNewsReq.promise)
      .mockReturnValueOnce(freshProjectsReq.promise);

    const fixture = mount({ folder: 'news', allowFolderSwitch: true });
    await flush();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const select = el.querySelector<HTMLSelectElement>('select.media-modal__folder')!;

    select.value = 'projects';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    projectsReq.resolve({ folder: 'projects', images: PROJECT_FILES });
    await flush();
    fixture.detectChanges();

    expect(el.textContent).toContain('deck.png');
    expect(el.textContent).not.toContain('hero.webp');

    newsReq.resolve({ folder: 'news', images: NEWS_FILES });
    await flush();
    fixture.detectChanges();

    expect(el.textContent).toContain('deck.png');
    expect(el.textContent).not.toContain('hero.webp');

    select.value = 'news';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    select.value = 'projects';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    freshProjectsReq.resolve({ folder: 'projects', images: PROJECT_FILES });
    await flush();
    failingNewsReq.reject(new Error('stale failure'));
    await flush();
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.textContent).toContain('deck.png');
  });

  it('preselects currentPath, filters by search, selects or double-clicks images, and closes on cancel', async () => {
    const fixture = mount({
      folder: 'news',
      currentPath: 'uploads/news/banner.png',
      canUpload: false,
    });
    await flush();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('ac-tabs [role="tab"]').length).toBe(1);

    const tiles = Array.from(el.querySelectorAll<HTMLButtonElement>('.media-modal__tile'));
    expect(tiles.length).toBe(2);
    expect(tiles[1].classList.contains('is-selected')).toBe(true);

    const footerButtons = Array.from(el.querySelectorAll<HTMLButtonElement>('.ac-overlay-footer button'));
    const useButton = footerButtons[1];
    expect(useButton.disabled).toBe(false);

    useButton.click();
    expect(closeSpy).toHaveBeenCalledWith(NEWS_FILES[1]);

    closeSpy.mockClear();
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'HERO';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const filteredTiles = Array.from(el.querySelectorAll<HTMLButtonElement>('.media-modal__tile'));
    expect(filteredTiles.length).toBe(1);
    filteredTiles[0].dispatchEvent(new MouseEvent('dblclick'));
    expect(closeSpy).toHaveBeenCalledWith(NEWS_FILES[0]);

    closeSpy.mockClear();
    footerButtons[0].click();
    expect(closeSpy).toHaveBeenCalledWith(null);
  });

  it('shows an error alert when loading files fails', async () => {
    apiMock.listMediaFiles.mockRejectedValueOnce(new Error('storage offline'));

    const fixture = mount({ folder: 'news' });
    await flush();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBeTruthy();
    expect(el.querySelectorAll('.media-modal__tile').length).toBe(0);
  });

  it('revokes blob preview URLs on file replacement, clear, and component destroy', async () => {
    const fixture = mount({ folder: 'news' });
    await flush();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const tabs = el.querySelectorAll<HTMLButtonElement>('ac-tabs [role="tab"]');
    tabs[1].click();
    fixture.detectChanges();

    const fileInput = el.querySelector<HTMLInputElement>('#media-modal-file')!;
    setInputFiles(fileInput, [new File(['one'], 'first.png', { type: 'image/png' })]);
    fixture.detectChanges();

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(el.querySelector<HTMLImageElement>('.media-modal__preview img')?.getAttribute('src')).toBe('blob:preview-1');
    expect(revokeObjectUrlSpy).not.toHaveBeenCalled();

    setInputFiles(fileInput, [new File(['two'], 'second.png', { type: 'image/png' })]);
    fixture.detectChanges();

    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:preview-1');
    expect(el.querySelector<HTMLImageElement>('.media-modal__preview img')?.getAttribute('src')).toBe('blob:preview-2');

    setInputFiles(fileInput, []);
    fixture.detectChanges();

    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:preview-2');
    expect(el.querySelector('.media-modal__preview')).toBeNull();

    setInputFiles(fileInput, [new File(['three'], 'third.png', { type: 'image/png' })]);
    fixture.detectChanges();
    expect(el.querySelector<HTMLImageElement>('.media-modal__preview img')?.getAttribute('src')).toBe('blob:preview-3');

    fixture.destroy();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:preview-3');
  });

  it('keeps preview on upload failure, revokes preview and closes with created file on upload success', async () => {
    const uploaded: AdminMediaFile = {
      path: 'uploads/projects/new.png',
      url: '/uploads/projects/new.png',
      name: 'new.png',
      size: 512,
    };
    apiMock.uploadMediaFile
      .mockRejectedValueOnce(new Error('upload rejected'))
      .mockResolvedValueOnce(uploaded);

    const fixture = mount({ folder: 'projects', allowFolderSwitch: true });
    await flush();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    el.querySelectorAll<HTMLButtonElement>('ac-tabs [role="tab"]')[1].click();
    fixture.detectChanges();

    const file = new File(['img'], 'new.png', { type: 'image/png' });
    setInputFiles(el.querySelector<HTMLInputElement>('#media-modal-file')!, [file]);
    fixture.detectChanges();

    const uploadBtn = el.querySelectorAll<HTMLButtonElement>('.ac-overlay-footer button')[1];
    expect(uploadBtn.disabled).toBe(false);

    uploadBtn.click();
    await flush();
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(revokeObjectUrlSpy).not.toHaveBeenCalled();
    expect(closeSpy).not.toHaveBeenCalled();

    uploadBtn.click();
    await flush();
    fixture.detectChanges();

    expect(apiMock.uploadMediaFile).toHaveBeenCalledWith('projects', file);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:preview-1');
    expect(closeSpy).toHaveBeenCalledWith(uploaded);
  });

  it('openAdminMediaPicker opens the modal and normalizes undefined close results to null', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const overlay = TestBed.inject(AcOverlayService);
    const createdRef = new AcOverlayRef<unknown, unknown>({ folder: 'news', allowFolderSwitch: true });
    const openSpy = vi.spyOn(overlay, 'open').mockReturnValue(createdRef);

    const results: (AdminMediaFile | null)[] = [];
    openAdminMediaPicker(overlay, { folder: 'news', allowFolderSwitch: true }).subscribe((res) => {
      results.push(res);
    });

    expect(openSpy).toHaveBeenCalledWith(
      AdminMediaPickerModal,
      expect.objectContaining({
        data: { folder: 'news', allowFolderSwitch: true },
        width: 780,
        height: 'fill',
      }),
    );

    createdRef.notifyClosed(undefined);
    expect(results).toEqual([null]);
  });
});
