import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { ThemeService } from '../../../../core/theme/theme.service';
import { AcTextValue } from '../../../../ui/fields';
import { nextId } from '../../../../ui/fields/value-accessor';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminShortcodeDef } from '../../core/admin.models';
import { openAdminMediaPicker } from '../admin-media-picker/admin-media-picker-modal.overlay';
import { AdminShortcodeRegistry } from './admin-shortcode-registry.service';

interface TinyMceDialogApi {
  getData(): Record<string, string | boolean>;
  close(): void;
}

interface TinyMceEditor {
  getContent(): string;
  setContent(html: string): void;
  insertContent(html: string): void;
  getDoc(): Document | null;
  on(event: string, cb: () => void): void;
  remove(): void;
  mode: { set(mode: 'design' | 'readonly'): void };
  ui: {
    registry: {
      addMenuButton(
        name: string,
        spec: {
          text?: string;
          tooltip?: string;
          fetch: (cb: (items: { type: 'menuitem'; text: string; onAction: () => void }[]) => void) => void;
        },
      ): void;
    };
  };
  windowManager: {
    open(spec: {
      title: string;
      body: { type: 'panel'; items: Record<string, unknown>[] };
      initialData: Record<string, string | boolean>;
      buttons: { type: 'cancel' | 'submit'; text: string; primary?: boolean }[];
      onSubmit: (api: TinyMceDialogApi) => void;
    }): void;
  };
}

interface TinyMceGlobal {
  init(config: Record<string, unknown>): Promise<TinyMceEditor[]>;
}

type WindowWithTinyMce = Window & { tinymce?: TinyMceGlobal };

let tinyMceLoadPromise: Promise<TinyMceGlobal | null> | null = null;

/** Forgets a load started by another spec: spec files share this module inside a test worker. */
export function resetTinyMceLoaderForTests(): void {
  tinyMceLoadPromise = null;
}

function loadSelfHostedTinyMce(doc: Document, scriptUrl: string): Promise<TinyMceGlobal | null> {
  const win = doc.defaultView as WindowWithTinyMce | null;
  if (!win) return Promise.resolve(null);
  if (win.tinymce) return Promise.resolve(win.tinymce);
  if (tinyMceLoadPromise) return tinyMceLoadPromise;

  tinyMceLoadPromise = new Promise<TinyMceGlobal | null>((resolve) => {
    const existing = doc.querySelector<HTMLScriptElement>('script[data-ac-tinymce]');
    if (existing) {
      existing.addEventListener('load', () => resolve(win.tinymce ?? null), { once: true });
      existing.addEventListener(
        'error',
        () => {
          tinyMceLoadPromise = null;
          existing.remove();
          resolve(null);
        },
        { once: true },
      );
      return;
    }
    const script = doc.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.setAttribute('data-ac-tinymce', '1');
    script.onload = () => resolve(win.tinymce ?? null);
    script.onerror = () => {
      tinyMceLoadPromise = null;
      script.remove();
      resolve(null);
    };
    doc.head.appendChild(script);
  });
  return tinyMceLoadPromise;
}

function escapeShortcodeAttr(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '&quot;');
}

function buildShortcodeMarkup(def: AdminShortcodeDef, data: Record<string, string | boolean>): string {
  const parts: string[] = [];
  for (const p of def.params) {
    const val = data[p.name];
    if (p.type === 'checkbox') {
      if (val === true) parts.push(`${p.name}="1"`);
      continue;
    }
    const raw = typeof val === 'string' ? val.trim() : '';
    if (raw) {
      parts.push(`${p.name}="${escapeShortcodeAttr(raw)}"`);
    }
  }
  return parts.length ? `[${def.tag} ${parts.join(' ')}]` : `[${def.tag}]`;
}

@Component({
  selector: 'app-admin-tinymce-editor',
  imports: [AcTextValue],
  templateUrl: './admin-tinymce-editor.html',
  styleUrl: './admin-tinymce-editor.scss',
})
export class AdminTinymceEditor {
  private readonly doc = inject(DOCUMENT);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly theme = inject(ThemeService);
  private readonly api = inject(AdminApiService);
  private readonly overlay = inject(AcOverlayService);
  private readonly shortcodes = inject(AdminShortcodeRegistry);
  private readonly destroyRef = inject(DestroyRef);

  readonly value = model<string>('');
  readonly height = input<number>(360);
  readonly disabled = input<boolean>(false);
  readonly ariaLabel = input<string>('');
  readonly mediaFolder = input<string>('editor');
  readonly editorId = input<string>(nextId('ac-tinymce'));

  private readonly textareaRef = viewChild<ElementRef<HTMLTextAreaElement>>('editorArea');
  protected readonly ready = signal(false);

  private editor: TinyMceEditor | null = null;
  private destroyed = false;
  private lastEditorHtml = '';

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.destroyEditor();
    });

    afterNextRender(() => {
      void this.initEditor();
    });

    effect(() => {
      const next = this.value() ?? '';
      if (this.editor && next !== this.lastEditorHtml) {
        this.lastEditorHtml = next;
        this.editor.setContent(next);
      }
    });

    effect(() => {
      const isDisabled = this.disabled();
      if (this.editor) {
        this.editor.mode.set(isDisabled ? 'readonly' : 'design');
      }
    });

    effect(() => {
      const currentTheme = this.theme.theme();
      const iframeDoc = this.editor?.getDoc();
      if (!iframeDoc?.documentElement) return;
      if (currentTheme === 'dark') {
        iframeDoc.documentElement.setAttribute('data-theme', 'dark');
      } else {
        iframeDoc.documentElement.removeAttribute('data-theme');
      }
    });
  }

  protected onFallbackInput(event: Event): void {
    const val = (event.target as HTMLTextAreaElement).value;
    this.lastEditorHtml = val;
    this.value.set(val);
  }

  private async initEditor(): Promise<void> {
    const el = this.textareaRef()?.nativeElement;
    if (!el || this.destroyed) return;

    const scriptUrl = this.bootstrap.siteUrl('/js/tinymce/tinymce.min.js');
    const [tinymce, defs] = await Promise.all([
      loadSelfHostedTinyMce(this.doc, scriptUrl),
      this.shortcodes.getShortcodes(),
    ]);
    if (!tinymce || this.destroyed) return;

    const isDark = this.theme.theme() === 'dark';
    const baseUrl = this.bootstrap.siteUrl('/js/tinymce');
    const contentCss = [
      this.bootstrap.siteUrl('/design-system/fonts/fonts.css'),
      this.bootstrap.siteUrl('/design-system/tokens/tokens.css'),
      this.bootstrap.siteUrl('/design-system/css/base.css'),
      this.bootstrap.siteUrl('/design-system/icons/fa-shim.css'),
    ];

    try {
      const editors = await tinymce.init({
        target: el,
        license_key: 'gpl',
        promotion: false,
        base_url: baseUrl,
        suffix: '.min',
        height: this.height(),
        menubar: 'edit insert view format table',
        plugins: 'lists link image table code fullscreen preview autolink charmap searchreplace wordcount media',
        toolbar:
          'undo redo | blocks | bold italic underline strikethrough | alignleft aligncenter alignright | bullist numlist | link image media table | sc_insert | code fullscreen',
        skin: isDark ? 'oxide-dark' : 'oxide',
        content_css: contentCss,
        content_style: 'body { padding: 12px; background: var(--ac-color-surface); color: var(--ac-color-text); }',
        relative_urls: false,
        remove_script_host: true,
        convert_urls: false,
        file_picker_types: 'image',
        file_picker_callback: (cb: (url: string, meta?: { alt?: string }) => void) => {
          void firstValueFrom(
            openAdminMediaPicker(this.overlay, {
              folder: this.mediaFolder(),
              allowFolderSwitch: true,
            }),
          ).then((picked) => {
            if (picked) {
              cb(picked.url, { alt: picked.name });
            }
          });
        },
        images_upload_handler: async (blobInfo: { blob: () => Blob; filename: () => string }) => {
          const res = await this.api.uploadEditorImage(blobInfo.blob(), blobInfo.filename());
          return res.location;
        },
        setup: (ed: TinyMceEditor) => {
          ed.ui.registry.addMenuButton('sc_insert', {
            text: $localize`:@@admin.tinymce.shortcodes:Shortcodes`,
            tooltip: $localize`:@@admin.tinymce.shortcodesTooltip:Insérer un shortcode`,
            fetch: (callback) => {
              callback(
                defs.map((def) => ({
                  type: 'menuitem',
                  text: def.label || `[${def.tag}]`,
                  onAction: () => this.openShortcodeDialog(ed, def),
                })),
              );
            },
          });

          const syncOut = () => {
            const html = ed.getContent();
            this.lastEditorHtml = html;
            this.value.set(html);
          };
          ed.on('change', syncOut);
          ed.on('input', syncOut);
          ed.on('blur', syncOut);
          ed.on('init', () => {
            const iframeDoc = ed.getDoc();
            if (iframeDoc?.documentElement && this.theme.theme() === 'dark') {
              iframeDoc.documentElement.setAttribute('data-theme', 'dark');
            }
            const initial = this.value() ?? '';
            this.lastEditorHtml = initial;
            ed.setContent(initial);
            if (this.disabled()) {
              ed.mode.set('readonly');
            }
            this.ready.set(true);
          });
        },
      });
      if (this.destroyed) {
        editors[0]?.remove();
        return;
      }
      this.editor = editors[0] ?? null;
    } catch {
      // Fallback textarea remains usable when TinyMCE assets are unavailable.
      this.ready.set(false);
    }
  }

  private openShortcodeDialog(ed: TinyMceEditor, def: AdminShortcodeDef): void {
    if (!def.params.length) {
      ed.insertContent(`[${def.tag}]`);
      return;
    }
    const initialData: Record<string, string | boolean> = {};
    const items = def.params.map((p) => {
      if (p.type === 'checkbox') {
        initialData[p.name] = Boolean(p.default);
        return { type: 'checkbox', name: p.name, label: p.label };
      }
      initialData[p.name] = typeof p.default === 'string' ? p.default : '';
      if (p.type === 'selectbox' && p.items?.length) {
        return {
          type: 'selectbox',
          name: p.name,
          label: p.label,
          items: p.items,
        };
      }
      return { type: 'input', name: p.name, label: p.label, placeholder: p.placeholder };
    });

    ed.windowManager.open({
      title: def.label || `[${def.tag}]`,
      body: { type: 'panel', items },
      initialData,
      buttons: [
        { type: 'cancel', text: $localize`:@@admin.common.cancel:Annuler` },
        { type: 'submit', text: $localize`:@@admin.tinymce.insert:Insérer`, primary: true },
      ],
      onSubmit: (api) => {
        ed.insertContent(buildShortcodeMarkup(def, api.getData()));
        api.close();
      },
    });
  }

  private destroyEditor(): void {
    if (this.editor) {
      try {
        this.editor.remove();
      } catch {
        // Ignore teardown errors when DOM node is already detached.
      }
      this.editor = null;
    }
  }
}
