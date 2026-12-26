import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../../core/bootstrap/site-bootstrap.service';
import { ThemeService } from '../../../../core/theme/theme.service';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminMediaFile, AdminShortcodeDef } from '../../core/admin.models';
import { AdminTinymceEditor } from './admin-tinymce-editor';

interface MockDialogApi {
  getData(): Record<string, string | boolean>;
  close(): void;
}

interface MockMenuItem {
  type: 'menuitem';
  text: string;
  onAction: () => void;
}

interface MockMenuButtonSpec {
  text?: string;
  tooltip?: string;
  fetch: (cb: (items: MockMenuItem[]) => void) => void;
}

interface MockDialogSpec {
  title: string;
  body: { type: 'panel'; items: Record<string, unknown>[] };
  initialData: Record<string, string | boolean>;
  buttons: { type: 'cancel' | 'submit'; text: string; primary?: boolean }[];
  onSubmit: (api: MockDialogApi) => void;
}

interface MockTinyMceEditor {
  getContent: ReturnType<typeof vi.fn<() => string>>;
  setContent: ReturnType<typeof vi.fn<(html: string) => void>>;
  insertContent: ReturnType<typeof vi.fn<(html: string) => void>>;
  getDoc: ReturnType<typeof vi.fn<() => Document | null>>;
  on: ReturnType<typeof vi.fn<(event: string, cb: () => void) => void>>;
  remove: ReturnType<typeof vi.fn<() => void>>;
  mode: { set: ReturnType<typeof vi.fn<(mode: 'design' | 'readonly') => void>> };
  ui: { registry: { addMenuButton: ReturnType<typeof vi.fn<(name: string, spec: MockMenuButtonSpec) => void>> } };
  windowManager: { open: ReturnType<typeof vi.fn<(spec: MockDialogSpec) => void>> };
}

interface MockTinyMceGlobal {
  init: ReturnType<typeof vi.fn<(config: Record<string, unknown>) => Promise<MockTinyMceEditor[]>>>;
}

type WindowWithTinyMce = Window & { tinymce?: MockTinyMceGlobal };

interface MockEditorBundle {
  editor: MockTinyMceEditor;
  iframeDoc: Document;
  handlers: Map<string, () => void>;
  menuButtons: Map<string, MockMenuButtonSpec>;
  setContentValue: (html: string) => void;
  getLastDialog: () => MockDialogSpec | null;
}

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

function createMockEditor(): MockEditorBundle {
  const iframeDoc = document.implementation.createHTMLDocument('tinymce');
  const handlers = new Map<string, () => void>();
  const menuButtons = new Map<string, MockMenuButtonSpec>();
  let currentContent = '';
  let lastDialog: MockDialogSpec | null = null;

  const editor: MockTinyMceEditor = {
    getContent: vi.fn(() => currentContent),
    setContent: vi.fn((html: string) => {
      currentContent = html;
    }),
    insertContent: vi.fn(),
    getDoc: vi.fn(() => iframeDoc),
    on: vi.fn((event: string, cb: () => void) => {
      handlers.set(event, cb);
    }),
    remove: vi.fn(),
    mode: { set: vi.fn() },
    ui: {
      registry: {
        addMenuButton: vi.fn((name: string, spec: MockMenuButtonSpec) => {
          menuButtons.set(name, spec);
        }),
      },
    },
    windowManager: {
      open: vi.fn((spec: MockDialogSpec) => {
        lastDialog = spec;
      }),
    },
  };

  return {
    editor,
    iframeDoc,
    handlers,
    menuButtons,
    setContentValue: (html: string) => {
      currentContent = html;
    },
    getLastDialog: () => lastDialog,
  };
}

function createMockTinyMce(
  bundles: MockEditorBundle[],
  overrideInit?: (config: Record<string, unknown>, bundle: MockEditorBundle) => Promise<MockTinyMceEditor[]>,
): { tinymce: MockTinyMceGlobal; configs: Record<string, unknown>[] } {
  const configs: Record<string, unknown>[] = [];
  let index = 0;
  const tinymce: MockTinyMceGlobal = {
    init: vi.fn((config: Record<string, unknown>) => {
      configs.push(config);
      const bundle = bundles[Math.min(index++, bundles.length - 1)];
      if (overrideInit) {
        return overrideInit(config, bundle);
      }
      const setup = config['setup'] as ((ed: MockTinyMceEditor) => void) | undefined;
      setup?.(bundle.editor);
      bundle.handlers.get('init')?.();
      return Promise.resolve([bundle.editor]);
    }),
  };
  return { tinymce, configs };
}

function removeTinyMceScripts(): void {
  for (const el of document.querySelectorAll('script[data-ac-tinymce]')) {
    el.remove();
  }
}

function tinyMceWindow(): WindowWithTinyMce {
  return document.defaultView as WindowWithTinyMce;
}

describe('AdminTinymceEditor', () => {
  let apiMock: {
    listShortcodes: ReturnType<typeof vi.fn<() => Promise<{ shortcodes: AdminShortcodeDef[] }>>>;
    uploadEditorImage: ReturnType<typeof vi.fn<(blob: Blob, filename: string) => Promise<{ location: string }>>>;
  };
  let overlayMock: {
    open: ReturnType<typeof vi.fn>;
  };

  function configure(shortcodes: AdminShortcodeDef[] = [], picked: AdminMediaFile | null = null): void {
    apiMock = {
      listShortcodes: vi.fn<() => Promise<{ shortcodes: AdminShortcodeDef[] }>>().mockResolvedValue({ shortcodes }),
      uploadEditorImage: vi
        .fn<(blob: Blob, filename: string) => Promise<{ location: string }>>()
        .mockResolvedValue({ location: '/uploads/editor/pic.png' }),
    };
    overlayMock = {
      open: vi.fn(() => ({ afterClosed: of(picked) })),
    };
    TestBed.configureTestingModule({
      imports: [AdminTinymceEditor],
      providers: [
        { provide: AdminApiService, useValue: apiMock },
        { provide: AcOverlayService, useValue: overlayMock },
      ],
    });
  }

  beforeEach(() => {
    setRuntimeConfigForTests({ baseUrl: '/sub' });
    removeTinyMceScripts();
    delete tinyMceWindow().tinymce;
    document.documentElement.removeAttribute('data-theme');
    document.defaultView?.localStorage.removeItem('acTheme');
  });

  afterEach(() => {
    removeTinyMceScripts();
    delete tinyMceWindow().tinymce;
    document.documentElement.removeAttribute('data-theme');
    document.defaultView?.localStorage.removeItem('acTheme');
    resetRuntimeConfigForTests();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  // Runs before any test that resolves the module-level tinyMceLoadPromise so the existing-script path is exercised.
  it('reuses a pre-existing <script data-ac-tinymce> and removes it on error so loading can retry', async () => {
    const existing = document.createElement('script');
    existing.src = '/sub/js/tinymce/tinymce.min.js';
    existing.setAttribute('data-ac-tinymce', '1');
    document.head.appendChild(existing);

    configure();
    const fixture = TestBed.createComponent(AdminTinymceEditor);
    fixture.detectChanges();

    const scripts = document.head.querySelectorAll('script[data-ac-tinymce]');
    expect(scripts.length).toBe(1);
    expect(scripts[0]).toBe(existing);

    existing.dispatchEvent(new Event('error'));
    await flush();

    expect(document.head.querySelector('script[data-ac-tinymce]')).toBeNull();
    expect(fixture.nativeElement.querySelector('textarea')).not.toBeNull();
    fixture.destroy();
  });

  // Also runs with tinyMceLoadPromise initially null (previous error reset it) and verifies retry + concurrent dedup.
  it('removes a failed <script data-ac-tinymce> on error, retries with a fresh script, and shares the in-flight load', async () => {
    configure();
    const firstFixture = TestBed.createComponent(AdminTinymceEditor);
    firstFixture.detectChanges();

    const firstScript = document.head.querySelector<HTMLScriptElement>('script[data-ac-tinymce]');
    expect(firstScript).not.toBeNull();
    expect(firstScript?.getAttribute('src')).toBe('/sub/js/tinymce/tinymce.min.js');
    expect(firstScript?.async).toBe(true);

    firstScript?.dispatchEvent(new Event('error'));
    await flush();

    expect(document.head.querySelector('script[data-ac-tinymce]')).toBeNull();
    firstFixture.destroy();

    const bundleA = createMockEditor();
    const bundleB = createMockEditor();
    const { tinymce, configs } = createMockTinyMce([bundleA, bundleB]);

    const secondFixture = TestBed.createComponent(AdminTinymceEditor);
    const thirdFixture = TestBed.createComponent(AdminTinymceEditor);
    secondFixture.detectChanges();
    thirdFixture.detectChanges();

    const scripts = document.head.querySelectorAll<HTMLScriptElement>('script[data-ac-tinymce]');
    expect(scripts.length).toBe(1);
    expect(scripts[0]).not.toBe(firstScript);

    tinyMceWindow().tinymce = tinymce;
    scripts[0].dispatchEvent(new Event('load'));
    await flush();

    expect(tinymce.init).toHaveBeenCalledTimes(2);
    expect(configs[0]['target']).toBe(secondFixture.nativeElement.querySelector('textarea'));
    expect(configs[1]['target']).toBe(thirdFixture.nativeElement.querySelector('textarea'));

    secondFixture.destroy();
    thirdFixture.destroy();
  });

  it('reuses already-loaded window.tinymce without inserting any <script> element', async () => {
    const bundle = createMockEditor();
    const { tinymce, configs } = createMockTinyMce([bundle]);
    tinyMceWindow().tinymce = tinymce;

    configure();
    const fixture = TestBed.createComponent(AdminTinymceEditor);
    fixture.detectChanges();
    await flush();

    expect(document.head.querySelectorAll('script[data-ac-tinymce]').length).toBe(0);
    expect(tinymce.init).toHaveBeenCalledTimes(1);
    expect(configs[0]['promotion']).toBe(false);
    fixture.destroy();
  });

  it('syncs fallback textarea input, value model updates, editor events, and disabled state', async () => {
    const bundle = createMockEditor();
    const initDeferred = createDeferred<MockTinyMceEditor[]>();
    const { tinymce } = createMockTinyMce([bundle], (config, b) => {
      const setup = config['setup'] as ((ed: MockTinyMceEditor) => void) | undefined;
      setup?.(b.editor);
      return initDeferred.promise;
    });
    tinyMceWindow().tinymce = tinymce;

    configure();
    const fixture: ComponentFixture<AdminTinymceEditor> = TestBed.createComponent(AdminTinymceEditor);
    fixture.componentRef.setInput('value', '<p>initial</p>');
    fixture.componentRef.setInput('disabled', true);
    fixture.componentRef.setInput('ariaLabel', 'Article body');
    fixture.detectChanges();
    await flush();

    const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea.getAttribute('aria-label')).toBe('Article body');
    expect(textarea.disabled).toBe(true);

    textarea.value = '<p>fallback</p>';
    textarea.dispatchEvent(new Event('input'));
    expect(fixture.componentInstance.value()).toBe('<p>fallback</p>');

    bundle.handlers.get('init')?.();
    initDeferred.resolve([bundle.editor]);
    await flush();

    expect(bundle.editor.setContent).toHaveBeenCalledWith('<p>fallback</p>');
    expect(bundle.editor.mode.set).toHaveBeenCalledWith('readonly');

    fixture.componentRef.setInput('disabled', false);
    fixture.detectChanges();
    expect(bundle.editor.mode.set).toHaveBeenCalledWith('design');

    bundle.editor.setContent.mockClear();
    fixture.componentRef.setInput('value', '<p>external</p>');
    fixture.detectChanges();
    expect(bundle.editor.setContent).toHaveBeenCalledTimes(1);
    expect(bundle.editor.setContent).toHaveBeenCalledWith('<p>external</p>');

    bundle.editor.setContent.mockClear();
    bundle.setContentValue('<p>from change</p>');
    bundle.handlers.get('change')?.();
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('<p>from change</p>');
    expect(bundle.editor.setContent).not.toHaveBeenCalled();

    bundle.setContentValue('<p>from input</p>');
    bundle.handlers.get('input')?.();
    expect(fixture.componentInstance.value()).toBe('<p>from input</p>');

    bundle.setContentValue('<p>from blur</p>');
    bundle.handlers.get('blur')?.();
    expect(fixture.componentInstance.value()).toBe('<p>from blur</p>');

    fixture.destroy();
  });

  it('syncs dark theme, media picker callback, upload handler, and shortcode dialog insertion', async () => {
    const shortcodes: AdminShortcodeDef[] = [
      {
        tag: 'hr',
        buttonId: 'sc_hr',
        label: 'Divider',
        description: 'Horizontal divider',
        mceIcon: 'horizontal-rule',
        params: [],
      },
      {
        tag: 'btn',
        buttonId: 'sc_btn',
        label: 'Button',
        description: 'Styled button',
        mceIcon: 'new-tab',
        params: [
          { name: 'text', label: 'Label', type: 'input', default: '' },
          { name: 'url', label: 'URL', type: 'input', default: '' },
          { name: 'blank', label: 'New tab', type: 'checkbox', default: true },
        ],
      },
    ];
    const picked: AdminMediaFile = {
      path: 'uploads/editor/hero.png',
      url: '/uploads/editor/hero.png',
      name: 'hero.png',
      size: 1024,
    };
    const bundle = createMockEditor();
    const { tinymce, configs } = createMockTinyMce([bundle]);
    tinyMceWindow().tinymce = tinymce;

    configure(shortcodes, picked);
    const theme = TestBed.inject(ThemeService);
    theme.setTheme(true);

    const fixture = TestBed.createComponent(AdminTinymceEditor);
    fixture.componentRef.setInput('mediaFolder', 'news');
    fixture.detectChanges();
    await flush();

    expect(configs[0]['skin']).toBe('oxide-dark');
    expect(bundle.iframeDoc.documentElement.getAttribute('data-theme')).toBe('dark');

    theme.setTheme(false);
    fixture.detectChanges();
    expect(bundle.iframeDoc.documentElement.hasAttribute('data-theme')).toBe(false);

    const filePicker = configs[0]['file_picker_callback'] as (
      cb: (url: string, meta?: { alt?: string }) => void,
    ) => void;
    const pickedCb = vi.fn<(url: string, meta?: { alt?: string }) => void>();
    filePicker(pickedCb);
    await flush();
    expect(overlayMock.open).toHaveBeenCalledTimes(1);
    expect(pickedCb).toHaveBeenCalledWith('/uploads/editor/hero.png', { alt: 'hero.png' });

    const uploadHandler = configs[0]['images_upload_handler'] as (blobInfo: {
      blob: () => Blob;
      filename: () => string;
    }) => Promise<string>;
    const blob = new Blob(['img'], { type: 'image/png' });
    const location = await uploadHandler({ blob: () => blob, filename: () => 'pic.png' });
    expect(apiMock.uploadEditorImage).toHaveBeenCalledWith(blob, 'pic.png');
    expect(location).toBe('/uploads/editor/pic.png');

    const menuButton = bundle.menuButtons.get('sc_insert');
    expect(menuButton).toBeDefined();
    let items: MockMenuItem[] = [];
    menuButton?.fetch((result) => {
      items = result;
    });
    expect(items.map((item) => item.text)).toEqual(['Divider', 'Button']);

    items[0].onAction();
    expect(bundle.editor.insertContent).toHaveBeenCalledWith('[hr]');

    items[1].onAction();
    const dialog = bundle.getLastDialog();
    expect(dialog).not.toBeNull();
    expect(dialog?.initialData).toEqual({ text: '', url: '', blank: true });

    const closeDialog = vi.fn();
    dialog?.onSubmit({
      getData: () => ({ text: 'Go "now" \\', url: '/target', blank: true }),
      close: closeDialog,
    });
    expect(bundle.editor.insertContent).toHaveBeenCalledWith('[btn text="Go &quot;now&quot; \\\\" url="/target" blank="1"]');
    expect(closeDialog).toHaveBeenCalledTimes(1);

    fixture.destroy();
  });

  it('removes the editor on destroy, cleans up if destroyed while init is pending, and tolerates init errors', async () => {
    const bundleReady = createMockEditor();
    const { tinymce: readyTinyMce } = createMockTinyMce([bundleReady]);
    tinyMceWindow().tinymce = readyTinyMce;

    configure();
    const readyFixture = TestBed.createComponent(AdminTinymceEditor);
    readyFixture.detectChanges();
    await flush();

    readyFixture.destroy();
    expect(bundleReady.editor.remove).toHaveBeenCalledTimes(1);

    TestBed.resetTestingModule();

    const bundlePending = createMockEditor();
    const initDeferred = createDeferred<MockTinyMceEditor[]>();
    const { tinymce: pendingTinyMce } = createMockTinyMce([bundlePending], () => initDeferred.promise);
    tinyMceWindow().tinymce = pendingTinyMce;

    configure();
    const pendingFixture = TestBed.createComponent(AdminTinymceEditor);
    pendingFixture.detectChanges();
    await flush();

    pendingFixture.destroy();
    expect(bundlePending.editor.remove).not.toHaveBeenCalled();

    initDeferred.resolve([bundlePending.editor]);
    await flush();
    expect(bundlePending.editor.remove).toHaveBeenCalledTimes(1);

    TestBed.resetTestingModule();

    const { tinymce: failingTinyMce } = createMockTinyMce([], () => Promise.reject(new Error('asset missing')));
    tinyMceWindow().tinymce = failingTinyMce;

    configure();
    const failingFixture = TestBed.createComponent(AdminTinymceEditor);
    failingFixture.detectChanges();
    await flush();

    const textarea = failingFixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();
    textarea.value = '<p>still works</p>';
    textarea.dispatchEvent(new Event('input'));
    expect(failingFixture.componentInstance.value()).toBe('<p>still works</p>');
    failingFixture.destroy();
  });
});
