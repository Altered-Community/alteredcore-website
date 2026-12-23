import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../../core/bootstrap/site-bootstrap.service';
import { AdminMediaPicker } from './admin-media-picker';

describe('AdminMediaPicker', () => {
  afterEach(() => resetRuntimeConfigForTests());

  it('rejects protocol-relative and dangerous URLs and prefixes site baseUrl on relative paths', () => {
    setRuntimeConfigForTests({ baseUrl: '/sub' });
    TestBed.configureTestingModule({ imports: [AdminMediaPicker] });
    const fixture: ComponentFixture<AdminMediaPicker> = TestBed.createComponent(AdminMediaPicker);
    const cmp = fixture.componentInstance as unknown as { previewUrl(): string | null };

    fixture.componentRef.setInput('value', '//evil.com/x.png');
    expect(cmp.previewUrl()).toBeNull();

    fixture.componentRef.setInput('value', 'javascript:alert(1)');
    expect(cmp.previewUrl()).toBeNull();

    fixture.componentRef.setInput('value', 'data:image/svg+xml,<svg/>');
    expect(cmp.previewUrl()).toBeNull();

    fixture.componentRef.setInput('value', '/\\evil.com/x.png');
    expect(cmp.previewUrl()).toBeNull();

    fixture.componentRef.setInput('value', '/uploads/news/a.png');
    expect(cmp.previewUrl()).toBe('/sub/uploads/news/a.png');

    fixture.componentRef.setInput('value', 'uploads/news/b.png');
    expect(cmp.previewUrl()).toBe('/sub/uploads/news/b.png');

    fixture.componentRef.setInput('value', 'https://cdn.example/c.png');
    expect(cmp.previewUrl()).toBe('https://cdn.example/c.png');
  });
});
