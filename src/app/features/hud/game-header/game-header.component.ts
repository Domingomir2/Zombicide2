import { ChangeDetectionStrategy, Component, computed, effect, inject, output, signal } from '@angular/core';
import { SupabaseSyncService } from '../../../core/services/supabase-sync.service';
import { GameStateService } from '../../../core/services/game-state.service';
import type { DangerLevel } from '../../../core/models/game.models';

@Component({
  selector: 'app-game-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './game-header.component.html',
  styleUrl: './game-header.component.css',
})
export class GameHeaderComponent {
  readonly state = inject(GameStateService);
  readonly supabaseSync = inject(SupabaseSyncService);
  readonly turnNotice = signal('');
  readonly takeoverError = signal('');
  readonly takingOver = signal(false);
  readonly leavingObserver = signal(false);
  readonly leaveObserverError = signal('');
  readonly lobbyRequested = output<void>();
  readonly missionRequested = output<void>();
  protected readonly isAdminSpectator = computed(() =>
    this.supabaseSync.isSuperAdmin() &&
    this.supabaseSync.isInSession() &&
    this.state.controlledSurvivorIds().length === 0,
  );
  protected readonly isCountdownUrgent = computed(() => {
    const remaining = this.state.countdownTurnRemaining();
    return remaining !== null && remaining <= 2;
  });
  protected readonly objectiveProgress = computed(() => {
    const mission = this.state.mission();
    if (!mission) return null;
    const initialZones = mission.zones ?? this.state.zones();
    const requiredObjectives = initialZones.filter((zone) =>
      (zone.hasObjective || zone.objectiveConfig !== undefined) &&
      zone.objectiveConfig?.countsTowardVictory !== false,
    );
    const currentZones = new Map(this.state.zones().map((zone) => [zone.id, zone]));
    const activeStations = this.state.activeStations();
    const completedObjectives = requiredObjectives.filter((zone) =>
      zone.objectiveConfig?.isFixedStation === true
        ? activeStations[zone.id] === true
        : currentZones.get(zone.id)?.hasObjective === false,
    ).length;
    return {
      totalObjectives: requiredObjectives.length,
      completedObjectives,
    };
  });
  protected readonly isExitReady = computed(() => {
    const progress = this.objectiveProgress();
    return progress !== null &&
      progress.completedObjectives === progress.totalObjectives &&
      this.state.isExitUnlocked();
  });
  private lastActiveSurvivorId = this.state.activeSurvivorId();

  constructor() {
    effect((onCleanup) => {
      const phase = this.state.phase();
      const isInSession = this.supabaseSync.isInSession();
      const activeSurvivorId = this.state.activeSurvivorId();
      if (phase !== 'PLAYERS' || !isInSession) {
        this.lastActiveSurvivorId = activeSurvivorId;
        this.turnNotice.set('');
        return;
      }
      if (activeSurvivorId === this.lastActiveSurvivorId) return;

      const previousSurvivorId = this.lastActiveSurvivorId;
      this.lastActiveSurvivorId = activeSurvivorId;
      const previousSurvivor = this.state.survivors().find(
        (survivor) => survivor.id === previousSurvivorId,
      );
      const activeSurvivor = this.state.survivors().find(
        (survivor) => survivor.id === activeSurvivorId,
      );
      const previousTurnWasDeferred = previousSurvivor &&
        this.state.combatLog().at(-1)?.message ===
          `${previousSurvivor.name} pospone su activación.`;
      if (
        (!previousSurvivor?.hasEndedTurn && !previousTurnWasDeferred) ||
        !activeSurvivor
      ) {
        this.turnNotice.set('');
        return;
      }

      if (!this.state.canControlSurvivor(activeSurvivorId)) {
        this.turnNotice.set('');
        return;
      }

      this.turnNotice.set(`¡Tu turno con ${activeSurvivor.name}!`);
      const timeout = setTimeout(() => this.turnNotice.set(''), 3500);
      onCleanup(() => clearTimeout(timeout));
    });
  }

  protected isWaitingForPlayer(): boolean {
    return this.supabaseSync.isInSession() && !this.state.canControlActiveSurvivor();
  }

  protected openLobbyToClaimSurvivor(): void {
    this.lobbyRequested.emit();
  }

  protected async leaveObserver(): Promise<void> {
    if (this.leavingObserver()) return;

    this.leavingObserver.set(true);
    this.leaveObserverError.set('');
    try {
      await this.supabaseSync.leaveGame();
      this.lobbyRequested.emit();
    } catch (error) {
      this.leaveObserverError.set(
        error instanceof Error ? error.message : 'No se pudo salir del modo espectador.',
      );
    } finally {
      this.leavingObserver.set(false);
    }
  }

  protected waitingTurnMessage(): string {
    const playerName =
      this.state.playerNameForSurvivor(this.state.activeSurvivorId()) ?? 'Jugador sin asignar';
    return `Turno de ${playerName} (${this.state.activeSurvivor().name}) — Esperando...`;
  }

  protected async takeControl(survivorId: string): Promise<void> {
    this.takeoverError.set('');
    this.takingOver.set(true);
    try {
      await this.supabaseSync.takeoverInactiveSurvivor(survivorId);
    } catch (error) {
      this.takeoverError.set(
        error instanceof Error ? error.message : 'No se pudo tomar el control del superviviente.',
      );
    } finally {
      this.takingOver.set(false);
    }
  }

  protected dangerLabel(level: DangerLevel): string {
    return { BLUE: 'Azul', YELLOW: 'Amarillo', ORANGE: 'Naranja', RED: 'Rojo' }[level];
  }
}
