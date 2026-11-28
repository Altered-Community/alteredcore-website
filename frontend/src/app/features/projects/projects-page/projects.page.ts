import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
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

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly activeCat = signal('');
  protected readonly data = signal<SiteProjectsPayload | null>(null);
  protected readonly submitted = signal(false);

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const cat = (params.get('cat') ?? '').trim();
      this.activeCat.set(cat);
      void this.load(cat);
    });
  }

  protected async load(cat = this.activeCat()): Promise<void> {
    this.loading.set(true);
    this.error.set(false);
    try {
      this.data.set(await this.api.getProjects(cat));
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  protected selectCat(slug: string): void {
    void this.router.navigate(['/pages/projects'], {
      queryParams: slug ? { cat: slug } : {},
    });
  }

  protected async openSubmitModal(): Promise<void> {
    const ok = await firstValueFrom(
      this.overlay.open<SubmitProjectOverlay, boolean>(SubmitProjectOverlay, {
        title: $localize`:@@projects.modal.title:Soumettre votre projet`,
        width: 520,
      }).afterClosed,
    );
    if (ok) {
      this.submitted.set(true);
    }
  }
}
