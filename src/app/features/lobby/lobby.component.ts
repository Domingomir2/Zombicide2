import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, output, signal } from '@angular/core';
import { SURVIVOR_CATALOG } from '../../core/models/entity.models';
import type { Survivor } from '../../core/models/entity.models';
import type { DangerLevel, Mission } from '../../core/models/game.models';
import { ACHIEVEMENT_CATALOG } from '../../core/models/multiplayer.models';
import type {
  AchievementBadge,
  MatchHistoryRecord,
  PlayerLeaderboardEntry,
  SavedSurvivorProfile,
} from '../../core/models/multiplayer.models';
import { GameStateService } from '../../core/services/game-state.service';
import { SupabaseSyncService } from '../../core/services/supabase-sync.service';

@Component({
  selector: 'app-lobby',
  standalone: true,
  templateUrl: './lobby.component.html',
  styleUrl: './lobby.component.css',
})
export class LobbyComponent implements OnInit {
  protected readonly state = inject(GameStateService);
  protected readonly sync = inject(SupabaseSyncService);
  private readonly http = inject(HttpClient);
  protected readonly playerName = signal('');
  private readonly playerNameEdited = signal(false);
  protected readonly missions = signal<Mission[]>([]);
  protected readonly selectedMissionId = signal('sector-4');
  protected readonly roomCodeInput = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly authBusy = signal(false);
  protected readonly isAuthenticated = signal(false);
  protected readonly busy = signal(false);
  protected readonly errorMessage = signal('');
  protected readonly activeLobbyTab = signal<'operations' | 'history' | 'leaderboard'>('operations');
  protected readonly matchHistory = signal<MatchHistoryRecord[]>([]);
  protected readonly achievementCatalog = ACHIEVEMENT_CATALOG;
  protected readonly survivorSkillTiers: { key: DangerLevel; label: string }[] = [
    { key: 'BLUE', label: 'Azul' },
    { key: 'YELLOW', label: 'Amarillo' },
    { key: 'ORANGE', label: 'Naranja' },
    { key: 'RED', label: 'Rojo' },
  ];
  protected readonly claimedSurvivorIds = computed(
    () => new Set(this.sync.players().flatMap((player) => player.controlledSurvivorIds)),
  );
  protected readonly claimedSurvivorCount = computed(() => this.claimedSurvivorIds().size);
  protected readonly missionSurvivorLimit = computed(
    () => this.state.mission()?.survivorCount ?? 2,
  );
  protected readonly selectedLeaderboardPlayerName = signal('');
  protected readonly survivorProgressChoices = signal<Record<string, boolean>>({});
  protected readonly historyBusy = signal(false);
  protected readonly historyLoaded = signal(false);
  protected readonly historyError = signal('');
  protected readonly historyWins = computed(() =>
    this.matchHistory().filter((match) => match.outcome === 'VICTORY').length,
  );
  protected readonly historyWinRate = computed(() =>
    this.matchHistory().length
      ? Math.round((this.historyWins() / this.matchHistory().length) * 100)
      : 0,
  );
  protected readonly historyZombieKills = computed(() =>
    this.matchHistory().reduce((total, match) => total + match.total_zombies_killed, 0),
  );
  protected readonly selectedLeaderboardPlayer = computed(() =>
    this.sync.playerLeaderboard().find(
      (entry) => entry.playerName === this.selectedLeaderboardPlayerName(),
    ) ?? null,
  );
  readonly enteredBoard = output<void>();

  ngOnInit(): void {
    this.restorePlayerName(null, null);
    void this.sync.initializeAuth().then(async ({ userId, email }) => {
      this.isAuthenticated.set(this.sync.isAuthenticated);
      this.restorePlayerName(userId, email);
      await this.loadPlayerSurvivors();
    }).catch((error: unknown) => {
      this.errorMessage.set(this.messageFor(error));
    });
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
    this.playerNameEdited.set(true);
  }

  protected updateEmail(event: Event): void {
    this.email.set((event.target as HTMLInputElement).value);
  }

  protected updatePassword(event: Event): void {
    this.password.set((event.target as HTMLInputElement).value);
  }

  protected async signIn(): Promise<void> {
    await this.authenticate(false);
  }

  protected async signUp(): Promise<void> {
    await this.authenticate(true);
  }

  protected async signOut(): Promise<void> {
    this.authBusy.set(true);
    this.errorMessage.set('');
    try {
      await this.sync.auth.signOut();
      this.isAuthenticated.set(false);
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.authBusy.set(false);
    }
  }

  private async loadPlayerSurvivors(): Promise<void> {
    if (!this.sync.isAuthenticated) return;
    await this.sync.loadPlayerSurvivors();
  }

  private async authenticate(signUp: boolean): Promise<void> {
    const email = this.email().trim();
    if (!email || this.password().length < 6) {
      this.errorMessage.set('Introduce un email válido y una contraseña de al menos 6 caracteres.');
      return;
    }
    this.authBusy.set(true);
    this.errorMessage.set('');
    try {
      if (signUp) await this.sync.auth.signUp(email, this.password());
      else await this.sync.auth.signIn(email, this.password());
      const authenticatedUser = await this.sync.initializeAuth();
      this.isAuthenticated.set(this.sync.isAuthenticated);
      this.restorePlayerName(authenticatedUser.userId, authenticatedUser.email ?? email);
      await this.loadPlayerSurvivors();
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.authBusy.set(false);
    }
  }

  protected updateRoomCode(event: Event): void {
    this.roomCodeInput.set((event.target as HTMLInputElement).value.toUpperCase());
  }

  protected updateMission(event: Event): void {
    this.selectedMissionId.set((event.target as HTMLSelectElement).value);
  }

  protected missionSurvivorSummary(mission: Mission): string {
    const count = mission.survivorCount ?? this.state.survivors().length;
    return `${count} ${count === 1 ? 'superviviente' : 'supervivientes'}`;
  }

  protected survivorRole(survivorId: string): string {
    return SURVIVOR_CATALOG.find((survivor) => survivor.id === survivorId)?.role ?? '';
  }

  protected survivorTierSkillNames(survivor: Survivor, tier: DangerLevel): string {
    return survivor.skillTree[tier].map((skill) => skill.name).join(' · ');
  }

  protected canToggleSurvivor(survivorId: string): boolean {
    return this.isSurvivorControlledByMe(survivorId) ||
      (!this.isSurvivorUnavailable(survivorId) &&
        this.claimedSurvivorCount() < this.missionSurvivorLimit());
  }

  protected keepsSavedProgress(survivorId: string): boolean {
    return this.survivorProgressChoices()[survivorId] ??
      this.state.isSavedSurvivorProfileApplied(survivorId);
  }

  protected async chooseSurvivorProgress(
    survivorId: string,
    keepProgress: boolean,
  ): Promise<void> {
    if (this.busy() || !this.isSurvivorControlledByMe(survivorId)) return;
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      if (!keepProgress) await this.sync.resetSurvivorProgress(survivorId);
      if (!this.state.applySurvivorProgress(survivorId, keepProgress)) {
        this.errorMessage.set(
          keepProgress
            ? 'No se encontró el progreso guardado de este superviviente.'
            : 'No se pudo reiniciar el progreso de este superviviente.',
        );
        return;
      }

      this.survivorProgressChoices.update((choices) => ({
        ...choices,
        [survivorId]: keepProgress,
      }));
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (attempt > 0 && !this.state.applySurvivorProgress(survivorId, keepProgress)) {
          this.errorMessage.set('No se pudo volver a aplicar el progreso seleccionado.');
          return;
        }
        try {
          await this.sync.synchronizeCurrentGameState();
          return;
        } catch (error) {
          if (attempt === 0 && this.sync.syncStatus() === 'CONFLICT') continue;
          this.errorMessage.set(this.messageFor(error));
          this.survivorProgressChoices.update((choices) => {
            const nextChoices = { ...choices };
            delete nextChoices[survivorId];
            return nextChoices;
          });
          return;
        }
      }
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected savedProfileLevel(xp: number): string {
    if (xp >= 43) return 'Rojo';
    if (xp >= 19) return 'Naranja';
    if (xp >= 7) return 'Amarillo';
    return 'Azul';
  }

  protected savedProfileSkills(profile: SavedSurvivorProfile): string {
    return profile.unlockedSkills.map((skill) => skill.name).join(' · ') || 'Sin habilidades';
  }

  protected savedProfileWeapons(profile: SavedSurvivorProfile): string {
    const weapons = [...profile.equipped, ...profile.backpack]
      .filter((weapon) => weapon !== null)
      .map((weapon) => weapon.name);
    return weapons.length ? weapons.join(' · ') : 'Sin armas guardadas';
  }

  protected showOperations(): void {
    this.activeLobbyTab.set('operations');
  }

  protected async showHistory(): Promise<void> {
    this.activeLobbyTab.set('history');
    if (this.historyLoaded() || this.historyBusy()) return;
    await this.refreshMatchHistory();
  }

  protected async showLeaderboard(): Promise<void> {
    this.activeLobbyTab.set('leaderboard');
    if (this.historyLoaded() || this.historyBusy()) return;
    await this.refreshMatchHistory();
  }

  protected selectLeaderboardPlayer(player: PlayerLeaderboardEntry): void {
    this.selectedLeaderboardPlayerName.set(player.playerName);
  }

  protected isAchievementUnlocked(
    player: PlayerLeaderboardEntry,
    badge: AchievementBadge,
  ): boolean {
    return player.unlockedAchievements.some((unlocked) => unlocked.id === badge.id);
  }

  protected async refreshMatchHistory(): Promise<void> {
    if (this.historyBusy()) return;
    this.historyBusy.set(true);
    this.historyError.set('');
    try {
      this.matchHistory.set(await this.sync.getMatchHistory());
      this.historyLoaded.set(true);
    } catch (error) {
      this.historyError.set(this.messageFor(error));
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

  protected async toggleSurvivor(survivorId: string): Promise<void> {
    if (this.busy()) return;
    if (this.isSurvivorUnavailable(survivorId)) return;
    if (
      !this.isSurvivorControlledByMe(survivorId) &&
      this.claimedSurvivorCount() >= this.missionSurvivorLimit()
    ) {
      this.errorMessage.set(
        `La misión admite un máximo de ${this.missionSurvivorLimit()} supervivientes.`,
      );
      return;
    }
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
    this.errorMessage.set('');
    const name = this.normalizedPlayerName();
    if (!name) return;
    this.savePlayerName(name);
    this.busy.set(true);
    this.survivorProgressChoices.set({});
    try {
      this.state.startMission(this.selectedMission(), true);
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
    this.errorMessage.set('');
    const name = this.normalizedPlayerName();
    if (!name) return;
    this.savePlayerName(name);
    this.busy.set(true);
    this.survivorProgressChoices.set({});
    try {
      await this.sync.joinRoom(this.roomCodeInput(), name);
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async enterGame(): Promise<void> {
    if (this.state.controlledSurvivorIds().length === 0) {
      this.errorMessage.set('Controla al menos un superviviente para entrar al tablero.');
      return;
    }
    const survivorIds = [...this.claimedSurvivorIds()];
    if (survivorIds.length !== this.missionSurvivorLimit()) {
      this.errorMessage.set(
        `Asigna ${this.missionSurvivorLimit()} supervivientes para completar el cupo de la misión.`,
      );
      return;
    }
    if (!this.state.prepareMissionSurvivors(survivorIds)) {
      this.errorMessage.set('No se pudo preparar el equipo de supervivientes de la misión.');
      return;
    }
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      await this.sync.synchronizeCurrentGameState();
      this.enteredBoard.emit();
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.busy.set(false);
    }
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

  private restorePlayerName(userId: string | null, email: string | null): void {
    if (this.playerNameEdited()) return;
    try {
      const userName = userId
        ? localStorage.getItem(`dead_sector_player_name_${userId}`)?.trim()
        : null;
      const lastName = localStorage.getItem('dead_sector_last_player_name')?.trim();
      const savedName = userName || lastName;
      if (savedName) {
        this.playerName.set(savedName);
        return;
      }
    } catch (error) {
      this.errorMessage.set(
        `No se pudo recuperar el nombre guardado. ${this.messageFor(error)}`,
      );
    }

    const emailName = email?.split('@')[0]?.trim();
    if (emailName) {
      this.playerName.set(
        emailName[0].toLocaleUpperCase('es-ES') + emailName.slice(1),
      );
    }
  }

  private savePlayerName(name: string): void {
    try {
      localStorage.setItem('dead_sector_last_player_name', name);
      const userId = this.sync.playerId();
      if (userId) {
        localStorage.setItem(`dead_sector_player_name_${userId}`, name);
      }
    } catch (error) {
      this.errorMessage.set(
        `No se pudo recordar el nombre de jugador. ${this.messageFor(error)}`,
      );
    }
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
    survivorCount: 2,
  };
}
