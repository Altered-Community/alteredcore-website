import { Injectable, inject } from '@angular/core';
import { ɵSharedStylesHost as SharedStylesHost } from '@angular/platform-browser';
import { EMBED_MOUNT } from './host';

/**
 * Keeps Angular component styles inside the plugin's shadow root rather than `document.head`.
 */
@Injectable()
export class ShadowStylesHost extends SharedStylesHost {
  private readonly mount = inject(EMBED_MOUNT);

  override addHost(hostNode: Node): void {
    const shadow = this.mount.root instanceof ShadowRoot ? this.mount.root : null;
    super.addHost(shadow && hostNode === this.mount.host.ownerDocument.head ? shadow : hostNode);
  }
}
