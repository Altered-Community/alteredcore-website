import { Component } from '@angular/core';
import { AcSiteShell } from './shell/site-shell/site-shell';

@Component({
  selector: 'ac-root',
  imports: [AcSiteShell],
  templateUrl: './app.html',
})
export class App {}
