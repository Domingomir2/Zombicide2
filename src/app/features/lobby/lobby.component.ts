import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, output, signal } from '@angular/core';
import type { Survivor } from '../../core/models/entity.models';
import type { Mission } from '../../core/models/game.models';
import { GameStateService } from '../../core/services/game-state.service';
import { NeonSyncService } from '../../core/services/neon-sync.service';

@Component({
  selector: 'app-lobby',
  standalone: true,
  templateUrl: './lobby.component.html',
  styleUrl: './lobby.component.css',
})
export class LobbyComponent implements OnInit {
  protected readonly state = inject(GameStateService);
  protected readonly sync = inject(NeonSyncService);
  private readonly http = inject(HttpClient);
  protected readonly playerName = signal('');
  protected readonly missions = signal<Mission[]>([]);
  protected readonly selectedMissionId = signal('sector-4');
  protected readonly roomCodeInput = signal('');
  protected readonly busy = signal(false);
  protected readonly errorMessage = signal('');
  readonly enteredBoard = output<void>();

  ngOnInit(): void {
    void this.restoreRoom();
    this.http.get<Mission[]>('missions.json').subscribe({
      next: (missions) => {
        this.missions.set(missions);
        if (missions.length > 0) this.selectedMissionId.set(missions[0].id);
      },
      error: () => this.missions.set([this.defaultMission]),
    });
  }

  protected updatePlayerName(event: Event): void {
    this.playerName.set((event.target as HTMLInputElement).value);
  }

  protected updateRoomCode(event: Event): void {
    this.roomCodeInput.set((event.target as HTMLInputElement).value.toUpperCase());
  }

  protected updateMission(event: Event): void {
    this.selectedMissionId.set((event.target as HTMLSelectElement).value);
  }

  protected async toggleSurvivor(survivorId: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      if (this.isSurvivorControlledByMe(survivorId)) {
        await this.sync.claimSurvivor(survivorId, false);
      } else {
        await this.sync.assignSurvivor(survivorId);
      }
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected survivorOwner(survivor: Survivor): string {
    return this.sync.players().find((player) =>
      player.controlledSurvivorIds.includes(survivor.id),
    )?.playerName ?? 'Sin asignar';
  }

  protected isSurvivorControlledByMe(survivorId: string): boolean {
    const playerId = this.sync.playerId();
    return playerId !== null && this.sync.players().some(
      (player) =>
        player.playerId === playerId &&
        player.controlledSurvivorIds.includes(survivorId),
    );
  }

  protected isSurvivorUnavailable(survivorId: string): boolean {
    const owner = this.sync.players().find((player) =>
      player.controlledSurvivorIds.includes(survivorId),
    );
    return owner !== undefined && owner.playerId !== this.sync.playerId();
  }

  protected async createRoom(): Promise<void> {
    const name = this.normalizedPlayerName();
    if (!name) return;
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      this.state.startMission(this.selectedMission());
      await this.sync.createRoom(name, this.state.serializePersistedState());
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
      this.state.returnToMenu();
    } finally {
      this.busy.set(false);
    }
  }

  private async restoreRoom(): Promise<void> {
    if (this.sync.isInSession()) {
      return;
    }
    try {
      await this.sync.resumeSession();
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    }
  }

  protected async joinRoom(): Promise<void> {
    const name = this.normalizedPlayerName();
    if (!name) return;
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      await this.sync.joinRoom(this.roomCodeInput(), name);
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected enterGame(): void {
    if (this.state.controlledSurvivorIds().length === 0) {
      this.errorMessage.set('Controla al menos un superviviente para entrar al tablero.');
      return;
    }
    this.enteredBoard.emit();
  }

  protected async copyRoomCode(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.sync.roomCode());
      this.sync.statusMessage.set('Código de sala copiado.');
    } catch {
      this.errorMessage.set('No se pudo copiar el código. Selecciónalo y cópialo manualmente.');
    }
  }

  protected startLocalGame(): void {
    this.sync.leaveSession();
    this.state.startMission(this.selectedMission());
    this.enteredBoard.emit();
  }

  protected continueLocalGame(): void {
    this.sync.leaveSession();
    this.state.continueSavedGame();
    this.enteredBoard.emit();
  }

  protected leaveRoom(): void {
    this.sync.leaveSession();
    this.state.returnToMenu();
    this.errorMessage.set('');
  }

  private normalizedPlayerName(): string {
    const name = this.playerName().trim();
    if (!name) this.errorMessage.set('Escribe tu nombre para crear o unirte a una sala.');
    return name;
  }

  private messageFor(error: unknown): string {
    return error instanceof Error ? error.message : 'No se pudo completar la operación de sala.';
  }

  private selectedMission(): Mission {
    return this.missions().find((mission) => mission.id === this.selectedMissionId()) ??
      this.defaultMission;
  }

  private readonly defaultMission = {
    id: 'sector-4',
    name: 'Sector 4',
    description: 'Recupera el transmisor y alcanza el punto de extracción.',
    objective: 'Objetivo + salida',
    difficulty: 'YELLOW' as const,
  };
}
