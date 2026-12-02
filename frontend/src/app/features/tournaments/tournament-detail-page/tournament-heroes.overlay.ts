import { Component, inject } from '@angular/core';
import { AcOverlayRef } from '../../../ui/overlay';
import { donutBackground, type DistributionSegment } from './tournament-stats';

export interface TournamentHeroesOverlayData {
  segments: readonly DistributionSegment[];
}

@Component({
  selector: 'app-tournament-heroes-overlay',
  host: { class: 'ac-overlay-content' },
  templateUrl: './tournament-heroes.overlay.html',
  styleUrl: './tournament-heroes.overlay.scss',
})
export class TournamentHeroesOverlay {
  private readonly ref = inject<AcOverlayRef<void, TournamentHeroesOverlayData>>(AcOverlayRef);
  protected readonly data = this.ref.data;
  protected readonly donutBg = donutBackground(this.data.segments);
}
