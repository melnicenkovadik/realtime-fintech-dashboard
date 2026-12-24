import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ProducerService } from './producer/producer.service';
import { StatusBadge } from './status-badge/status-badge';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, StatusBadge],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  // Injected here so the producer starts with the app, whatever page opens first.
  protected readonly producer = inject(ProducerService);
}
