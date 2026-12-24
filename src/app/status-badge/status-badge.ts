import { Component, computed, inject } from '@angular/core';
import { ProducerService, ProducerStatus } from '../producer/producer.service';

const LABELS: Record<ProducerStatus, string> = {
  starting: 'Starting',
  running: 'Running',
  paused: 'Paused',
  error: 'Error',
};

@Component({
  selector: 'app-status-badge',
  template: `{{ label() }}`,
  host: { class: 'badge', '[attr.data-status]': 'status()' },
})
export class StatusBadge {
  protected readonly status = inject(ProducerService).status;
  protected readonly label = computed(() => LABELS[this.status()]);
}
