import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { initRuntimeBootstrap, resetRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { BGA_TESTER_KEY, bgaTesterEnabled, setBgaTesterEnabled, visibleFormats } from '../../shared/domain/formats';
import { BgatesterPage } from './bgatester.page';

describe('BgatesterPage', () => {
  beforeEach(() => {
    setBgaTesterEnabled(false);
    const script = document.createElement('script');
    script.id = 'ac-bootstrap';
    script.type = 'application/json';
    script.textContent = JSON.stringify({ baseUrl: '' });
    document.body.appendChild(script);
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      imports: [BgatesterPage],
      providers: [provideRouter([]), { provide: DOCUMENT, useValue: document }],
    });
  });

  afterEach(() => {
    setBgaTesterEnabled(false);
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();
  });

  it('toggles shared bgaTesterEnabled signal, localStorage flag, and visibleFormats() test format', () => {
    const fixture = TestBed.createComponent(BgatesterPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(bgaTesterEnabled()).toBe(false);
    expect(visibleFormats().some((f) => f.value === 'test')).toBe(false);

    // Activate
    const activateBtn = el.querySelector<HTMLButtonElement>('button')!;
    activateBtn.click();
    fixture.detectChanges();

    expect(bgaTesterEnabled()).toBe(true);
    expect(localStorage.getItem(BGA_TESTER_KEY)).toBe('true');
    expect(visibleFormats().some((f) => f.value === 'test')).toBe(true);

    // Deactivate
    const deactivateBtn = el.querySelector<HTMLButtonElement>('button')!;
    deactivateBtn.click();
    fixture.detectChanges();

    expect(bgaTesterEnabled()).toBe(false);
    expect(localStorage.getItem(BGA_TESTER_KEY)).toBeNull();
    expect(visibleFormats().some((f) => f.value === 'test')).toBe(false);
  });
});
