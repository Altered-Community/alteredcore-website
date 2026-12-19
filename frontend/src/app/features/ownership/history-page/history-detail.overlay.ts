import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcUniqueCard } from '../../../ui/metier/unique-card/unique-card';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { isUniqueReference } from '../../shared/domain/card-art';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import { mergeUniqueFace } from '../../shared/domain/deck-view';
import type { Card } from '../../shared/domain/models';
import { resolveHistoryBoosterThumbUrl, resolveHistoryCardThumbUrl } from './history-media';

export interface HistoryLine {
  reference: string;
  name?: string;
  quantity: number;
  imagePath?: string | null;
  isUnique?: boolean;
  isBooster?: boolean;
}

export interface HistoryDetailData {
  id: number;
  name: string;
  occurredAt?: string;
  received: HistoryLine[];
  given: HistoryLine[];
}

interface HistorySection {
  id: 'received' | 'given';
  title: string;
  sign: '+' | '−';
  countClass: string;
  lines: HistoryLine[];
}

@Component({
  selector: 'app-history-detail-overlay',
  imports: [AcButton, AcIcon, AcUniqueCard],
  host: { class: 'ac-overlay-content' },
  templateUrl: './history-detail.overlay.html',
  styleUrl: './history-detail.overlay.scss',
})
export class HistoryDetailOverlay implements OnInit {
  private readonly ref = inject<AcOverlayRef<void, HistoryDetailData>>(AcOverlayRef);
  private readonly overlay = inject(AcOverlayService);
  private readonly catalog = inject(CardCatalogService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly bootstrap = inject(SiteBootstrapService);

  protected readonly data = this.ref.data;
  protected readonly brokenBoosters = signal<ReadonlySet<string>>(new Set());
  private readonly uniqueFaces = signal<Record<string, Card>>({});
  private readonly lineCards = computed<Record<string, Card>>(() => {
    const faces = this.uniqueFaces();
    const out: Record<string, Card> = {};
    for (const line of [...(this.data.received ?? []), ...(this.data.given ?? [])]) {
      if (!out[line.reference]) {
        out[line.reference] = faces[line.reference] ?? { reference: line.reference, name: line.name };
      }
    }
    return out;
  });

  protected readonly sections: HistorySection[] = (
    [
      {
        id: 'received',
        title: (this.data.received ?? []).every((l) => l.isBooster)
          ? $localize`:@@history.boostersReceivedTitle:Boosters reçus`
          : $localize`:@@history.received:Cartes reçues`,
        sign: '+',
        countClass: 'ac-count ac-count--success',
        lines: this.data.received ?? [],
      },
      {
        id: 'given',
        title: (this.data.given ?? []).every((l) => l.isBooster)
          ? $localize`:@@history.boostersGivenTitle:Boosters donnés`
          : $localize`:@@history.given:Cartes données`,
        sign: '−',
        countClass: 'ac-count ac-count--danger',
        lines: this.data.given ?? [],
      },
    ] satisfies HistorySection[]
  ).filter((section) => section.lines.length > 0);

  ngOnInit(): void {
    void this.hydrateUniques();
  }

  protected close(): void {
    this.ref.close();
  }

  protected isUnique(line: HistoryLine): boolean {
    return !line.isBooster && (!!line.isUnique || isUniqueReference(line.reference));
  }

  protected cardOf(line: HistoryLine): Card {
    return this.lineCards()[line.reference] ?? { reference: line.reference, name: line.name };
  }

  protected cardThumbUrl(line: HistoryLine): string {
    return resolveHistoryCardThumbUrl(line.reference, line.imagePath);
  }

  protected boosterThumbUrl(line: HistoryLine): string | null {
    return resolveHistoryBoosterThumbUrl(line.imagePath, (p) => this.bootstrap.siteUrl(p));
  }

  protected markBoosterBroken(ref: string): void {
    this.brokenBoosters.update((prev) => {
      const next = new Set(prev);
      next.add(ref);
      return next;
    });
  }

  protected zoomLabel(line: HistoryLine): string {
    const name = line.name || line.reference;
    return $localize`:@@ui.cardTile.zoom:Agrandir ${name}:name:`;
  }

  protected zoomLine(line: HistoryLine): void {
    if (line.isBooster) return;
    const allCards = this.sections
      .flatMap((s) => s.lines)
      .filter((l) => !l.isBooster)
      .map((l) => this.cardOf(l));
    openCardZoom(this.overlay, {
      card: this.cardOf(line),
      siblings: allCards.length > 1 ? { cards: allCards } : undefined,
    });
  }

  private async hydrateUniques(): Promise<void> {
    const uniques = this.sections
      .flatMap((s) => s.lines)
      .filter((l) => this.isUnique(l))
      .map((l) => this.cardOf(l));
    if (!uniques.length) return;
    try {
      const faces = await firstValueFrom(this.catalog.uniqueFaces(uniques));
      if (this.destroyRef.destroyed || !faces.size) return;
      this.uniqueFaces.update((prev) => {
        const next = { ...prev };
        for (const [ref, full] of faces) {
          next[ref] = mergeUniqueFace(next[ref] ?? { reference: ref }, full);
        }
        return next;
      });
    } catch {
      // Minimal unique card face still renders cleanly.
    }
  }
}
