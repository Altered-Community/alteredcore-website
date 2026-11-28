import { HttpClient, HttpParams } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';

export interface SiteNewsItem {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  dateFormatted: string;
  dateIso: string;
  isPinned: boolean;
  isRss: boolean;
  rssLink: string | null;
  url: string;
  imageUrl: string | null;
  youtubeEmbedUrl: string | null;
  categoryId: number | null;
  categoryName: string;
  sourceName: string;
}

export interface SiteNewsCategory {
  id: number;
  name: string;
}

export interface SiteHomePayload {
  banner: {
    title: string;
    subtitle: string;
    btnLabel: string;
    btnUrl: string;
    bgImageUrl: string | null;
  };
  announcement: {
    color: string;
    icon: string;
    title: string;
    text: string;
    linkUrl: string;
    linkLabel: string;
    linkTarget: string;
  } | null;
  shop: {
    imageUrl: string;
    url: string;
  };
  news: SiteNewsItem[];
  perRow: number;
  contentHtml: string;
  showNewsletter: boolean;
  hasAccountEmail: boolean;
}

export interface SiteNewsListPayload {
  items: SiteNewsItem[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  perRow: number;
  categories: SiteNewsCategory[];
}

export interface SiteNewsDetailPayload {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  contentHtml: string;
  imageUrl: string | null;
  youtubeEmbedUrl: string | null;
  dateFormatted: string;
  dateIso: string;
  categoryId: number | null;
  categoryName: string;
  siteName: string;
  authors: string;
  translators: string;
}

export interface SiteProjectCategory {
  id: number;
  slug: string;
  name: string;
}

export interface SiteProjectItem {
  id: number;
  title: string;
  description: string;
  url: string;
  imageUrl: string | null;
  submittedBy: string;
  categoryName: string;
  categorySlug: string;
}

export interface SiteProjectsPayload {
  categories: SiteProjectCategory[];
  activeCat: string;
  projects: SiteProjectItem[];
}

export interface SitePagePayload {
  type: 'content' | 'privacy' | 'iframe';
  slug?: string;
  navId?: number;
  title: string;
  contentHtml?: string;
  iframeUrl?: string;
  isFullwidth?: boolean;
}

export interface SiteDiscoverPayload {
  metaTitle: string;
  metaDescription: string;
  headerTitle: string;
  toc: {
    label: string;
    toggle: string;
    rules: string;
    faq: string;
    bgaLink: string;
    bga: string;
    discord: string;
    donate: string;
    external: string;
  };
  sections: {
    id: string;
    title: string;
    asideHtml: string;
    asideClass: string;
    bodyHtml: string;
    afterHtml: string;
  }[];
}

export interface SiteAccountPayload {
  username: string;
  emailMasked: string;
  accountType: 'keycloak' | 'local_admin' | 'local_user';
  hasKcSub: boolean;
  kcSub: string | null;
  kcAccountUrl: string | null;
  memberSince: string;
  langPref: string;
  newsletter: {
    enabled: boolean;
    unavailable: boolean;
    blocklisted: boolean;
    subscribed: boolean;
    emailMasked: string;
  };
}

export interface SiteFeedbackStatusPayload {
  isRateLimited: boolean;
  waitSecondsLeft: number;
  githubRepo: string;
}

@Service()
export class SiteApiService {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);

  getHome(): Promise<SiteHomePayload> {
    return firstValueFrom(this.http.get<SiteHomePayload>(this.bootstrap.siteUrl('/api/v1/site/home')));
  }

  getNews(params: { cat?: number | null; page?: number; q?: string }): Promise<SiteNewsListPayload> {
    let hp = new HttpParams();
    if (params.cat) hp = hp.set('cat', String(params.cat));
    if (params.page && params.page > 1) hp = hp.set('page', String(params.page));
    if (params.q) hp = hp.set('q', params.q);
    return firstValueFrom(this.http.get<SiteNewsListPayload>(this.bootstrap.siteUrl('/api/v1/site/news'), { params: hp }));
  }

  getNewsDetail(params: { slug?: string; id?: number; preview?: boolean }): Promise<SiteNewsDetailPayload> {
    let hp = new HttpParams();
    if (params.slug) hp = hp.set('slug', params.slug);
    if (params.id) hp = hp.set('id', String(params.id));
    if (params.preview) hp = hp.set('preview', '1');
    return firstValueFrom(this.http.get<SiteNewsDetailPayload>(this.bootstrap.siteUrl('/api/v1/site/news-detail'), { params: hp }));
  }

  getProjects(cat = ''): Promise<SiteProjectsPayload> {
    let hp = new HttpParams();
    if (cat) hp = hp.set('cat', cat);
    return firstValueFrom(this.http.get<SiteProjectsPayload>(this.bootstrap.siteUrl('/api/v1/site/projects'), { params: hp }));
  }

  submitProject(body: { title: string; url: string; description: string; contact: string; screenshot: string }): Promise<{ ok: boolean; error?: string }> {
    return firstValueFrom(this.http.post<{ ok: boolean; error?: string }>(this.bootstrap.siteUrl('/api/v1/site/projects'), body));
  }

  getPage(params: { slug?: string; nav?: number }): Promise<SitePagePayload> {
    let hp = new HttpParams();
    if (params.slug) hp = hp.set('slug', params.slug);
    if (params.nav) hp = hp.set('nav', String(params.nav));
    return firstValueFrom(this.http.get<SitePagePayload>(this.bootstrap.siteUrl('/api/v1/site/page'), { params: hp }));
  }

  getDiscover(): Promise<SiteDiscoverPayload> {
    return firstValueFrom(this.http.get<SiteDiscoverPayload>(this.bootstrap.siteUrl('/api/v1/site/discover')));
  }

  getAccount(plus = false): Promise<SiteAccountPayload> {
    const hp = plus ? new HttpParams().set('plus', '1') : undefined;
    return firstValueFrom(this.http.get<SiteAccountPayload>(this.bootstrap.siteUrl('/api/v1/site/account'), { params: hp }));
  }

  savePreferences(langPref: string): Promise<{ ok: boolean; langPref: string; lang: string; uiLang: string }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean; langPref: string; lang: string; uiLang: string }>(this.bootstrap.siteUrl('/api/v1/site/account'), {
        action: 'save_preferences',
        lang_pref: langPref,
      }),
    );
  }

  toggleNewsletterAccount(subscribe: boolean): Promise<{ ok: boolean; subscribed: boolean; error?: string }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean; subscribed: boolean; error?: string }>(this.bootstrap.siteUrl('/api/v1/site/account'), {
        action: subscribe ? 'newsletter_subscribe' : 'newsletter_unsubscribe',
      }),
    );
  }

  deleteAccount(): Promise<{ ok: boolean }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean }>(this.bootstrap.siteUrl('/api/v1/site/account'), {
        action: 'delete_account',
      }),
    );
  }

  subscribeNewsletter(email: string, useAccount = false): Promise<{ ok: boolean; status: string; message?: string; error?: string }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean; status: string; message?: string; error?: string }>(this.bootstrap.siteUrl('/api/v1/site/newsletter'), {
        email,
        useAccount,
      }),
    );
  }

  getFeedbackStatus(): Promise<SiteFeedbackStatusPayload> {
    return firstValueFrom(this.http.get<SiteFeedbackStatusPayload>(this.bootstrap.siteUrl('/api/v1/site/feedback')));
  }

  submitFeedback(body: {
    type: string;
    service: string;
    title: string;
    description: string;
    link: string;
  }): Promise<{ ok: boolean; issueUrl?: string; error?: string; waitSecondsLeft?: number }> {
    return firstValueFrom(
      this.http.post<{ ok: boolean; issueUrl?: string; error?: string; waitSecondsLeft?: number }>(
        this.bootstrap.siteUrl('/api/v1/site/feedback'),
        body,
      ),
    );
  }
}
