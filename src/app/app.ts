import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ProducerService, STATUS_LABELS } from './producer/producer.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  // Injected here so the producer starts with the app, whatever page opens first.
  protected readonly producer = inject(ProducerService);
  protected readonly statusLabel = computed(() => STATUS_LABELS[this.producer.status()]);

  protected retry(): void {
    this.producer.apply(this.producer.settings());
  }
}
