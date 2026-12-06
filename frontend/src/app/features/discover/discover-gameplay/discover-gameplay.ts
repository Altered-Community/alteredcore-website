import { DOCUMENT } from '@angular/common';
import { AfterViewInit, Component, DestroyRef, ElementRef, OnDestroy, computed, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcIcon } from '../../../ui/icon';
import {
  GAMEPLAY_PHASES,
  GAMEPLAY_VIDEO_CUES,
  GAMEPLAY_VIDEO_PHASES,
  type DiscoverTexts,
} from '../discover-data';

@Component({
  selector: 'app-discover-gameplay',
  imports: [RouterLink, AcIcon],
  templateUrl: './discover-gameplay.html',
  styleUrl: './discover-gameplay.scss',
})
export class DiscoverGameplay implements AfterViewInit, OnDestroy {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  readonly texts = input.required<DiscoverTexts>();

  private readonly gameplayVideo = viewChild<ElementRef<HTMLVideoElement>>('gameplayVideo');

  protected readonly diffItems = [1, 2, 3, 4, 5, 6] as const;
  protected readonly gameplayPhases = GAMEPLAY_PHASES;
  protected readonly cueNumbers = [1, 2, 3, 4, 5, 6] as const;

  protected readonly activePhase = signal<string | null>(null);
  protected readonly activeCue = signal<number>(-1);
  protected readonly cuesLive = signal(false);

  protected readonly rulesVideoSrc = computed(() => this.bootstrap.siteUrl('/assets/img/discover/day.mp4'));
  protected readonly rulesPosterSrc = computed(() => this.bootstrap.siteUrl('/assets/img/discover/day-poster.jpg'));

  private videoTimer: ReturnType<typeof setTimeout> | undefined;
  private videoCleanup: (() => void) | null = null;

  ngAfterViewInit(): void {
    this.setupGameplayVideo();
  }

  ngOnDestroy(): void {
    this.videoCleanup?.();
    clearTimeout(this.videoTimer);
    this.videoTimer = undefined;
  }

  protected t(key: string): string {
    return this.texts()[key] ?? key;
  }

  protected phaseIconSrc(phaseKey: string): string {
    return `${this.bootstrap.cdnUrl()}/bga/icons/${phaseKey}.png`;
  }

  private prefersReducedMotion(): boolean {
    return !!this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  private setupGameplayVideo(): void {
    const video = this.gameplayVideo()?.nativeElement;
    if (!video) return;
    if (this.prefersReducedMotion()) {
      video.removeAttribute('autoplay');
      video.pause();
      video.controls = false;
      return;
    }

    this.cuesLive.set(true);
    let holding = false;
    const rate = 0.8;
    const holdStart = 1500;
    const holdEnd = 3000;

    const update = () => {
      if (holding) return;
      let cueIdx = -1;
      for (let j = 0; j < GAMEPLAY_VIDEO_CUES.length; j++) {
        if (video.currentTime >= GAMEPLAY_VIDEO_CUES[j]) cueIdx = j;
      }
      this.activeCue.set(cueIdx);

      let phaseKey: string | null = null;
      for (const mk of GAMEPLAY_VIDEO_PHASES) {
        if (video.currentTime >= mk.at) phaseKey = mk.key;
      }
      this.activePhase.set(phaseKey);
    };

    const scheduleVideo = (fn: () => void, ms: number) => {
      clearTimeout(this.videoTimer);
      this.videoTimer = setTimeout(() => {
        this.videoTimer = undefined;
        if (!this.destroyRef.destroyed) fn();
      }, ms);
    };

    const restart = () => {
      holding = true;
      video.currentTime = 0;
      this.activePhase.set(null);
      this.activeCue.set(-1);
      scheduleVideo(() => {
        holding = false;
        update();
        video.playbackRate = rate;
        void video.play()?.catch?.(() => undefined);
      }, holdStart);
    };

    const onEnded = () => {
      scheduleVideo(restart, holdEnd);
    };

    video.muted = true;
    video.playsInline = true;
    video.loop = false;
    video.playbackRate = rate;
    video.addEventListener('timeupdate', update);
    video.addEventListener('ended', onEnded);
    this.videoCleanup = () => {
      video.removeEventListener('timeupdate', update);
      video.removeEventListener('ended', onEnded);
    };
    video.pause();
    restart();
  }
}
