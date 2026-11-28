import { DOCUMENT } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

const STORAGE_KEY = 'bgatester';

@Component({
  selector: 'app-bgatester-page',
  imports: [RouterLink, AcButton, AcIcon],
  templateUrl: './bgatester.page.html',
  styleUrl: './bgatester.page.scss',
})
export class BgatesterPage implements OnInit {
  private readonly doc = inject(DOCUMENT);
  protected readonly active = signal(false);

  ngOnInit(): void {
    try {
      this.active.set(this.doc.defaultView?.localStorage.getItem(STORAGE_KEY) === 'true');
    } catch {
      this.active.set(false);
    }
  }

  protected activate(): void {
    try {
      this.doc.defaultView?.localStorage.setItem(STORAGE_KEY, 'true');
    } catch {
      /* noop */
    }
    this.active.set(true);
  }

  protected deactivate(): void {
    try {
      this.doc.defaultView?.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* noop */
    }
    this.active.set(false);
  }
}
