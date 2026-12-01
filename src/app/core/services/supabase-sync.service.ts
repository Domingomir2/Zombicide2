import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { EMPTY, Subscription, interval, switchMap, catchError, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
  PersistedGameState,
  PlayerAssignment,
  SyncStatus,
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

@Injectable({ providedIn: 'root' })
export class SupabaseSyncService {
  private readonly gameState = inject(GameStateService);
  private readonly supabase: SupabaseClient = createClient(
    environment.supabaseUrl,
    environment.supabasePublishableKey,
  );
  private pollingSubscription: Subscription | null = null;
  private realtimeChannel: RealtimeChannel | null = null;
  private updateQueue: Promise<void> = Promise.resolve();
  private updateEpoch = 0;
  private observedRevision = 0;

  private readonly roomCodeState = signal('');
  private readonly gameIdState = signal<string | null>(null);
  private readonly playerIdState = signal<string | null>(null);
  private readonly localVersionState = signal(0);
  private readonly playersState = signal<PlayerAssignment[]>([]);
  private readonly syncStatusState = signal<SyncStatus>('IDLE');
  readonly roomCode = this.roomCodeState.asReadonly();
  readonly playerId = this.playerIdState.asReadonly();
  readonly localVersion = this.localVersionState.asReadonly();
  readonly version = this.localVersion;
  readonly players = this.playersState.asReadonly();
  readonly syncStatus = this.syncStatusState.asReadonly();
  readonly statusMessage = signal('');
  readonly pollingPaused = signal(false);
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

  constructor() {
    effect(() => {
      const revision = this.gameState.actionRevision();
      if (!this.isInSession() || revision <= this.observedRevision) return;
      const state = untracked(() => this.gameState.serializePersistedState());
      this.observedRevision = revision;
      this.syncStatusState.set('SYNCING');
      this.statusMessage.set('Guardando cambios en Supabase…');
      void this.pushStateUpdate(state).catch(() => undefined);
    });

    void this.restoreSignedSession();
  }

  readonly auth = {
    signIn: async (email: string, password: string) => {
      const { error } = await this.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    signUp: async (email: string, password: string) => {
      const { error } = await this.supabase.auth.signUp({ email, password });
      if (error) throw error;
    },
    signOut: async () => {
      await this.supabase.auth.signOut();
    },
  };

  get isAuthenticated(): boolean {
    return this.playerIdState() !== null;
  }

  async initializeAuth(): Promise<void> {
    const { data } = await this.supabase.auth.getSession();
    this.playerIdState.set(data.session?.user.id ?? null);
  }

  async createRoom(playerName: string, initialState: PersistedGameState): Promise<string> {
    await this.requireAuth();
    const roomCode = this.createRoomCode();
    const { data, error } = await this.supabase.rpc('create_game', {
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
    const { data, error } = await this.supabase.rpc('join_game', {
      p_room_code: roomCode,
      p_player_name: playerName.trim(),
    });
    if (error) throw new Error(this.rpcError(error, 'No se pudo unir a la sala.'));

    await this.activateSession(roomCode, data as string);
    return this.gameState.controlledSurvivorIds();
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
    const { error } = await this.supabase.rpc('claim_survivor', {
      p_game_id: gameId,
      p_survivor_id: survivorId,
      p_claim: claim,
    });
    if (error) throw new Error(this.rpcError(error, 'No se pudo actualizar la asignación.'));
    await this.refreshSession();
  }

  async claimSurvivors(survivorIds: string[]): Promise<void> {
    for (const survivorId of survivorIds) {
      await this.claimSurvivor(survivorId, true);
    }
  }

  pausePolling(paused: boolean): void {
    this.pollingPaused.set(paused);
  }

  leaveSession(): void {
    const gameId = this.gameIdState();
    if (gameId) void this.supabase.rpc('leave_game', { p_game_id: gameId });
    this.updateEpoch += 1;
    this.stopPolling();
    this.stopRealtime();
    this.roomCodeState.set('');
    this.gameIdState.set(null);
    this.localVersionState.set(0);
    this.playersState.set([]);
    this.syncStatusState.set('IDLE');
    this.statusMessage.set('');
    this.gameState.localPlayerId.set(null);
    this.gameState.playerAssignments.set([]);
  }

  pushStateUpdate(newState: PersistedGameState): Promise<void> {
    const epoch = this.updateEpoch;
    const operation = this.updateQueue.then(() =>
      epoch === this.updateEpoch ? this.persistStateUpdate(newState) : undefined,
    );
    this.updateQueue = operation.catch(() => undefined);
    return operation;
  }

  ownerName(survivorId: string): string | null {
    return this.gameState.playerNameForSurvivor(survivorId);
  }

  async resumeSession(): Promise<boolean> {
    return this.initializeAuth().then(() => this.isAuthenticated);
  }

  private async restoreSignedSession(): Promise<void> {
    await this.initializeAuth();
  }

  private async requireAuth(): Promise<void> {
    await this.initializeAuth();
    if (!this.playerIdState()) {
      throw new Error('Inicia sesión con Email/Contraseña para usar las salas.');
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
    this.startPolling();
    this.startRealtime(gameId);
  }

  private async refreshSession(): Promise<void> {
    const gameId = this.gameIdState();
    if (!gameId) return;
    const game = await this.fetchGame(gameId);
    if (!game) throw new Error('La sala ya no está disponible.');
    await this.applyGame(game);
  }

  private async fetchGame(gameId: string): Promise<GameRecord | null> {
    const { data, error } = await this.supabase
      .from('games')
      .select('id,room_code,version,state,updated_at')
      .eq('id', gameId)
      .maybeSingle();
    if (error) throw error;
    return data as GameRecord | null;
  }

  private async fetchPlayers(gameId: string): Promise<PlayerAssignment[]> {
    const { data, error } = await this.supabase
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

  private async applyGame(game: GameRecord): Promise<void> {
    const players = await this.fetchPlayers(game.id);
    this.localVersionState.set(game.version);
    this.playersState.set(players);
    this.playerIdState.set((await this.supabase.auth.getUser()).data.user?.id ?? null);
    this.gameState.localPlayerId.set(this.playerIdState());
    this.gameState.playerAssignments.set(players);
    this.gameState.applyPersistedState(game.state);
  }

  private async persistStateUpdate(newState: PersistedGameState): Promise<void> {
    const gameId = this.gameIdState();
    if (!gameId) throw new Error('No hay una sala activa.');
    const { data, error } = await this.supabase.rpc('update_game_state', {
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
    this.pollingSubscription = interval(1500)
      .pipe(
        switchMap(() => {
          if (
            this.pollingPaused() ||
            this.syncStatus() === 'SYNCING' ||
            !this.gameIdState()
          ) return EMPTY;
          return this.fetchGame(this.gameIdState()!).then((game) => game);
        }),
        tap((game) => {
          if (game && game.version > this.localVersion()) {
            void this.applyGame(game);
          }
        }),
        catchError(() => {
          this.syncStatusState.set('ERROR');
          this.statusMessage.set('Se perdió la conexión con la sala.');
          return EMPTY;
        }),
      )
      .subscribe();
  }

  private startRealtime(gameId: string): void {
    this.stopRealtime();
    this.realtimeChannel = this.supabase
      .channel(`room:${gameId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
        (payload) => {
          const game = payload.new as GameRecord;
          if (game.version > this.localVersion()) void this.applyGame(game);
        },
      )
      .subscribe();
  }

  private stopPolling(): void {
    this.pollingSubscription?.unsubscribe();
    this.pollingSubscription = null;
  }

  private stopRealtime(): void {
    if (this.realtimeChannel) void this.supabase.removeChannel(this.realtimeChannel);
    this.realtimeChannel = null;
  }

  private rpcError(error: { message?: string }, fallback: string): string {
    const message = error.message ?? '';
    if (message.includes('room_code_in_use')) return 'Ese código de sala ya está en uso.';
    if (message.includes('room_not_found')) return 'No se encontró una sala con ese código.';
    if (message.includes('survivor_already_claimed')) return 'Otro jugador ya controla ese superviviente.';
    if (message.includes('authentication_required')) return 'Debes iniciar sesión.';
    return fallback;
  }

  private createRoomCode(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const values = crypto.getRandomValues(new Uint8Array(6));
    return Array.from(values, (value) => alphabet[value % alphabet.length]).join('');
  }
}
