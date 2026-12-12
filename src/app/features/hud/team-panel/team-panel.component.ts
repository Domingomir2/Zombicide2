import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import type { DangerLevel } from '../../../core/models/game.models';
import type { Survivor } from '../../../core/models/entity.models';
import { GameStateService } from '../../../core/services/game-state.service';
import { SupabaseSyncService } from '../../../core/services/supabase-sync.service';

@Component({
  selector: 'app-team-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './team-panel.component.html',
  styleUrl: './team-panel.component.css',
})
export class TeamPanelComponent {
  readonly state = inject(GameStateService);
  readonly supabaseSync = inject(SupabaseSyncService);
  readonly survivorInspected = output<string>();
  readonly actionSlots = [1, 2, 3, 4, 5, 6];
  readonly takingOverSurvivorId = signal<string | null>(null);
  readonly takeoverError = signal('');

  protected survivorDangerLevel(survivor: Survivor): DangerLevel {
    if (survivor.xp >= 43) return 'RED';
    if (survivor.xp >= 19) return 'ORANGE';
    if (survivor.xp >= 7) return 'YELLOW';
    return 'BLUE';
  }

  protected survivorXpProgress(survivor: Survivor): number {
    const level = this.survivorDangerLevel(survivor);
    if (level === 'RED') return 100;
    const bounds = { BLUE: [0, 7], YELLOW: [7, 19], ORANGE: [19, 43] }[level];
    return Math.min(100, Math.max(0, ((survivor.xp - bounds[0]) / (bounds[1] - bounds[0])) * 100));
  }

  protected survivorExperienceColor(survivor: Survivor): string {
    return {
      BLUE: '#3b82f6',
      YELLOW: '#eab308',
      ORANGE: '#f97316',
      RED: '#ef4444',
    }[this.survivorDangerLevel(survivor)];
  }

  protected survivorXpLabel(survivor: Survivor): string {
    const level = this.survivorDangerLevel(survivor);
    if (level === 'RED') return `${survivor.xp} XP (MÁX)`;
    const next = { BLUE: 7, YELLOW: 19, ORANGE: 43 }[level];
    return `${survivor.xp} / ${next} XP`;
  }

  protected readyActionPips(survivor: Survivor): number {
    return Math.min(
      6,
      this.baseActionPips(survivor) + Math.max(0, this.state.availableFreeActionCount(survivor)),
    );
  }

  protected baseActionPips(survivor: Survivor): number {
    return Math.min(6, Math.max(0, survivor.actionsLeft));
  }

  protected actionPipsLabel(survivor: Survivor): string {
    return `${survivor.actionsLeft} acciones y ${this.state.availableFreeActionCount(survivor)} gratuitas`;
  }

  protected selectSurvivor(survivorId: string): void {
    if (this.state.survivorNeedingLevelUp()) return;
    this.state.activateSurvivor(survivorId);
    this.survivorInspected.emit(survivorId);
  }

  protected turnOrderPosition(survivorId: string): number {
    return this.state.turnOrder().indexOf(survivorId) + 1;
  }

  protected canMoveTurnOrder(survivorId: string, direction: 'UP' | 'DOWN'): boolean {
    const order = this.state.turnOrder();
    const index = order.indexOf(survivorId);
    const neighborId = order[index + (direction === 'UP' ? -1 : 1)];
    const survivor = this.state.survivors().find((candidate) => candidate.id === survivorId);
    const neighbor = this.state.survivors().find((candidate) => candidate.id === neighborId);
    return this.state.phase() === 'PLAYERS' &&
      survivor !== undefined &&
      neighbor !== undefined &&
      this.state.isSurvivorAlive(survivor) &&
      this.state.isSurvivorAlive(neighbor) &&
      survivor.hasEndedTurn !== true &&
      neighbor.hasEndedTurn !== true;
  }

  protected moveTurnOrder(survivorId: string, direction: 'UP' | 'DOWN'): void {
    this.state.moveSurvivorTurnOrder(survivorId, direction);
  }

  protected deferActiveTurn(): void {
    this.state.deferActiveSurvivorTurn();
  }

  protected async takeControl(survivorId: string): Promise<void> {
    this.takeoverError.set('');
    this.takingOverSurvivorId.set(survivorId);
    try {
      await this.supabaseSync.takeoverInactiveSurvivor(survivorId);
    } catch (error) {
      this.takeoverError.set(
        error instanceof Error ? error.message : 'No se pudo tomar el control del superviviente.',
      );
    } finally {
      this.takingOverSurvivorId.set(null);
    }
  }
}
