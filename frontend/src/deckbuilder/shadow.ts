import { OverlayContainer } from '@angular/cdk/overlay';
import { ɵSharedStylesHost as SharedStylesHost } from '@angular/platform-browser';

/** Windows, sheets and menus open inside the shadow root, not in `document.body`: they need its styles. */
export class ShadowOverlayContainer extends OverlayContainer {
  constructor(private readonly parent: HTMLElement) {
    super();
  }

  protected override _createContainer(): void {
    const container = this._document.createElement('div');
    container.classList.add('cdk-overlay-container');
    this.parent.appendChild(container);
    this._containerElement = container;
  }
}

/**
 * Angular looks for a component's root when it is created: a window, not attached yet, would add every style to
 * `document.head`. Private Angular API, covered by `tests/e2e/deckbuilder`.
 */
export class ShadowStylesHost extends SharedStylesHost {
  constructor(
    private readonly page: Document,
    private readonly shadow: ShadowRoot,
    appId: string,
    nonce: string | null,
  ) {
    super(page, appId, nonce);
  }

  override addHost(node: Node): void {
    super.addHost(node === this.page.head ? this.shadow : node);
  }
}
