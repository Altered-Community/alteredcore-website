import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../core/bootstrap/site-bootstrap.service';
import { AcSiteFooter } from './site-footer';

describe('AcSiteFooter', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
  });

  it('renders semantic h2 column headings, omits dangling dash when rights is empty, and guards external links', () => {
    setRuntimeConfigForTests({
      siteName: 'AlteredCore',
      footer: {
        rights: '',
        columns: [
          {
            title: 'Ressources',
            content: '',
            links: [
              { id: 1, column: 1, label: 'Cartes', url: '/pages/cards', icon: '' },
              { id: 2, column: 1, label: 'Altered', url: 'https://www.altered.gg', icon: '' },
            ],
          },
          { title: '', content: '', links: [] },
          { title: '', content: '', links: [] },
          { title: '', content: '', links: [] },
        ],
      },
    });
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AcSiteFooter);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const h2 = el.querySelector('h2.footer-col-title');
    expect(h2?.textContent?.trim()).toBe('Ressources');
    expect(el.querySelector('.footer-bottom')?.textContent).not.toContain('—');
    const ext = el.querySelector<HTMLAnchorElement>('a[href="https://www.altered.gg"]');
    expect(ext?.getAttribute('target')).toBe('_blank');
    expect(ext?.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
