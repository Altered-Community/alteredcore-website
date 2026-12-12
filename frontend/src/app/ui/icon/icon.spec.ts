import { TestBed } from '@angular/core/testing';
import { AcIcon, resolveIcon, resolveIconName } from './icon';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';

describe('resolveIcon & AcIcon', () => {
  it('resolves Lucide names, FA class lists, sprite icons, and Altered glyphs', () => {
    expect(resolveIcon('house')).toEqual({ kind: 'inline', name: 'house', spin: false });
    expect(resolveIcon('fa-solid fa-house me-1')).toEqual({ kind: 'inline', name: 'house', spin: false });
    expect(resolveIcon('fa-solid fa-xmark')).toEqual({ kind: 'inline', name: 'x', spin: false });
    expect(resolveIcon('fa-solid fa-spinner fa-spin')).toEqual({ kind: 'inline', name: 'loader-circle', spin: true });
    expect(resolveIcon('key')).toEqual({ kind: 'sprite', name: 'key', spin: false });
    expect(resolveIcon('fak fa-collection')).toEqual({ kind: 'glyph', classes: 'fak fa-collection' });
    expect(resolveIcon('fa-kit fa-bga')).toEqual({ kind: 'glyph', classes: 'fa-kit fa-bga' });
    expect(resolveIcon('')).toBeNull();
    expect(resolveIcon('"><script>')).toBeNull();
    expect(resolveIcon('constructor')).toBeNull();
    expect(resolveIcon('toString')).toBeNull();
    expect(resolveIcon('__proto__')).toBeNull();
    expect(resolveIcon('fa-toString')).toBeNull();
    expect(resolveIcon('fa-solid fa-constructor')).toBeNull();
    expect(resolveIconName('fa-solid fa-magnifying-glass')).toBe('search');
    expect(resolveIconName('fak fa-collection')).toBeNull();
  });

  it('renders inline SVG, sprite <use>, and Altered glyph <i> elements', () => {
    TestBed.configureTestingModule({
      imports: [AcIcon],
      providers: [
        {
          provide: SiteBootstrapService,
          useValue: { baseUrl: () => '/sub' },
        },
      ],
    });

    const fixture = TestBed.createComponent(AcIcon);
    fixture.componentRef.setInput('name', 'fak fa-collection');
    fixture.componentRef.setInput('size', 18);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const glyph = host.querySelector('i.fak.fa-collection') as HTMLElement | null;
    expect(glyph).toBeTruthy();
    expect(glyph?.style.fontSize).toBe('18px');

    fixture.componentRef.setInput('name', 'key');
    fixture.detectChanges();
    const useEl = host.querySelector('svg.ac-icon use');
    expect(useEl?.getAttribute('href')).toBe('/sub/design-system/icons/sprite.svg#key');

    fixture.componentRef.setInput('name', 'no-such-script"');
    fixture.detectChanges();
    expect(host.children.length).toBe(0);

    fixture.componentRef.setInput('name', 'constructor');
    fixture.detectChanges();
    expect(host.children.length).toBe(0);

    fixture.componentRef.setInput('name', 'fak fa-collection');
    fixture.componentRef.setInput('size', Number.NaN);
    fixture.detectChanges();
    expect((host.querySelector('i.fak.fa-collection') as HTMLElement | null)?.style.fontSize).toBe('16px');

    fixture.componentRef.setInput('name', 'loader-circle');
    fixture.componentRef.setInput('size', 16);
    fixture.componentRef.setInput('strokeWidth', Number.POSITIVE_INFINITY);
    fixture.componentRef.setInput('spin', true);
    fixture.detectChanges();
    const spinSvg = host.querySelector('svg.ac-icon.ac-icon--spin') as SVGElement | null;
    expect(spinSvg).toBeTruthy();
    expect(spinSvg?.style.getPropertyValue('--ac-icon-stroke')).toBe('2px');

    fixture.componentRef.setInput('spin', false);
    fixture.detectChanges();
    expect(host.querySelector('svg.ac-icon.ac-icon--spin')).toBeNull();
  });

  it('rejects backslash and protocol-relative baseUrl values in sprite hrefs (NUB-002)', () => {
    for (const badBase of ['/\\evil.com', '//evil.com', 'javascript:alert(1)']) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [AcIcon],
        providers: [{ provide: SiteBootstrapService, useValue: { baseUrl: () => badBase } }],
      });
      const fixture = TestBed.createComponent(AcIcon);
      fixture.componentRef.setInput('name', 'key');
      fixture.detectChanges();
      const useEl = (fixture.nativeElement as HTMLElement).querySelector('svg.ac-icon use');
      expect(useEl?.getAttribute('href')).toBe('/design-system/icons/sprite.svg#key');
    }
  });
});
