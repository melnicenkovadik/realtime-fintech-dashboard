import { Component, computed, inject } from '@angular/core';
import { ProducerService, STATUS_LABELS } from '../producer/producer.service';
import { updatesPerSecond } from '../producer/settings';
import { formatImbalance, formatPrice, formatQuantity } from './format';

@Component({
  selector: 'app-dashboard-page',
  templateUrl: './dashboard-page.html',
  styleUrl: './dashboard-page.css',
})
export class DashboardPage {
  protected readonly producer = inject(ProducerService);

  protected readonly statusLabel = computed(() => STATUS_LABELS[this.producer.status()]);
  protected readonly isPaused = computed(() => this.producer.status() === 'paused');
  protected readonly canToggle = computed(() => {
    const status = this.producer.status();
    return status === 'running' || status === 'paused';
  });
  protected readonly nominalRate = computed(() => updatesPerSecond(this.producer.settings()));

  protected readonly formatPrice = formatPrice;
  protected readonly formatQuantity = formatQuantity;
  protected readonly formatImbalance = formatImbalance;

  protected togglePause(): void {
    if (this.isPaused()) this.producer.resume();
    else this.producer.pause();
  }

  protected retry(): void {
    this.producer.apply(this.producer.settings());
  }
}
