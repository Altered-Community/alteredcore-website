import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminDashboardResponse, AdminSession } from '../../core/admin.models';
import { AdminSessionService } from '../../core/admin-session.service';
import { AdminDashboardPage } from './dashboard.page';

const MOCK_DASHBOARD: AdminDashboardResponse = {
  canViewDashboard: true,
  counts: {
    totalNews: 42,
    publishedNews: 38,
    newsCategories: 5,
    totalUsers: 1200,
    kcUsers: 1190,
    adminUsers: 3,
  },
  visits: {
    viewsToday: 150,
    views7d: 1240,
    views30d: 5890,
    uniqueToday: 64,
    unique7d: 410,
    unique30d: 1520,
  },
  topPages: [
    { page: 'cards', total: 2100 },
    { page: 'news', total: 1050 },
  ],
  chart: [
    { date: '2026-12-18', label: '18/12', views: 180, uniques: 72 },
    { date: '2026-12-19', label: '19/12', views: 240, uniques: 95 },
  ],
  pending: {
    news: [{ id: 12, title: 'Draft article', category: 'News', createdAt: '2026-12-19T14:20:00Z' }],
    projects: [
      { id: 5, title: 'Deck Tracker', category: 'Tools', submittedBy: 'bob', createdAt: '2026-12-18T10:00:00Z' },
    ],
    builders: [{ id: 3, title: 'AlteredDB', createdAt: '2026-12-17T08:30:00Z' }],
  },
};

describe('AdminDashboardPage', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('renders KPIs, pending review cards, visits strip, pure SVG chart, and top pages', async () => {
    const api = { getDashboard: vi.fn().mockResolvedValue(MOCK_DASHBOARD) };
    TestBed.configureTestingModule({
      imports: [AdminDashboardPage],
      providers: [provideRouter([]), { provide: AdminApiService, useValue: api }],
    });

    const fixture = TestBed.createComponent(AdminDashboardPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(api.getDashboard).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain('42');
    expect(el.textContent).toContain('38');
    expect(el.textContent).toContain('Draft article');
    expect(el.textContent).toContain('Deck Tracker');
    expect(el.textContent).toContain('AlteredDB');
    expect(el.querySelector('svg.dashboard-chart-svg')).not.toBeNull();
    expect(el.querySelectorAll('rect.dashboard-bar-views').length).toBe(2);
    expect(el.querySelectorAll('rect.dashboard-bar-visitors').length).toBe(2);
    expect(el.querySelector('canvas')).toBeNull();
    expect(el.querySelectorAll('.dashboard-top-page').length).toBe(2);
    expect(el.querySelector('a[href="/admin/projects?status=pending"]')).not.toBeNull();
  });

  it('shows welcome message when user lacks dashboard access and has no pending items', async () => {
    const emptyRes: AdminDashboardResponse = {
      canViewDashboard: false,
      counts: { totalNews: 0, publishedNews: 0, newsCategories: 0, totalUsers: 0, kcUsers: 0, adminUsers: 0 },
      visits: { viewsToday: 0, views7d: 0, views30d: 0, uniqueToday: 0, unique7d: 0, unique30d: 0 },
      topPages: [],
      chart: [],
      pending: { news: [], projects: [], builders: [] },
    };
    const api = { getDashboard: vi.fn().mockResolvedValue(emptyRes) };
    TestBed.configureTestingModule({
      imports: [AdminDashboardPage],
      providers: [provideRouter([]), { provide: AdminApiService, useValue: api }],
    });

    const fixture = TestBed.createComponent(AdminDashboardPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.dashboard-welcome')).not.toBeNull();
    expect(el.querySelector('svg.dashboard-chart-svg')).toBeNull();
  });

  it('reloads dashboard data whenever active preview group changes', async () => {
    const api = { getDashboard: vi.fn().mockResolvedValue(MOCK_DASHBOARD) };
    const preview = signal<AdminSession['preview'] | null>({
      enabled: true,
      activeGroupId: null,
      activeGroupName: null,
      groups: [{ id: 2, name: 'Rédacteur', color: '#3b82f6', icon: 'pencil' }],
    });
    TestBed.configureTestingModule({
      imports: [AdminDashboardPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: { preview } },
      ],
    });

    const fixture = TestBed.createComponent(AdminDashboardPage);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(api.getDashboard).toHaveBeenCalledTimes(1);

    preview.set({
      enabled: true,
      activeGroupId: 2,
      activeGroupName: 'Rédacteur',
      groups: [{ id: 2, name: 'Rédacteur', color: '#3b82f6', icon: 'pencil' }],
    });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(api.getDashboard).toHaveBeenCalledTimes(2);
  });
});
