import { Service, signal, type Signal } from '@angular/core';

/** The user's session, as the decks and the cards need it (a guest by default, in unit tests). */
@Service({ factory: () => new GuestSession() })
export abstract class AuthSession {
  abstract readonly isLoggedIn: Signal<boolean>;
  abstract readonly username: Signal<string | null>;
  abstract login(returnTo?: string, action?: 'login' | 'register'): void;
}

class GuestSession extends AuthSession {
  readonly isLoggedIn = signal(false).asReadonly();
  readonly username = signal<string | null>(null).asReadonly();
  login(): void {
    void 0;
  }
}
