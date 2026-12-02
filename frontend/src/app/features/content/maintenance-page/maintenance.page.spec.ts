import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { MaintenancePage } from './maintenance.page';

describe('MaintenancePage', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
  });

  it('renders custom maintenanceTitle and maintenanceText from bootstrap flags', () => {
    const setTitle = vi.fn();
    setRuntimeConfigForTests({
      siteName: 'AlteredCore',
      flags: {
        maintenanceEnabled: true,
        maintenanceTitle: 'Mise à jour planifiée',
        maintenanceText: 'Retour à 22h.\nMerci de votre patience.',
      },
    });

    TestBed.configureTestingModule({
      imports: [MaintenancePage],
      providers: [{ provide: PageTitle, useValue: { set: setTitle } }],
    });

    const fixture = TestBed.createComponent(MaintenancePage);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Mise à jour planifiée');
    expect(el.querySelector('.maintenance-text')?.textContent).toBe('Retour à 22h.\nMerci de votre patience.');
    expect(setTitle).toHaveBeenCalledWith('Mise à jour planifiée');
  });

  it('falls back to default i18n title and text when bootstrap maintenance strings are empty', () => {
    const setTitle = vi.fn();
    setRuntimeConfigForTests({
      siteName: 'AlteredCore',
      flags: {
        maintenanceEnabled: true,
        maintenanceTitle: '',
        maintenanceText: '',
      },
    });

    TestBed.configureTestingModule({
      imports: [MaintenancePage],
      providers: [{ provide: PageTitle, useValue: { set: setTitle } }],
    });

    const fixture = TestBed.createComponent(MaintenancePage);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Maintenance en cours');
    expect(el.querySelector('.maintenance-text')?.textContent).toContain('momentanément indisponible');
    expect(setTitle).not.toHaveBeenCalled();
  });
});
