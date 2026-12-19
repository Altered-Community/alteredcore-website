import { DOCUMENT } from '@angular/common';
import { Service, inject } from '@angular/core';

/**
 * Ref-counted body scroll lock shared by overlays, mobile menu, sidebar, cookie consent,
 * and fullscreen stages so overlapping drawers never clobber each other's `overflow` state.
 */
@Service()
export class BodyScrollLockService {
  private readonly doc = inject(DOCUMENT);
  private readonly holders = new Set<symbol>();
  private savedOverflow: string | null = null;

  acquire(token: symbol): void {
    if (this.holders.has(token)) return;
    const body = this.doc.body;
    if (this.holders.size === 0 && body) {
      this.savedOverflow = body.style.overflow;
      body.style.overflow = 'hidden';
    }
    this.holders.add(token);
  }

  release(token: symbol): void {
    if (!this.holders.delete(token)) return;
    if (this.holders.size === 0) {
      const body = this.doc.body;
      if (body && this.savedOverflow !== null) {
        body.style.overflow = this.savedOverflow;
      }
      this.savedOverflow = null;
    }
  }
}
