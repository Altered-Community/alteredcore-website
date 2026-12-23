import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthSession } from '../../../core/host/auth-session';
import { AuthService } from '../../../core/auth/auth.service';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { CardSearchStore } from '../../search/card-search.store';
import { CardsPage } from './cards.page';

describe('CardsPage', () => {
  beforeEach(() => {
    setRuntimeConfigForTests({
      baseUrl: '',
      services: { cdn: 'https://cdn.test' },
      flags: {},
    });
    TestBed.configureTestingModule({
      imports: [CardsPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthSession, useExisting: AuthService },
      ],
    });
  });

  afterEach(() => {
    resetRuntimeConfigForTests();
  });

  it('renders the card search browser with a component-scoped CardSearchStore', () => {
    const fixture = TestBed.createComponent(CardsPage);
    expect(fixture.debugElement.injector.get(CardSearchStore)).toBeTruthy();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-card-search')).toBeTruthy();
  });
});
