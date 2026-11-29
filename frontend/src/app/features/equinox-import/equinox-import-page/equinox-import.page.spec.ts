import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { EquinoxImportPage } from './equinox-import.page';

describe('EquinoxImportPage', () => {
  it('hosts the shared EquinoxImport module inside the page shell', () => {
    TestBed.configureTestingModule({
      imports: [EquinoxImportPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const fixture = TestBed.createComponent(EquinoxImportPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-equinox-import')).toBeTruthy();
    expect(el.querySelector('ac-file-input')).toBeTruthy();
  });
});
