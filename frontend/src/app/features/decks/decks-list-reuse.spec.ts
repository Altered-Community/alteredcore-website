import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, RouterOutlet, provideRouter, RouteReuseStrategy } from '@angular/router';
import { DecksListReuseStrategy, isCardsListUrl, isDecksListUrl } from './decks-list-reuse';

@Component({ selector: 'ac-test-reuse-host', imports: [RouterOutlet], template: '<router-outlet />' })
class Host {}

@Component({ selector: 'ac-test-reuse-list', template: 'list' })
class List {
  marker = '';
}

@Component({ selector: 'ac-test-reuse-deck', template: 'deck' })
class Deck {}

@Component({ selector: 'ac-test-reuse-cards', template: 'cards' })
class Cards {
  marker = '';
}

@Component({ selector: 'ac-test-reuse-card-detail', template: 'card-detail' })
class CardDetail {}

@Component({ selector: 'ac-test-reuse-other', template: 'other' })
class Other {}

describe('isDecksListUrl / isCardsListUrl', () => {
  it('matches only the list', () => {
    expect(isDecksListUrl('/pages/decks')).toBe(true);
    expect(isDecksListUrl('/pages/decks?tab=community')).toBe(true);
    expect(isDecksListUrl('/pages/decks/new')).toBe(false);
    expect(isDecksListUrl('/pages/decks/abc')).toBe(false);
    expect(isDecksListUrl('/pages/decks/abc/edit')).toBe(false);
    expect(isCardsListUrl('/pages/cards')).toBe(true);
    expect(isCardsListUrl('/pages/cards?faction[]=AX')).toBe(true);
    expect(isCardsListUrl('/pages/card?ref=ALT_1')).toBe(false);
  });
});

describe('DecksListReuseStrategy', () => {
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: RouteReuseStrategy, useClass: DecksListReuseStrategy },
        provideRouter([
          { path: '', component: Other },
          { path: 'pages/decks', component: List },
          { path: 'pages/decks/:id', component: Deck },
          { path: 'pages/cards', component: Cards },
          { path: 'pages/card', component: CardDetail },
          { path: 'pages/news', component: Other },
        ]),
      ],
    });
    router = TestBed.inject(Router);
  });

  it('reattaches the same list after opening a deck and coming back', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await router.navigateByUrl('/pages/decks?tab=community');
    fixture.detectChanges();
    const first = fixture.debugElement.query(By.directive(List)).componentInstance as List;
    first.marker = 'kept';

    await router.navigateByUrl('/pages/decks/community-deck');
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(List))).toBeNull();

    await router.navigateByUrl('/pages/decks?tab=community');
    fixture.detectChanges();
    const again = fixture.debugElement.query(By.directive(List)).componentInstance as List;
    expect(again).toBe(first);
    expect(again.marker).toBe('kept');
  });

  it('does not reuse a community list when the URL is Mes decks', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await router.navigateByUrl('/pages/decks?tab=community');
    fixture.detectChanges();
    const first = fixture.debugElement.query(By.directive(List)).componentInstance as List;

    await router.navigateByUrl('/pages/decks/community-deck');
    fixture.detectChanges();
    await router.navigateByUrl('/pages/decks');
    fixture.detectChanges();
    const mine = fixture.debugElement.query(By.directive(List)).componentInstance as List;
    expect(mine).not.toBe(first);
  });

  it('distinguishes contest and aliases tab=public to community, discards on filtered deep link or leaving /pages/decks* (WND-008)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();

    // tab=public shares key with tab=community
    await router.navigateByUrl('/pages/decks?tab=community');
    fixture.detectChanges();
    const community = fixture.debugElement.query(By.directive(List)).componentInstance as List;
    await router.navigateByUrl('/pages/decks/d1');
    fixture.detectChanges();
    await router.navigateByUrl('/pages/decks?tab=public');
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(List)).componentInstance).toBe(community);

    // contest is distinct from mine/default
    await router.navigateByUrl('/pages/decks/d1');
    fixture.detectChanges();
    await router.navigateByUrl('/pages/decks?tab=contest');
    fixture.detectChanges();
    const contest = fixture.debugElement.query(By.directive(List)).componentInstance as List;
    expect(contest).not.toBe(community);
    await router.navigateByUrl('/pages/decks/d1');
    fixture.detectChanges();
    await router.navigateByUrl('/pages/decks?tab=mine');
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(List)).componentInstance).not.toBe(contest);

    // Filtered deep link with different query params discards cached instance instead of clobbering URL
    await router.navigateByUrl('/pages/decks?tab=community');
    fixture.detectChanges();
    const cached = fixture.debugElement.query(By.directive(List)).componentInstance as List;
    await router.navigateByUrl('/pages/decks/d1');
    fixture.detectChanges();
    await router.navigateByUrl('/pages/decks?tab=community&faction=AX');
    fixture.detectChanges();
    const deepLinked = fixture.debugElement.query(By.directive(List)).componentInstance as List;
    expect(deepLinked).not.toBe(cached);

    // Navigating outside /pages/decks* discards detached handle
    await router.navigateByUrl('/pages/news');
    fixture.detectChanges();
    await router.navigateByUrl('/pages/decks?tab=community&faction=AX');
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(List)).componentInstance).not.toBe(deepLinked);
  });

  it('discards the detached list when navigating to the home route with path === "" (NDK-004)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await router.navigateByUrl('/pages/decks?tab=community');
    fixture.detectChanges();
    const first = fixture.debugElement.query(By.directive(List)).componentInstance as List;

    await router.navigateByUrl('/');
    fixture.detectChanges();
    await router.navigateByUrl('/pages/decks?tab=community');
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(List)).componentInstance).not.toBe(first);
  });

  it('reattaches /pages/cards on Back from /pages/card with matching params and discards on new query or leaving cards (FV-3)', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await router.navigateByUrl('/pages/cards?faction[]=AX&rarity[]=UNIQUE');
    fixture.detectChanges();
    const first = fixture.debugElement.query(By.directive(Cards)).componentInstance as Cards;
    first.marker = 'kept-cards';

    // Opening card detail detaches /pages/cards without discarding it.
    await router.navigateByUrl('/pages/card?ref=ALT_CORE_B_AX_04_U_1');
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(Cards))).toBeNull();

    // Returning with identical query params (Back) reattaches the exact instance.
    await router.navigateByUrl('/pages/cards?faction[]=AX&rarity[]=UNIQUE');
    fixture.detectChanges();
    const back = fixture.debugElement.query(By.directive(Cards)).componentInstance as Cards;
    expect(back).toBe(first);
    expect(back.marker).toBe('kept-cards');

    // Navigating from card detail to a different search (e.g. Unique CTA or bare /pages/cards) discards cached instance.
    await router.navigateByUrl('/pages/card?ref=ALT_CORE_B_AX_04_U_1');
    fixture.detectChanges();
    await router.navigateByUrl('/pages/cards?q=Kelon&rarity[]=UNIQUE');
    fixture.detectChanges();
    const fresh = fixture.debugElement.query(By.directive(Cards)).componentInstance as Cards;
    expect(fresh).not.toBe(first);

    // Leaving to /pages/news discards detached /pages/cards.
    await router.navigateByUrl('/pages/news');
    fixture.detectChanges();
    await router.navigateByUrl('/pages/cards?q=Kelon&rarity[]=UNIQUE');
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(Cards)).componentInstance).not.toBe(fresh);
  });
});
