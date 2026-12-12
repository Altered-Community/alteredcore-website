import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, catchError, combineLatest, firstValueFrom, from, of, startWith, switchMap, tap } from 'rxjs';
import { SiteApiService, type SiteProjectsPayload } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayService } from '../../../ui/overlay';
import { SubmitProjectOverlay } from './submit-project.overlay';

@Component({
  selector: 'app-projects-page',
  imports: [AcButton, AcIcon],
  templateUrl: './projects.page.html',
  styleUrl: './projects.page.scss',
})
export class ProjectsPage {
  private readonly api = inject(SiteApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly overlay = inject(AcOverlayService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reload$ = new Subject<void>();
  private submitModalOpen = false;

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly activeCat = signal('');
  protected readonly data = signal<SiteProjectsPayload | null>(null);
  protected readonly submitted = signal(false);

  constructor() {
    combineLatest([this.route.queryParamMap, this.reload$.pipe(startWith(undefined))])
      .pipe(
        tap(([params]) => {
          const cat = (params.get('cat') ?? '').trim();
          this.activeCat.set(cat);
          this.loading.set(true);
          this.error.set(false);
        }),
        switchMap(() =>
          from(this.api.getProjects(this.activeCat())).pipe(
            catchError(() => {
              this.error.set(true);
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        if (res !== null) this.data.set(res);
        this.loading.set(false);
      });
  }

  protected retry(): void {
    this.reload$.next();
  }

  protected selectCat(slug: string): void {
    void this.router.navigate(['/pages/projects'], {
      queryParams: slug ? { cat: slug } : {},
    });
  }

  protected async openSubmitModal(): Promise<void> {
    if (this.submitModalOpen) return;
    this.submitModalOpen = true;
    try {
      const ok = await firstValueFrom(
        this.overlay.open<SubmitProjectOverlay, boolean>(SubmitProjectOverlay, {
          title: $localize`:@@projects.modal.title:Soumettre votre projet`,
          width: 520,
        }).afterClosed,
      );
      if (ok && !this.destroyRef.destroyed) {
        this.submitted.set(true);
      }
    } finally {
      this.submitModalOpen = false;
    }
  }
}
