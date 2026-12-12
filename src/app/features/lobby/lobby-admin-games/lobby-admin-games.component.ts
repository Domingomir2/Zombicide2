import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import type { AdminGameSummary } from '../../../core/models/multiplayer.models';
import { SupabaseSyncService } from '../../../core/services/supabase-sync.service';

type GameFilter = 'ALL' | 'ACTIVE' | 'FINISHED';

const PHASE_LABELS: Record<AdminGameSummary['current_phase'], string> = {
  PLAYER_PHASE: 'Fase de jugadores',
  ZOMBIE_PHASE: 'Fase de zombis',
  VICTORY: 'Victoria',
  DEFEAT: 'Derrota',
};

@Component({
  selector: 'app-lobby-admin-games',
  standalone: true,
  templateUrl: './lobby-admin-games.component.html',
  styleUrl: './lobby-admin-games.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LobbyAdminGamesComponent {
  protected readonly sync = inject(SupabaseSyncService);
  protected readonly isOpen = signal(false);
  protected readonly filter = signal<GameFilter>('ALL');
  protected readonly loading = signal(false);
  protected readonly deletingGameId = signal<string | null>(null);
  protected readonly joiningGameId = signal<string | null>(null);
  protected readonly errorMessage = signal('');
  protected readonly statusMessage = signal('');
  readonly joinedGame = output<void>();
  protected readonly filteredGames = computed(() => {
    const games = this.sync.adminGames();
    if (this.filter() === 'ACTIVE') {
      return games.filter((game) => this.isActive(game));
    }
    if (this.filter() === 'FINISHED') {
      return games.filter((game) => !this.isActive(game));
    }
    return games;
  });

  togglePanel(): void {
    const opening = !this.isOpen();
    this.isOpen.set(opening);
    if (opening && this.sync.adminGames().length === 0) {
      void this.loadGames();
    }
  }

  async loadGames(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set('');
    this.statusMessage.set('');
    try {
      await this.sync.loadAllGamesAsAdmin();
      this.statusMessage.set(`Se cargaron ${this.sync.adminGames().length} partidas.`);
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.loading.set(false);
    }
  }

  async deleteGame(game: AdminGameSummary): Promise<void> {
    const confirmed = window.confirm(
      `¿Eliminar definitivamente la sala ${game.room_code} (${game.mission_name})?`,
    );
    if (!confirmed) return;

    this.deletingGameId.set(game.game_id);
    this.errorMessage.set('');
    this.statusMessage.set('');
    try {
      await this.sync.deleteGameAsAdmin(game.game_id);
      this.statusMessage.set(`La sala ${game.room_code} se eliminó correctamente.`);
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.deletingGameId.set(null);
    }
  }

  async joinGame(game: AdminGameSummary): Promise<void> {
    if (this.joiningGameId() !== null || this.deletingGameId() !== null) return;

    this.joiningGameId.set(game.game_id);
    this.errorMessage.set('');
    this.statusMessage.set('');
    try {
      await this.sync.joinGameAsAdmin(game.game_id, game.room_code);
      this.joinedGame.emit();
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.joiningGameId.set(null);
    }
  }

  phaseLabel(phase: AdminGameSummary['current_phase']): string {
    return PHASE_LABELS[phase];
  }

  formatDate(date: string): string {
    return new Date(date).toLocaleString('es-ES');
  }

  private isActive(game: AdminGameSummary): boolean {
    return game.current_phase === 'PLAYER_PHASE' || game.current_phase === 'ZOMBIE_PHASE';
  }

  private messageFor(error: unknown): string {
    return error instanceof Error ? error.message : 'Se produjo un error inesperado.';
  }
}
