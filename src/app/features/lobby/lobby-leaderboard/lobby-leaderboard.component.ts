import { Component, computed, inject, OnInit, signal } from '@angular/core';
import type { AchievementBadge, MatchHistoryRecord, PlayerLeaderboardEntry } from '../../../core/models/multiplayer.models';
import { ACHIEVEMENT_CATALOG } from '../../../core/models/multiplayer.models';
import { SupabaseSyncService } from '../../../core/services/supabase-sync.service';

type LeaderboardTab = 'missions' | 'ranking';

@Component({
  selector: 'app-lobby-leaderboard',
  standalone: true,
  templateUrl: './lobby-leaderboard.component.html',
  styleUrl: './lobby-leaderboard.component.css',
})
export class LobbyLeaderboardComponent implements OnInit {
  private readonly sync = inject(SupabaseSyncService);
  protected readonly activeTab = signal<LeaderboardTab>('missions');
  protected readonly selectedPlayer = signal<string | null>(null);
  protected readonly matchHistory = signal<MatchHistoryRecord[]>([]);
  protected readonly playerLeaderboard = this.sync.playerLeaderboard;
  protected readonly historyBusy = signal(false);
  protected readonly historyError = signal('');
  protected readonly achievementCatalog = ACHIEVEMENT_CATALOG;
  protected readonly historyWins = computed(
    () => this.matchHistory().filter((match) => match.outcome === 'VICTORY').length,
  );
  protected readonly historyWinRate = computed(() =>
    this.matchHistory().length
      ? Math.round((this.historyWins() / this.matchHistory().length) * 100)
      : 0,
  );
  protected readonly historyZombieKills = computed(
    () => this.matchHistory().reduce((total, match) => total + match.total_zombies_killed, 0),
  );
  protected readonly selectedPlayerDetails = computed(() =>
    this.playerLeaderboard().find((player) => player.playerName === this.selectedPlayer()) ?? null,
  );

  ngOnInit(): void {
    void this.refreshMatchHistory();
  }

  protected showMissions(): void {
    this.activeTab.set('missions');
  }

  protected showRanking(): void {
    this.activeTab.set('ranking');
  }

  protected selectPlayer(player: PlayerLeaderboardEntry): void {
    this.selectedPlayer.set(player.playerName);
  }

  protected isAchievementUnlocked(player: PlayerLeaderboardEntry, badge: AchievementBadge): boolean {
    return player.unlockedAchievements.some((unlocked) => unlocked.id === badge.id);
  }

  protected async refreshMatchHistory(): Promise<void> {
    if (this.historyBusy()) return;
    this.historyBusy.set(true);
    this.historyError.set('');
    try {
      this.matchHistory.set(await this.sync.getMatchHistory());
    } catch (error) {
      this.historyError.set(
        error instanceof Error ? error.message : 'No se pudo cargar el historial de misiones.',
      );
    } finally {
      this.historyBusy.set(false);
    }
  }

  protected formattedCompletionDate(date: string): string {
    return new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(date));
  }
}
