import { TestBed } from '@angular/core/testing';
import type { CommunityBuilder } from '../../shared/domain/community-builders.service';
import { AcOverlayRef } from '../../../ui/overlay';
import { CommunityBuildersOverlay } from './community-builders.overlay';

describe('CommunityBuildersOverlay', () => {
  it('renders community builders passed in overlay data', () => {
    const builders: CommunityBuilder[] = [
      { title: 'Ajani Builder', url: 'https://builder.example', description: 'Shared DB deckbuilder', image: null },
    ];
    const ref = new AcOverlayRef<void, CommunityBuilder[]>(builders);
    TestBed.configureTestingModule({
      imports: [CommunityBuildersOverlay],
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(CommunityBuildersOverlay);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Ajani Builder');
    const link = el.querySelector<HTMLAnchorElement>('a[href="https://builder.example"]');
    expect(link).not.toBeNull();
  });
});
