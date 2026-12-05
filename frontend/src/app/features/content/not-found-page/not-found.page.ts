import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AcButton } from '../../../ui/buttons';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink, AcButton],
  templateUrl: './not-found.page.html',
  styleUrl: './not-found.page.scss',
})
export class NotFoundPage {}
