import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';
import { ACHIEVEMENT_CATALOG as achievementCatalog } from '../models/multiplayer.models';
import type { Skill } from '../models/entity.models';
import type { Weapon } from '../models/card.models';
import type { DangerLevel } from '../models/game.models';
import type {
  AchievementBadge,
  AdminGameSummary,
  MatchHistoryRecord,
  MatchHistorySurvivorSummary,
  OpenGameSummary,
  PersistedGameState,
  PlayerLeaderboardEntry,
  PlayerAssignment,
  SavedSurvivorProfile,
  SyncStatus,
  SurvivorCatalogRow,
  SurvivorCatalogWrite,
  ZombieCatalogRow,
  ZombieCatalogWrite,
  UserMissionRow,
  UserMissionWrite,
} from '../models/multiplayer.models';
import { GameStateService } from './game-state.service';

interface GameRecord {
  id: string;
  room_code: string;
  version: number;
  state: PersistedGameState;
  updated_at: string;
}

interface PlayerRecord {
  game_id: string;
  user_id: string;
  player_name: string;
  controlled_survivor_ids: string[];
  last_seen_at: string;
}

interface PlayerSurvivorRecord {
  survivor_id: string;
  survivor_name: string;
  xp: number;
  max_actions: number;
  equipped: [Weapon | null, Weapon | null];
  backpack: (Weapon | null)[];
  unlocked_skills: Skill[];
  updated_at: string;
}

@Injectable({ providedIn: 'root' })
export class SupabaseSyncService {
  private readonly gameState = inject(GameStateService);
  private supabaseClient: SupabaseClient | null = null;
  private supabaseClientPromise: Promise<SupabaseClient> | null = null;
  private realtimeSequence = 0;

  private getClient(): Promise<SupabaseClient> {
    if (this.supabaseClient) return Promise.resolve(this.supabaseClient);
    if (!this.supabaseClientPromise) {
      this.supabaseClientPromise = import('@supabase/supabase-js')
        .then(({ createClient }) => {
          this.supabaseClient = createClient(
            environment.supabaseUrl,
            environment.supabasePublishableKey,
          );
          return this.supabaseClient;
        })
        .catch((error: unknown) => {
          this.supabaseClientPromise = null;
          throw error;
        });
    }
    return this.supabaseClientPromise;
  }
  private pollingTimer: ReturnType<typeof setInterval> | null = null;
  private pollingSequence = 0;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private inactivityClockTimer: ReturnType<typeof setInterval> | null = null;
  private realtimeChannel: RealtimeChannel | null = null;
  private updateQueue: Promise<void> = Promise.resolve();
  private latestStateUpdate: Promise<void> = Promise.resolve();
  private updateEpoch = 0;
  private observedRevision = 0;
  private readonly historyOperations = new Map<string, Promise<void>>();
  private readonly recordedHistoryGameIds = new Set<string>();
  private readonly rosterCompletionOperations = new Map<string, Promise<void>>();
  private readonly completedRosterGameIds = new Set<string>();
  private readonly survivorResetOperations = new Map<string, Promise<void>>();

  private readonly roomCodeState = signal('');
  private readonly matchHistoryState = signal<MatchHistoryRecord[]>([]);
  private readonly gameIdState = signal<string | null>(null);
  private readonly playerIdState = signal<string | null>(null);
  private superAdminUserId: string | null = null;
  private readonly localVersionState = signal(0);
  private readonly playersState = signal<PlayerAssignment[]>([]);
  private readonly onlinePlayerIdsState = signal<ReadonlySet<string>>(new Set());
  private readonly activityClockState = signal(Date.now());
  private readonly syncStatusState = signal<SyncStatus>('IDLE');
  private readonly connectedOthersCountState = signal(0);
  private readonly presenceReadyState = signal(false);
  private readonly presenceErrorState = signal('');
  private readonly heartbeatErrorState = signal('');
  private readonly roomClosedRevisionState = signal(0);
  private locallyClosingGameId: string | null = null;
  readonly roomCode = this.roomCodeState.asReadonly();
  readonly playerId = this.playerIdState.asReadonly();
  readonly isSuperAdmin = signal(false);
  readonly localVersion = this.localVersionState.asReadonly();
  readonly version = this.localVersion;
  readonly players = this.playersState.asReadonly();
  readonly connectedOthersCount = this.connectedOthersCountState.asReadonly();
  readonly presenceReady = this.presenceReadyState.asReadonly();
  readonly presenceError = computed(() =>
    this.presenceErrorState() || this.heartbeatErrorState(),
  );
  readonly roomClosedRevision = this.roomClosedRevisionState.asReadonly();
  readonly syncStatus = this.syncStatusState.asReadonly();
  readonly statusMessage = signal('');
  readonly pollingPaused = signal(false);
  readonly openGames = signal<OpenGameSummary[]>([]);
  readonly adminGames = signal<AdminGameSummary[]>([]);
  readonly isConfigured = computed(() =>
    environment.supabaseUrl.length > 0 &&
    environment.supabasePublishableKey.startsWith('sb_publishable_'),
  );
  readonly isConnected = computed(() =>
    this.gameIdState() !== null && this.syncStatus() !== 'ERROR',
  );
  readonly isInSession = computed(() => this.gameIdState() !== null);
  readonly hasControlAssignment = computed(() =>
    this.gameState.controlledSurvivorIds().length > 0,
  );
  readonly playerLeaderboard = computed(() =>
    this.buildPlayerLeaderboard(this.matchHistoryState()),
  );

  constructor() {
    effect(() => {
      const revision = this.gameState.actionRevision();
      if (!this.isInSession() || revision <= this.observedRevision) return;
      const state = untracked(() => this.gameState.serializePersistedState());
      this.observedRevision = revision;
      this.syncStatusState.set('SYNCING');
      this.statusMessage.set('Guardando cambios en Supabase…');
      this.latestStateUpdate = this.pushStateUpdate(state);
      void this.latestStateUpdate.catch(() => undefined);
    });

    effect(() => {
      const outcome = this.gameState.status();
      const gameId = this.gameIdState();
      if (!gameId || (outcome !== 'VICTORY' && outcome !== 'DEFEAT')) return;
      void untracked(async () => {
        await this.persistFinishedRoster();
        await this.recordMatchHistory();
      }).catch((error: unknown) => {
        this.syncStatusState.set('ERROR');
        this.statusMessage.set(
          error instanceof Error
            ? error.message
            : 'No se pudo guardar el roster o el historial de la partida.',
        );
      });
    });

    effect(() => {
      const gameId = this.gameIdState();
      const playerId = this.playerIdState();
      const outcome = this.gameState.status();
      const players = this.playersState();
      const survivors = this.gameState.survivors();
      const savedProfiles = this.gameState.savedSurvivorProfiles();
      if (!gameId || !playerId || outcome === 'VICTORY' || outcome === 'DEFEAT') return;

      const ownedIds = players.find((player) => player.playerId === playerId)
        ?.controlledSurvivorIds ?? [];
      for (const survivorId of ownedIds) {
        const survivor = survivors.find((candidate) => candidate.id === survivorId);
        if (
          survivor &&
          survivor.hp <= 0 &&
          savedProfiles.some((profile) => profile.survivorId === survivorId)
        ) {
          void untracked(() => this.resetSurvivorProgress(survivorId)).catch(
            (error: unknown) => this.reportRosterError(error),
          );
        }
      }
    });

    void this.restoreSignedSession().catch((error: unknown) => {
      this.statusMessage.set(
        error instanceof Error ? error.message : 'No se pudo restaurar la sesión.',
      );
    });
  }

  readonly auth = {
    signIn: async (email: string, password: string) => {
      const { error } = await (await this.getClient()).auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    signUp: async (email: string, password: string) => {
      const { error } = await (await this.getClient()).auth.signUp({ email, password });
      if (error) throw error;
    },
    signOut: async () => {
      const { error } = await (await this.getClient()).auth.signOut();
      if (error) throw error;
      this.playerIdState.set(null);
      this.resetSuperAdminRole();
    },
  };

  get isAuthenticated(): boolean {
    return this.playerIdState() !== null;
  }

  async initializeAuth(): Promise<{ userId: string | null; email: string | null }> {
    const { data } = await (await this.getClient()).auth.getSession();
    const user = data.session?.user ?? null;
    const userId = user?.id ?? null;
    this.playerIdState.set(userId);
    if (!userId) {
      this.resetSuperAdminRole();
    } else if (this.superAdminUserId !== userId) {
      this.resetSuperAdminRole();
      const { data: isSuperAdmin, error } = await (await this.getClient()).rpc('is_super_admin');
      if (error) {
        throw new Error(this.rpcError(error, 'No se pudo comprobar el permiso de superusuario.'));
      }
      this.superAdminUserId = userId;
      this.isSuperAdmin.set(isSuperAdmin === true);
    }
    return { userId, email: user?.email ?? null };
  }

  async fetchSurvivorCatalog(): Promise<SurvivorCatalogRow[]> {
    await this.requireAuth();
    const { data, error } = await (await this.getClient())
      .from('survivor_catalog')
      .select('*')
      .order('pack_id')
      .order('name');
    if (error) throw new Error(`No se pudo cargar el catálogo de supervivientes: ${error.message}`);
    return data ?? [];
  }

  async upsertSurvivorCatalog(
    survivor: SurvivorCatalogWrite,
  ): Promise<SurvivorCatalogRow> {
    await this.requireSuperAdmin();
    const { data, error } = await (await this.getClient())
      .from('survivor_catalog')
      .upsert(survivor, { onConflict: 'id' })
      .select('*')
      .single();
    if (error) throw new Error(`No se pudo guardar el superviviente: ${error.message}`);
    return data;
  }

  async deleteCustomSurvivorFromCatalog(id: string): Promise<void> {
    await this.requireSuperAdmin();
    const { data, error } = await (await this.getClient())
      .from('survivor_catalog')
      .delete()
      .eq('id', id)
      .eq('is_custom', true)
      .select('id')
      .maybeSingle();
    if (error) throw new Error(`No se pudo eliminar el superviviente: ${error.message}`);
    if (!data) throw new Error('Solo se pueden eliminar supervivientes personalizados.');
  }

  async fetchZombieCatalog(): Promise<ZombieCatalogRow[]> {
    await this.requireAuth();
    const { data, error } = await (await this.getClient())
      .from('zombie_catalog')
      .select('*')
      .order('base_type')
      .order('name');
    if (error) throw new Error(`No se pudo cargar el catálogo de enemigos: ${error.message}`);
    return (data ?? []) as ZombieCatalogRow[];
  }

  async upsertZombieCatalog(enemy: ZombieCatalogWrite): Promise<ZombieCatalogRow> {
    await this.requireSuperAdmin();
    const { data, error } = await (await this.getClient())
      .from('zombie_catalog')
      .upsert({
        ...enemy,
        updated_by: this.playerIdState(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' })
      .select('*')
      .single();
    if (error) throw new Error(`No se pudo guardar el enemigo: ${error.message}`);
    return data as ZombieCatalogRow;
  }

  async deleteCustomZombieFromCatalog(id: string): Promise<void> {
    await this.requireSuperAdmin();
    const { data, error } = await (await this.getClient())
      .from('zombie_catalog')
      .delete()
      .eq('id', id)
      .eq('is_built_in', false)
      .select('id')
      .maybeSingle();
    if (error) throw new Error(`No se pudo eliminar el enemigo: ${error.message}`);
    if (!data) throw new Error('Solo se pueden eliminar enemigos personalizados.');
  }

  async loadUserMissions(): Promise<UserMissionRow[]> {
    await this.requireAuth();
    const { data, error } = await (await this.getClient())
      .from('user_missions')
      .select('*')
      .order('is_predefined', { ascending: false })
      .order('name', { ascending: true });
    if (error) throw new Error(this.rpcError(error, 'No se pudieron cargar las misiones.'));
    return (data ?? []) as UserMissionRow[];
  }

  async upsertOfficialMission(
    mission: Pick<
      UserMissionWrite,
      'mission_key' | 'name' | 'description' | 'survivor_count' | 'grid_size' | 'mission_data'
    >,
  ): Promise<UserMissionRow> {
    await this.requireAuth();
    if (!this.isSuperAdmin()) {
      throw new Error('Solo un superusuario puede editar misiones oficiales.');
    }

    const { error } = await (await this.getClient()).rpc('admin_upsert_official_mission', {
      p_mission_key: mission.mission_key,
      p_name: mission.name,
      p_description: mission.description,
      p_survivor_count: mission.survivor_count,
      p_grid_size: mission.grid_size,
      p_mission_data: mission.mission_data,
    });
    if (error) {
      throw new Error(this.rpcError(error, 'No se pudo guardar la misión oficial.'));
    }

    const savedMission = (await this.loadUserMissions()).find(
      (row) => row.mission_key === mission.mission_key && row.is_predefined,
    );
    if (!savedMission) {
      throw new Error('La misión oficial se guardó, pero no se pudo volver a cargar.');
    }
    return savedMission;
  }

  async seedUserMissions(missions: UserMissionWrite[]): Promise<void> {
    await this.upsertUserMissions(missions);
  }

  async upsertUserMissions(
    missions: UserMissionWrite[],
    overwriteExisting = false,
  ): Promise<number> {
    await this.requireAuth();
    if (missions.length === 0) return 0;
    const updatedAt = new Date().toISOString();
    const { data, error } = await (await this.getClient())
      .from('user_missions')
      .upsert(
        missions.map((mission) => ({ ...mission, updated_at: updatedAt })),
        {
          onConflict: 'user_id,mission_key',
          ignoreDuplicates: !overwriteExisting,
        },
      )
      .select('mission_key');
    if (error) {
      throw new Error(this.rpcError(error, 'No se pudieron sincronizar las misiones oficiales.'));
    }
    return data?.length ?? 0;
  }

  async insertUserMission(mission: UserMissionWrite): Promise<UserMissionRow> {
    await this.requireAuth();
    const { data, error } = await (await this.getClient())
      .from('user_missions')
      .insert(mission)
      .select('*')
      .single();
    if (error) throw new Error(this.rpcError(error, 'No se pudo guardar la misión.'));
    return data as UserMissionRow;
  }

  async updateUserMission(id: string, mission: UserMissionWrite): Promise<UserMissionRow> {
    await this.requireAuth();
    const { data, error } = await (await this.getClient())
      .from('user_missions')
      .update({ ...mission, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('is_predefined', false)
      .select('*')
      .single();
    if (error) throw new Error(this.rpcError(error, 'No se pudo actualizar la misión personalizada.'));
    return data as UserMissionRow;
  }

  async deleteUserMission(id: string): Promise<void> {
    await this.requireAuth();
    const { data, error } = await (await this.getClient())
      .from('user_missions')
      .delete()
      .eq('id', id)
      .eq('is_predefined', false)
      .select('id')
      .maybeSingle();
    if (error) throw new Error(this.rpcError(error, 'No se pudo eliminar la misión personalizada.'));
    if (!data) throw new Error('La misión no existe o no se puede eliminar.');
  }

  async loadPlayerSurvivors(): Promise<SavedSurvivorProfile[]> {
    await this.requireAuth();
    const userId = this.playerIdState();
    if (!userId) throw new Error('Inicia sesión para cargar tu progreso de campaña.');

    const { data, error } = await (await this.getClient())
      .from('player_survivors')
      .select(
        'survivor_id,survivor_name,xp,max_actions,equipped,backpack,unlocked_skills,updated_at',
      )
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });

    if (error) {
      const localProfiles = this.gameState.savedSurvivorProfiles();
      if (localProfiles.length > 0) {
        this.statusMessage.set('No se pudo cargar el roster en la nube; se usa la copia local.');
        return localProfiles;
      }
      throw new Error(this.rpcError(error, 'No se pudo cargar el roster de supervivientes.'));
    }

    const profiles = ((data ?? []) as PlayerSurvivorRecord[]).map((record) => ({
      survivorId: record.survivor_id,
      survivorName: record.survivor_name,
      xp: record.xp,
      maxActions: record.max_actions,
      equipped: record.equipped,
      backpack: record.backpack,
      unlockedSkills: record.unlocked_skills,
      updatedAt: record.updated_at,
    }));
    this.gameState.replaceSavedSurvivorProfiles(profiles);
    this.statusMessage.set('Progreso de campaña sincronizado.');
    return profiles;
  }

  async saveSurvivedRoster(): Promise<void> {
    if (this.gameState.status() !== 'VICTORY') {
      throw new Error('Solo se puede guardar el roster al ganar una misión.');
    }
    await this.requireAuth();
    await this.updateQueue;
    await this.latestStateUpdate;
    const assignment = this.localPlayerAssignment();

    for (const survivorId of assignment.controlledSurvivorIds) {
      const survivor = this.gameState.survivors().find((candidate) => candidate.id === survivorId);
      if (!survivor) {
        throw new Error(`No se encontró el superviviente ${survivorId} al guardar el roster.`);
      }
      if (survivor.hp <= 0) {
        await this.resetSurvivorProgress(survivorId);
        continue;
      }

      const profile: SavedSurvivorProfile = {
        survivorId: survivor.id,
        survivorName: survivor.name,
        xp: survivor.xp,
        maxActions: survivor.maxActions,
        equipped: structuredClone(survivor.equipped),
        backpack: structuredClone(survivor.backpack),
        unlockedSkills: structuredClone(survivor.unlockedSkills),
        updatedAt: new Date().toISOString(),
      };
      const { error } = await (await this.getClient()).rpc('upsert_player_survivor', {
        p_survivor_id: profile.survivorId,
        p_survivor_name: profile.survivorName,
        p_xp: profile.xp,
        p_max_actions: profile.maxActions,
        p_equipped: profile.equipped,
        p_backpack: profile.backpack,
        p_unlocked_skills: profile.unlockedSkills,
      });
      if (error) {
        throw new Error(this.rpcError(error, `No se pudo guardar el progreso de ${profile.survivorName}.`));
      }
      this.gameState.upsertSavedSurvivorProfile(profile);
    }
  }

  async resetSurvivorProgress(survivorId: string): Promise<void> {
    const pending = this.survivorResetOperations.get(survivorId);
    if (pending) return pending;

    const operation = this.deleteSurvivorProfile(survivorId);
    this.survivorResetOperations.set(survivorId, operation);
    try {
      await operation;
    } finally {
      this.survivorResetOperations.delete(survivorId);
    }
  }

  async createRoom(playerName: string, initialState: PersistedGameState): Promise<string> {
    await this.requireAuth();
    const roomCode = this.createRoomCode();
    const { data, error } = await (await this.getClient()).rpc('create_game', {
      p_room_code: roomCode,
      p_player_name: playerName.trim(),
      p_state: initialState,
    });
    if (error) throw new Error(this.rpcError(error, 'No se pudo crear la sala.'));

    await this.activateSession(roomCode, data as string);
    this.statusMessage.set(`Sala ${roomCode} creada.`);
    return roomCode;
  }

  async joinRoom(roomCodeInput: string, playerName: string): Promise<string[]> {
    await this.requireAuth();
    const roomCode = roomCodeInput.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
      throw new Error('El código de sala debe tener seis caracteres.');
    }
    const { data, error } = await (await this.getClient()).rpc('join_game', {
      p_room_code: roomCode,
      p_player_name: playerName.trim(),
    });
    if (error) throw new Error(this.rpcError(error, 'No se pudo unir a la sala.'));

    await this.activateSession(roomCode, data as string);
    return this.gameState.controlledSurvivorIds();
  }

  async loadOpenGames(): Promise<void> {
    await this.requireAuth();
    const { data, error } = await (await this.getClient()).rpc('list_open_games');
    if (error) {
      throw new Error(this.rpcError(error, 'No se pudieron cargar las partidas abiertas.'));
    }
    this.openGames.set((data ?? []) as OpenGameSummary[]);
  }

  async loadAllGamesAsAdmin(): Promise<void> {
    await this.requireSuperAdmin();
    const { data, error } = await (await this.getClient()).rpc('admin_list_all_games');
    if (error) {
      throw new Error(this.rpcError(error, 'No se pudieron cargar todas las partidas.'));
    }
    this.adminGames.set((data ?? []) as AdminGameSummary[]);
  }

  async deleteGameAsAdmin(gameId: string): Promise<void> {
    await this.requireSuperAdmin();
    const { error } = await (await this.getClient()).rpc('admin_delete_game', {
      p_game_id: gameId,
    });
    if (error) {
      throw new Error(this.rpcError(error, 'No se pudo eliminar la partida.'));
    }
    this.adminGames.update((games) => games.filter((game) => game.game_id !== gameId));
  }

  async joinGameAsAdmin(gameId: string, roomCode: string): Promise<void> {
    await this.requireSuperAdmin();
    const { error } = await (await this.getClient()).rpc('admin_join_game', {
      p_game_id: gameId,
      p_player_name: 'Superusuario',
    });
    if (error) {
      throw new Error(this.rpcError(error, 'No se pudo acceder a la partida.'));
    }

    await this.activateSession(roomCode, gameId);
    const requiredSurvivors = this.gameState.mission()?.survivorCount ?? 2;
    const assignedSurvivorIds = [
      ...new Set(this.playersState().flatMap((player) => player.controlledSurvivorIds)),
    ];
    if (assignedSurvivorIds.length !== requiredSurvivors) return;

    if (this.gameState.status() === 'START') {
      if (!this.gameState.prepareMissionSurvivors(assignedSurvivorIds)) {
        throw new Error('No se pudo preparar el equipo asignado de la partida.');
      }
      await this.synchronizeCurrentGameState();
      return;
    }

    const rosterChanged = this.gameState.filterSurvivorsToMissionTeam(assignedSurvivorIds);
    if (rosterChanged === null) {
      throw new Error('El equipo asignado de la partida no es válido.');
    }
    if (rosterChanged) await this.synchronizeCurrentGameState();
  }

  createGame(playerName: string): Promise<string> {
    return this.createRoom(playerName, this.gameState.serializePersistedState());
  }

  joinGame(roomCode: string, playerName: string): Promise<string[]> {
    return this.joinRoom(roomCode, playerName);
  }

  async assignSurvivor(survivorId: string): Promise<void> {
    await this.claimSurvivor(survivorId, true);
  }

  async claimSurvivor(survivorId: string, claim = true): Promise<void> {
    const gameId = this.gameIdState();
    if (!gameId) throw new Error('No hay una sala activa.');
    const { error } = await (await this.getClient()).rpc('claim_survivor', {
      p_game_id: gameId,
      p_survivor_id: survivorId,
      p_claim: claim,
    });
    if (error) throw new Error(this.rpcError(error, 'No se pudo actualizar la asignación.'));
    await this.refreshSession();
  }

  async takeoverInactiveSurvivor(survivorId: string): Promise<void> {
    const gameId = this.gameIdState();
    const controller = this.playerForSurvivor(survivorId);
    if (!gameId) throw new Error('No hay una sala activa.');
    if (!controller) throw new Error('El superviviente no tiene un jugador asignado.');
    if (controller.playerId === this.playerIdState()) {
      throw new Error('Ya controlas a este superviviente.');
    }
    if (!this.isPlayerInactive(controller.playerId)) {
      throw new Error('El jugador todavía figura como activo; no se puede tomar el control.');
    }

    const { error } = await (await this.getClient()).rpc('takeover_inactive_survivor', {
      p_game_id: gameId,
      p_survivor_id: survivorId,
    });
    if (error) {
      const message = error.message.includes('owner_still_active')
        ? 'El jugador volvió a estar activo. No se pudo tomar el control.'
        : this.rpcError(error, 'No se pudo tomar el control del superviviente.');
      throw new Error(message);
    }
    await this.refreshPlayers(gameId);
  }

  playerForSurvivor(survivorId: string): PlayerAssignment | null {
    return this.playersState().find((player) =>
      player.controlledSurvivorIds.includes(survivorId),
    ) ?? null;
  }

  isPlayerInactive(playerId: string): boolean {
    const player = this.playersState().find((candidate) => candidate.playerId === playerId);
    const lastSeen = player ? Date.parse(player.lastSeenAt) : Number.NaN;
    return this.presenceReadyState() &&
      !this.onlinePlayerIdsState().has(playerId) &&
      Number.isFinite(lastSeen) &&
      this.activityClockState() - lastSeen > 60_000;
  }

  async claimSurvivors(survivorIds: string[]): Promise<void> {
    for (const survivorId of survivorIds) {
      await this.claimSurvivor(survivorId, true);
    }
  }

  pausePolling(paused: boolean): void {
    this.pollingPaused.set(paused);
  }

  async recordMatchHistory(): Promise<void> {
    const outcome = this.gameState.status();
    if (outcome !== 'VICTORY' && outcome !== 'DEFEAT') {
      throw new Error('Solo se puede guardar el historial de una partida finalizada.');
    }

    const gameId = this.gameIdState();
    if (!gameId) throw new Error('No hay una sala cooperativa activa para guardar el historial.');
    const historyGameId = gameId;
    if (this.recordedHistoryGameIds.has(historyGameId)) return;
    const pending = this.historyOperations.get(historyGameId);
    if (pending) return pending;

    const operation = this.persistMatchHistory(gameId, historyGameId, outcome);
    this.historyOperations.set(historyGameId, operation);
    try {
      await operation;
      this.recordedHistoryGameIds.add(historyGameId);
    } finally {
      this.historyOperations.delete(historyGameId);
    }
  }

  async getMatchHistory(): Promise<MatchHistoryRecord[]> {
    const backup = this.readMatchHistoryBackup();
    const { data, error } = await (await this.getClient())
      .from('match_history')
      .select(
        'id,game_id,room_code,mission_name,outcome,turns_played,total_zombies_killed,mvp_survivor_name,summary,completed_at',
      )
      .order('completed_at', { ascending: false })
      .limit(100);

    if (error) {
      if (backup.length > 0) {
        this.statusMessage.set('No se pudo actualizar el historial. Se muestra la copia local.');
        this.matchHistoryState.set(backup);
        return backup;
      }
      throw new Error(this.rpcError(error, 'No se pudo cargar el historial de misiones.'));
    }

    const history = this.mergeMatchHistory(
      (data ?? []) as MatchHistoryRecord[],
      backup,
    );
    this.writeMatchHistoryBackup(history);
    this.matchHistoryState.set(history);
    return history;
  }

  leaveSession(): void {
    const gameId = this.gameIdState();
    if (gameId) {
      void this.getClient()
        .then((client) => client.rpc('leave_game', { p_game_id: gameId }))
        .then(({ error }) => {
          if (error) {
            this.syncStatusState.set('ERROR');
            this.statusMessage.set(this.rpcError(error, 'No se pudo salir de la sala.'));
          }
        })
        .catch((error: unknown) => {
          this.syncStatusState.set('ERROR');
          this.statusMessage.set(
            error instanceof Error ? error.message : 'No se pudo salir de la sala.',
          );
        });
    }
    void this.clearActiveSession().catch((error: unknown) => {
      this.syncStatusState.set('ERROR');
      this.statusMessage.set(
        error instanceof Error ? error.message : 'No se pudo cerrar la conexión de sala.',
      );
    });
  }

  async deleteFinishedGame(): Promise<void> {
    const gameId = this.gameIdState();
    if (!gameId) throw new Error('No hay una sala activa que cerrar.');
    this.locallyClosingGameId = gameId;
    try {
      await this.updateQueue;
      await this.persistFinishedRoster();
      await this.recordMatchHistory();
      const { error } = await (await this.getClient()).rpc('delete_finished_game', {
        p_game_id: gameId,
      });
      if (error) throw new Error(this.rpcError(error, 'No se pudo cerrar la partida.'));
      await this.finishLocalGameSession();
    } catch (error) {
      this.locallyClosingGameId = null;
      throw error;
    }
  }

  async leaveGame(): Promise<void> {
    const gameId = this.gameIdState();
    if (!gameId) throw new Error('No hay una sala activa.');
    this.locallyClosingGameId = gameId;
    try {
      await this.updateQueue;
      const isAdminSpectator = this.isSuperAdmin() &&
        this.gameState.controlledSurvivorIds().length === 0;
      if (
        !isAdminSpectator &&
        (this.gameState.status() === 'VICTORY' || this.gameState.status() === 'DEFEAT')
      ) {
        await this.persistFinishedRoster();
        await this.recordMatchHistory();
      }
      const { error } = await (await this.getClient()).rpc('leave_game', { p_game_id: gameId });
      if (error) throw new Error(this.rpcError(error, 'No se pudo salir de la partida.'));
      await this.finishLocalGameSession();
    } catch (error) {
      this.locallyClosingGameId = null;
      throw error;
    }
  }

  private async finishLocalGameSession(): Promise<void> {
    this.gameState.clearSavedGame();
    this.gameState.returnToMenu();
    await this.clearActiveSession(true);
    this.locallyClosingGameId = null;
  }

  private async clearActiveSession(waitForRealtime = false): Promise<void> {
    this.updateEpoch += 1;
    this.stopPolling();
    this.stopHeartbeat();
    const realtimeCleanup = this.stopRealtime();
    this.roomCodeState.set('');
    this.gameIdState.set(null);
    this.localVersionState.set(0);
    this.playersState.set([]);
    this.onlinePlayerIdsState.set(new Set());
    this.connectedOthersCountState.set(0);
    this.presenceReadyState.set(false);
    this.presenceErrorState.set('');
    this.heartbeatErrorState.set('');
    this.syncStatusState.set('IDLE');
    this.statusMessage.set('');
    this.gameState.localPlayerId.set(null);
    this.gameState.playerAssignments.set([]);
    if (waitForRealtime) await realtimeCleanup;
    else {
      void realtimeCleanup.catch((error: unknown) => {
        this.syncStatusState.set('ERROR');
        this.statusMessage.set(
          error instanceof Error ? error.message : 'No se pudo cerrar la conexión de sala.',
        );
      });
    }
  }

  pushStateUpdate(newState: PersistedGameState): Promise<void> {
    const epoch = this.updateEpoch;
    const operation = this.updateQueue.then(() =>
      epoch === this.updateEpoch ? this.persistStateUpdate(newState) : undefined,
    );
    this.updateQueue = operation.catch(() => undefined);
    return operation;
  }

  async synchronizeCurrentGameState(): Promise<void> {
    if (!this.isInSession()) throw new Error('No hay una sala activa para sincronizar.');
    const revision = this.gameState.actionRevision();
    if (revision > this.observedRevision) {
      this.observedRevision = revision;
      this.syncStatusState.set('SYNCING');
      this.statusMessage.set('Guardando cambios en Supabase…');
      this.latestStateUpdate = this.pushStateUpdate(
        this.gameState.serializePersistedState(),
      );
    }
    try {
      await this.latestStateUpdate;
    } catch (error) {
      if (this.observedRevision === revision) this.observedRevision = revision - 1;
      throw error;
    }
    if (this.syncStatusState() !== 'IDLE') {
      if (this.observedRevision === revision) this.observedRevision = revision - 1;
      throw new Error('No se pudo confirmar la selección del superviviente en la sala.');
    }
  }

  ownerName(survivorId: string): string | null {
    return this.gameState.playerNameForSurvivor(survivorId);
  }

  async resumeSession(): Promise<boolean> {
    return this.initializeAuth().then(() => this.isAuthenticated);
  }

  private async persistFinishedRoster(): Promise<void> {
    const gameId = this.gameIdState();
    const outcome = this.gameState.status();
    if (!gameId || (outcome !== 'VICTORY' && outcome !== 'DEFEAT')) return;
    if (this.completedRosterGameIds.has(gameId)) return;
    const pending = this.rosterCompletionOperations.get(gameId);
    if (pending) return pending;

    const operation = outcome === 'VICTORY'
      ? this.saveSurvivedRoster()
      : this.resetDefeatedRoster();
    this.rosterCompletionOperations.set(gameId, operation);
    try {
      await operation;
      this.completedRosterGameIds.add(gameId);
    } finally {
      this.rosterCompletionOperations.delete(gameId);
    }
  }

  private async resetDefeatedRoster(): Promise<void> {
    await this.requireAuth();
    await this.updateQueue;
    await this.latestStateUpdate;
    const assignment = this.localPlayerAssignment();
    for (const survivorId of assignment.controlledSurvivorIds) {
      await this.resetSurvivorProgress(survivorId);
    }
  }

  private async deleteSurvivorProfile(survivorId: string): Promise<void> {
    await this.requireAuth();
    const { error } = await (await this.getClient()).rpc('delete_player_survivor', {
      p_survivor_id: survivorId,
    });
    if (error) {
      throw new Error(this.rpcError(error, 'No se pudo reiniciar el progreso del superviviente.'));
    }
    this.gameState.removeSavedSurvivorProfile(survivorId);
  }

  private localPlayerAssignment(): PlayerAssignment {
    const playerId = this.playerIdState();
    const assignment = this.playersState().find((player) => player.playerId === playerId);
    if (!assignment) {
      throw new Error('No se encontró la asignación del jugador para guardar el roster.');
    }
    return assignment;
  }

  private reportRosterError(error: unknown): void {
    this.syncStatusState.set('ERROR');
    this.statusMessage.set(
      error instanceof Error
        ? error.message
        : 'No se pudo reiniciar el progreso del superviviente.',
    );
  }

  private async restoreSignedSession(): Promise<void> {
    await this.initializeAuth();
  }

  private resetSuperAdminRole(): void {
    this.superAdminUserId = null;
    this.isSuperAdmin.set(false);
  }

  private async requireAuth(): Promise<void> {
    await this.initializeAuth();
    if (!this.playerIdState()) {
      throw new Error('Inicia sesión con Email/Contraseña para usar las salas.');
    }
  }

  private async requireSuperAdmin(): Promise<void> {
    await this.requireAuth();
    if (!this.isSuperAdmin()) {
      throw new Error('Esta operación está reservada a superusuarios.');
    }
  }

  private async activateSession(roomCode: string, gameId: string): Promise<void> {
    this.updateEpoch += 1;
    this.roomCodeState.set(roomCode);
    this.gameIdState.set(gameId);
    await this.refreshSession();
    this.syncStatusState.set('IDLE');
    this.observedRevision = this.gameState.actionRevision();
    this.updateQueue = Promise.resolve();
    this.latestStateUpdate = Promise.resolve();
    this.startPolling();
    this.startRealtime(gameId);
    this.startHeartbeat();
  }

  private async refreshSession(): Promise<void> {
    const gameId = this.gameIdState();
    if (!gameId) return;
    const game = await this.fetchGame(gameId);
    if (!game) throw new Error('La sala ya no está disponible.');
    await this.applyGame(game);
  }

  private async fetchGame(gameId: string): Promise<GameRecord | null> {
    const { data, error } = await (await this.getClient())
      .from('games')
      .select('id,room_code,version,state,updated_at')
      .eq('id', gameId)
      .maybeSingle();
    if (error) throw error;
    return data as GameRecord | null;
  }

  private async fetchPlayers(gameId: string): Promise<PlayerAssignment[]> {
    const { data, error } = await (await this.getClient())
      .from('game_players')
      .select('game_id,user_id,player_name,controlled_survivor_ids,last_seen_at')
      .eq('game_id', gameId);
    if (error) throw error;
    return ((data ?? []) as PlayerRecord[]).map((player) => ({
      playerId: player.user_id,
      playerName: player.player_name,
      controlledSurvivorIds: player.controlled_survivor_ids ?? [],
      lastSeenAt: player.last_seen_at,
    }));
  }

  private async refreshPlayers(gameId: string): Promise<void> {
    const players = await this.fetchPlayers(gameId);
    if (this.gameIdState() !== gameId) return;
    this.playersState.set(players);
    this.gameState.playerAssignments.set(players);
    this.activityClockState.set(Date.now());
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatErrorState.set('');
    this.inactivityClockTimer = setInterval(() => {
      this.activityClockState.set(Date.now());
    }, 5_000);
    this.heartbeatTimer = setInterval(() => {
      void this.sendHeartbeat().catch((error: unknown) =>
        this.reportHeartbeatError(error),
      );
    }, 20_000);
    void this.sendHeartbeat().catch((error: unknown) =>
      this.reportHeartbeatError(error),
    );
  }

  private async sendHeartbeat(): Promise<void> {
    const gameId = this.gameIdState();
    if (!gameId || !this.playerIdState()) return;

    const { error } = await (await this.getClient()).rpc('heartbeat_game', { p_game_id: gameId });
    if (error) throw new Error(this.rpcError(error, 'No se pudo actualizar la presencia.'));
    await this.refreshPlayers(gameId);
    this.heartbeatErrorState.set('');
  }

  private reportHeartbeatError(error: unknown): void {
    if (!this.gameIdState()) return;
    const message = error instanceof Error
      ? error.message
      : 'No se pudo actualizar la presencia de la sala.';
    this.heartbeatErrorState.set(message);
    this.statusMessage.set(message);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.inactivityClockTimer !== null) {
      clearInterval(this.inactivityClockTimer);
      this.inactivityClockTimer = null;
    }
  }

  private async applyGame(game: GameRecord): Promise<void> {
    const players = await this.fetchPlayers(game.id);
    this.localVersionState.set(game.version);
    this.playersState.set(players);
    this.playerIdState.set((await (await this.getClient()).auth.getUser()).data.user?.id ?? null);
    this.gameState.localPlayerId.set(this.playerIdState());
    this.gameState.playerAssignments.set(players);
    this.gameState.applyPersistedState(game.state);
  }

  private async persistStateUpdate(newState: PersistedGameState): Promise<void> {
    const gameId = this.gameIdState();
    if (!gameId) throw new Error('No hay una sala activa.');
    const { data, error } = await (await this.getClient()).rpc('update_game_state', {
      p_game_id: gameId,
      p_expected_version: this.localVersion(),
      p_state: newState,
    });
    if (error) {
      if (error.message.includes('conflict_or_forbidden')) {
        await this.handleConflict();
        return;
      }
      this.syncStatusState.set('ERROR');
      this.statusMessage.set(this.rpcError(error, 'No se pudieron guardar los cambios.'));
      throw error;
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return;
    this.localVersionState.set(row.version);
    this.syncStatusState.set('IDLE');
    this.statusMessage.set(`Sincronizado · versión ${row.version}.`);
  }

  private async handleConflict(): Promise<void> {
    const gameId = this.gameIdState();
    if (!gameId) return;
    try {
      const game = await this.fetchGame(gameId);
      if (game) await this.applyGame(game);
      this.syncStatusState.set('CONFLICT');
      this.statusMessage.set('Otro jugador guardó primero. Se cargó la revisión remota.');
    } catch {
      this.syncStatusState.set('ERROR');
      this.statusMessage.set('Conflicto de versión y la sala no pudo recargarse.');
    }
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollingTimer = setInterval(() => {
      const gameId = this.gameIdState();
      if (this.pollingPaused() || this.syncStatus() === 'SYNCING' || !gameId) return;
      const sequence = ++this.pollingSequence;
      void this.fetchGame(gameId)
        .then((game) => {
          if (sequence !== this.pollingSequence) return;
          if (game && game.version > this.localVersion()) {
            void this.applyGame(game);
          }
        })
        .catch(() => {
          if (sequence !== this.pollingSequence) return;
          this.syncStatusState.set('ERROR');
          this.statusMessage.set('Se perdió la conexión con la sala.');
        });
    }, 1500);
  }

  private startRealtime(gameId: string): void {
    const sequence = ++this.realtimeSequence;
    void this.stopRealtime(false).catch((error: unknown) => {
      this.statusMessage.set(
        error instanceof Error ? error.message : 'No se pudo reemplazar la conexión Realtime.',
      );
    });
    this.presenceReadyState.set(false);
    this.presenceErrorState.set('');
    this.connectedOthersCountState.set(0);
    this.onlinePlayerIdsState.set(new Set());
    const playerId = this.playerIdState();
    void this.getClient()
      .then((client) => {
        if (sequence !== this.realtimeSequence || this.gameIdState() !== gameId) return;
        const channel = client
          .channel(`room:${gameId}`, { config: { presence: { key: playerId ?? gameId } } })
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
            (payload) => {
              const game = payload.new as GameRecord;
              if (game.version > this.localVersion()) void this.applyGame(game);
            },
          )
          .on('presence', { event: 'sync' }, () => {
            const connectedPlayerIds = new Set<string>();
            Object.values(channel.presenceState()).forEach((entries) => {
              entries.forEach((entry) => {
                if ('playerId' in entry && typeof entry.playerId === 'string') {
                  connectedPlayerIds.add(entry.playerId);
                }
              });
            });
            this.onlinePlayerIdsState.set(connectedPlayerIds);
            const otherPlayerIds = new Set(connectedPlayerIds);
            if (playerId) otherPlayerIds.delete(playerId);
            this.connectedOthersCountState.set(otherPlayerIds.size);
            this.presenceReadyState.set(true);
            this.presenceErrorState.set('');
          })
          .on(
            'postgres_changes',
            { event: 'DELETE', schema: 'public', table: 'games' },
            (payload) => {
              const deletedGame = payload.old as { id?: string };
              if (deletedGame.id === gameId) void this.handleRemoteGameDeletion(gameId);
            },
          )
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'game_players',
              filter: `game_id=eq.${gameId}`,
            },
            () => {
              void this.refreshPlayers(gameId).catch((error: unknown) =>
                this.reportHeartbeatError(error),
              );
            },
          );
        this.realtimeChannel = channel;
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED' && playerId) {
            void channel.track({ playerId }).catch((error: unknown) => {
              this.presenceErrorState.set(
                error instanceof Error ? error.message : 'No se pudo comprobar quién sigue conectado.',
              );
            });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            this.presenceReadyState.set(false);
            this.onlinePlayerIdsState.set(new Set());
            this.presenceErrorState.set('No se pudo comprobar quién sigue conectado.');
          }
        });
      })
      .catch((error: unknown) => {
        if (sequence !== this.realtimeSequence) return;
        this.presenceReadyState.set(false);
        this.onlinePlayerIdsState.set(new Set());
        this.presenceErrorState.set(
          error instanceof Error ? error.message : 'No se pudo iniciar la conexión Realtime.',
        );
      });
  }

  private async handleRemoteGameDeletion(gameId: string): Promise<void> {
    if (this.gameIdState() !== gameId || this.locallyClosingGameId === gameId) return;
    let cleanupError = '';
    try {
      await this.clearActiveSession(true);
    } catch (error) {
      cleanupError = error instanceof Error ? ` ${error.message}` : ' Error al cerrar Realtime.';
    }
    this.gameState.clearSavedGame();
    this.gameState.returnToMenu();
    this.statusMessage.set(
      `La partida fue cerrada por otro jugador. Has vuelto al Lobby.${cleanupError}`,
    );
    this.roomClosedRevisionState.update((revision) => revision + 1);
  }

  private stopPolling(): void {
    this.pollingSequence += 1;
    if (this.pollingTimer !== null) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
    }
  }

  private async stopRealtime(cancelPending = true): Promise<void> {
    if (cancelPending) this.realtimeSequence += 1;
    const channel = this.realtimeChannel;
    this.realtimeChannel = null;
    if (channel && this.supabaseClient) await this.supabaseClient.removeChannel(channel);
  }

  private async persistMatchHistory(
    gameId: string,
    historyGameId: string,
    outcome: 'VICTORY' | 'DEFEAT',
  ): Promise<void> {
    const survivors = this.gameState.survivors();
    const summary: MatchHistorySurvivorSummary[] = survivors.map((survivor) => ({
      survivorId: survivor.id,
      survivorName: survivor.name,
      controlledByPlayerName: this.gameState.playerNameForSurvivor(survivor.id) ?? 'Sin asignar',
      survived: survivor.hp > 0,
      dangerLevel: this.dangerLevelForXp(survivor.xp),
      stats: { ...survivor.stats },
    }));
    const mvp = survivors.reduce<typeof survivors[number] | null>((current, survivor) => {
      if (
        !current ||
        survivor.stats.zombiesKilled > current.stats.zombiesKilled ||
        (survivor.stats.zombiesKilled === current.stats.zombiesKilled &&
          survivor.stats.xpEarned > current.stats.xpEarned)
      ) return survivor;
      return current;
    }, null);
    const record: MatchHistoryRecord = {
      id: historyGameId,
      game_id: historyGameId,
      room_code: this.roomCodeState(),
      mission_name: this.gameState.mission()?.name ?? 'Sector 01',
      outcome,
      turns_played: this.gameState.turn(),
      total_zombies_killed: survivors.reduce(
        (total, survivor) => total + survivor.stats.zombiesKilled,
        0,
      ),
      mvp_survivor_name: mvp && mvp.stats.zombiesKilled > 0 ? mvp.name : 'Sin MVP',
      summary,
      completed_at: new Date().toISOString(),
    };

    this.writeMatchHistoryBackup(
      this.mergeMatchHistory([record], this.readMatchHistoryBackup()),
    );

    await this.updateQueue;
    let remoteGame = await this.fetchGame(gameId);
    if (!remoteGame) throw new Error('La sala ya no está disponible para guardar su historial.');
    if (remoteGame.state.currentPhase !== outcome) {
      await this.pushStateUpdate(this.gameState.serializePersistedState());
      remoteGame = await this.fetchGame(gameId);
    }
    if (!remoteGame || remoteGame.state.currentPhase !== outcome) {
      throw new Error('La partida final aún no se ha sincronizado con Supabase.');
    }

    const { error } = await (await this.getClient()).rpc('record_match_history', {
      p_game_id: gameId,
      p_mission_name: record.mission_name,
      p_outcome: outcome,
      p_turns_played: record.turns_played,
      p_total_zombies_killed: record.total_zombies_killed,
      p_mvp_survivor_name: record.mvp_survivor_name,
      p_summary: summary,
    });
    if (error) {
      throw new Error(this.rpcError(error, 'No se pudo guardar el historial de la partida.'));
    }
  }

  private readMatchHistoryBackup(): MatchHistoryRecord[] {
    const raw = localStorage.getItem('dead_sector_match_history');
    if (!raw) return [];
    const records: unknown = JSON.parse(raw);
    if (!Array.isArray(records)) throw new Error('La copia local del historial no es válida.');
    return records as MatchHistoryRecord[];
  }

  private writeMatchHistoryBackup(records: MatchHistoryRecord[]): void {
    localStorage.setItem('dead_sector_match_history', JSON.stringify(records.slice(0, 100)));
  }

  private mergeMatchHistory(
    records: MatchHistoryRecord[],
    backup: MatchHistoryRecord[],
  ): MatchHistoryRecord[] {
    const byGameId = new Map(backup.map((record) => [record.game_id, record]));
    records.forEach((record) => byGameId.set(record.game_id, record));
    return [...byGameId.values()]
      .sort((left, right) => right.completed_at.localeCompare(left.completed_at))
      .slice(0, 100);
  }

  private buildPlayerLeaderboard(records: MatchHistoryRecord[]): PlayerLeaderboardEntry[] {
    const players = new Map<
      string,
      Omit<PlayerLeaderboardEntry, 'winRate' | 'unlockedAchievements'>
    >();

    for (const match of records) {
      const survivorsByPlayer = new Map<string, MatchHistorySurvivorSummary[]>();
      for (const survivor of match.summary) {
        const playerName = survivor.controlledByPlayerName.trim();
        if (!playerName) continue;
        const survivors = survivorsByPlayer.get(playerName) ?? [];
        survivors.push(survivor);
        survivorsByPlayer.set(playerName, survivors);
      }

      for (const [playerName, survivors] of survivorsByPlayer) {
        const entry = players.get(playerName) ?? {
          playerName,
          matchesPlayed: 0,
          victories: 0,
          defeats: 0,
          totalZombiesKilled: 0,
          abominationsKilled: 0,
          totalXpEarned: 0,
          mvpCount: 0,
          untouchableVictories: 0,
        };
        entry.matchesPlayed += 1;
        if (match.outcome === 'VICTORY') entry.victories += 1;
        else entry.defeats += 1;
        entry.totalZombiesKilled += survivors.reduce(
          (total, survivor) => total + survivor.stats.zombiesKilled,
          0,
        );
        entry.abominationsKilled += survivors.reduce(
          (total, survivor) => total + survivor.stats.abominationsKilled,
          0,
        );
        entry.totalXpEarned += survivors.reduce(
          (total, survivor) => total + survivor.stats.xpEarned,
          0,
        );
        if (survivors.some((survivor) => survivor.survivorName === match.mvp_survivor_name)) {
          entry.mvpCount += 1;
        }
        if (
          match.outcome === 'VICTORY' &&
          survivors.some((survivor) => survivor.survived && survivor.stats.damageTaken === 0)
        ) {
          entry.untouchableVictories += 1;
        }
        players.set(playerName, entry);
      }
    }

    return [...players.values()]
      .map((entry) => ({
        ...entry,
        winRate: entry.matchesPlayed
          ? Math.round((entry.victories / entry.matchesPlayed) * 100)
          : 0,
        unlockedAchievements: this.achievementsFor(entry),
      }))
      .sort(
        (left, right) =>
          right.victories - left.victories ||
          right.totalZombiesKilled - left.totalZombiesKilled ||
          left.playerName.localeCompare(right.playerName),
      );
  }

  private achievementsFor(
    entry: Omit<PlayerLeaderboardEntry, 'winRate' | 'unlockedAchievements'>,
  ): AchievementBadge[] {
    const earned = new Set<string>();
    if (entry.victories >= 1) earned.add('FIRST_VICTORY');
    if (entry.totalZombiesKilled >= 100) earned.add('ZOMBIE_SLAYER_100');
    if (entry.abominationsKilled >= 1) earned.add('ABOMINATION_HUNTER');
    if (entry.untouchableVictories >= 1) earned.add('UNTOUCHABLE_SURVIVOR');
    if (entry.mvpCount >= 3) earned.add('TEAM_MVP_3');
    if (entry.matchesPlayed >= 10) earned.add('VETERAN_10');
    return achievementCatalog.filter((badge) => earned.has(badge.id));
  }

  private dangerLevelForXp(xp: number): DangerLevel {
    if (xp >= 43) return 'RED';
    if (xp >= 19) return 'ORANGE';
    if (xp >= 7) return 'YELLOW';
    return 'BLUE';
  }

  private rpcError(error: { message?: string }, fallback: string): string {
    const message = error.message ?? '';
    if (message.includes('room_code_in_use')) return 'Ese código de sala ya está en uso.';
    if (message.includes('room_not_found')) return 'No se encontró una sala con ese código.';
    if (message.includes('survivor_already_claimed')) return 'Otro jugador ya controla ese superviviente.';
    if (message.includes('authentication_required')) return 'Debes iniciar sesión.';
    if (message.includes('match_not_finished')) return 'La partida final aún no se ha sincronizado con Supabase.';
    if (message.includes('forbidden_or_not_found')) return 'No tienes permiso para guardar el historial de esta sala.';
    return fallback;
  }

  private createRoomCode(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const values = crypto.getRandomValues(new Uint8Array(6));
    return Array.from(values, (value) => alphabet[value % alphabet.length]).join('');
  }
}
