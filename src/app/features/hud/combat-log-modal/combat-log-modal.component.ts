import { Component, computed, inject, input, output, signal } from '@angular/core';
import { GameStateService } from '../../../core/services/game-state.service';

@Component({
  selector: 'app-combat-log-modal',
  standalone: true,
  templateUrl: './combat-log-modal.component.html',
  styleUrl: './combat-log-modal.component.css',
})
export class CombatLogModalComponent {
  readonly open = input(false);
  readonly closed = output<void>();
  protected readonly state = inject(GameStateService);
  protected readonly filter = signal('');
  protected readonly visibleEntryIds = computed(() => {
    const query = this.filter().trim().toLocaleLowerCase();
    return new Set(
      this.state.combatLog()
        .filter((entry) =>
          !query ||
          `${entry.message} T${entry.turn} turno ${entry.turn}`
            .toLocaleLowerCase()
            .includes(query),
        )
        .map((entry) => entry.id),
    );
  });

  protected updateFilter(event: Event): void {
    const inputElement = event.currentTarget;
    if (inputElement instanceof HTMLInputElement) {
      this.filter.set(inputElement.value);
    }
  }

  protected close(): void {
    this.filter.set('');
    this.closed.emit();
  }
}
