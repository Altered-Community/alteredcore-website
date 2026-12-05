import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { CommunityBuildersService } from '../../shared/domain/community-builders.service';
import { setBgaTesterEnabled } from '../../shared/domain/formats';
import { DecksPage } from './decks.page';

describe('DecksPage reactive BGA tester formats', () => {
  beforeEach(() => {
    localStorage.clear();
    setBgaTesterEnabled(false);
  });

  afterEach(() => {
    setBgaTesterEnabled(false);
  });

  it('updates format filter options reactively when setBgaTesterEnabled toggles without remounting', async () => {
    TestBed.configureTestingModule({
      imports: [DecksPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'pages/decks', component: DecksPage }]),
        { provide: CommunityBuildersService, useValue: { list: () => of([]) } },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/pages/decks?tab=mine');
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DecksPage);
    fixture.detectChanges();

    const formatValues = () =>
      (fixture.componentInstance as unknown as { formats: (() => { value: string }[]) | { value: string }[] }).formats;
    const readValues = () => {
      const f = formatValues();
      return (typeof f === 'function' ? f() : f).map((o) => o.value);
    };

    expect(readValues()).not.toContain('test');

    setBgaTesterEnabled(true);
    fixture.detectChanges();
    expect(readValues()).toContain('test');

    setBgaTesterEnabled(false);
    fixture.detectChanges();
    expect(readValues()).not.toContain('test');

    http.match(() => true).forEach((r) => r.flush([]));
    fixture.destroy();
  });
});
