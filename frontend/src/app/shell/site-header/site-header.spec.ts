import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { initRuntimeBootstrap, resetRuntimeConfigForTests } from '../../core/bootstrap/site-bootstrap.service';
import { AcSiteHeader } from './site-header';

describe('AcSiteHeader navigation links', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();
  });

  function mountNav(nav: unknown[]): HTMLElement {
    const script = document.createElement('script');
    script.id = 'ac-bootstrap';
    script.type = 'application/json';
    script.textContent = JSON.stringify({ baseUrl: '', nav });
    document.body.appendChild(script);
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      imports: [AcSiteHeader],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });

    const fixture = TestBed.createComponent(AcSiteHeader);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('routes isIframe nav items internally to /pages/iframe?nav=<id> without target="_blank"', () => {
    const el = mountNav([
      {
        id: 42,
        label: 'External Tool',
        url: 'https://tool.example.com/en',
        icon: 'globe',
        hideLabel: false,
        isBlank: false,
        isIframe: true,
        isFullwidth: false,
        isSidebarToggle: false,
        isSectionHeader: false,
        isSeparator: false,
      },
      {
        id: 43,
        label: 'Iframe Rewritten',
        url: '/pages/iframe?nav=43',
        icon: 'globe',
        hideLabel: false,
        isBlank: false,
        isIframe: true,
        isFullwidth: false,
        isSidebarToggle: false,
        isSectionHeader: false,
        isSeparator: false,
      },
    ]);

    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.az-nav-list a.nav-link'));
    expect(links.length).toBe(2);
    expect(links[0].getAttribute('href')).toBe('/pages/iframe?nav=42');
    expect(links[0].getAttribute('target')).toBeNull();
    expect(links[1].getAttribute('href')).toBe('/pages/iframe?nav=43');
    expect(links[1].getAttribute('target')).toBeNull();
  });
});
