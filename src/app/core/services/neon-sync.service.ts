import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { EMPTY, Subscription, catchError, firstValueFrom, interval, switchMap, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { NeonGameRow, PersistedGameState, PlayerAssignment, SyncStatus } from '../models/multiplayer.models';
import { GameStateService } from './game-state.service';

@Injectable({ providedIn: 'root' })
export class NeonSyncService {
  private readonly http = inject(HttpClient);
  private readonly gameState = inject(GameStateService);
  private pollingSubscription: Subscription | null = null;
  private updateQueue: Promise<void> = Promise.resolve();
  private updateEpoch = 0;
  private updateInProgress = false;
  private observedRevision = 0;

  private readonly roomCodeState = signal('');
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
  readonly isConnected = computed(
    () => this.roomCode().length > 0 && this.syncStatus() !== 'ERROR',
  );
  readonly statusMessage = signal('');
  readonly pollingPaused = signal(false);
  readonly isConfigured = computed(
    () => environment.neonApiUrl.trim().length > 0 && environment.neonApiKey.trim().length > 0,
  );
  readonly isInSession = computed(() => this.roomCode().length > 0);
  readonly hasControlAssignment = computed(
    () => this.gameState.controlledSurvivorIds().length > 0,
  );

  constructor() {
    this.playerIdState.set(
      typeof sessionStorage === 'undefined'
        ? null
        : sessionStorage.getItem('dead-sector-player-id'),
    );
    effect(() => {
      const revision = this.gameState.actionRevision();
      if (!this.isInSession() || revision <= this.observedRevision) return;

      const state = untracked(() => this.gameState.serializePersistedState());
      this.observedRevision = revision;
      this.syncStatusState.set('SYNCING');
      this.statusMessage.set('Guardando cambios en la sala…');
      void this.pushStateUpdate(state).catch(() => undefined);
    });
  }

  /** Crea una sala en Neon y activa la sincronización de su estado inicial. */
  async createRoom(playerName: string, initialState: PersistedGameState): Promise<string> {
    this.assertConfigured();
    const playerId = this.getPlayerId();
    const player: PlayerAssignment = {
      playerId,
      playerName: playerName.trim(),
      controlledSurvivorIds: [],
      lastSeenAt: new Date().toISOString(),
    };
    const roomCode = this.createRoomCode();
    const row: NeonGameRow = {
      room_code: roomCode,
      version: 1,
      players: [player],
      state: initialState,
    };

    this.syncStatusState.set('SYNCING');
    this.statusMessage.set('Creando sala cooperativa…');
    let created: NeonGameRow;
    try {
      created = this.normalizeRows(
        await firstValueFrom(this.http.post<NeonGameRow | NeonGameRow[]>(
          this.gamesUrl(),
          row,
          { headers: this.getHeaders(roomCode) },
        )),
      )[0] ?? row;
    } catch (error) {
      this.syncStatusState.set('ERROR');
      this.statusMessage.set(this.errorMessage(error, 'No se pudo crear la sala.'));
      throw new Error(this.statusMessage());
    }

    this.activateSession(created, playerId);
    this.statusMessage.set(`Sala ${roomCode} creada. Elige los supervivientes de tu equipo.`);
    return roomCode;
  }

  /** Mantiene compatibilidad con el Lobby actual y crea la sala desde el estado local. */
  createGame(playerName: string): Promise<string> {
    return this.createRoom(playerName, this.gameState.serializePersistedState());
  }

  /** Busca una sala y registra o actualiza al jugador actual en ella. */
  async joinRoom(roomCodeInput: string, playerName: string): Promise<string[]> {
    this.assertConfigured();
    const roomCode = roomCodeInput.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
      throw new Error('El código de sala debe tener seis letras o números.');
    }

    this.syncStatusState.set('SYNCING');
    this.statusMessage.set(`Buscando sala ${roomCode}…`);
    let rows: NeonGameRow[];
    try {
      rows = await this.fetchRoom(roomCode);
    } catch (error) {
      this.syncStatusState.set('ERROR');
      this.statusMessage.set(this.errorMessage(error, 'No se pudo consultar la sala.'));
      throw new Error(this.statusMessage());
    }
    const row = rows[0];
    if (!row) {
      this.syncStatusState.set('ERROR');
      this.statusMessage.set('No se encontró una sala con ese código.');
      throw new Error(this.statusMessage());
    }

    const playerId = this.getPlayerId();
    const currentPlayers = [...row.players];
    const currentPlayer = currentPlayers.find((player) => player.playerId === playerId);
    if (currentPlayer) {
      currentPlayer.playerName = playerName.trim();
      currentPlayer.lastSeenAt = new Date().toISOString();
    } else {
      currentPlayers.push({
        playerId,
        playerName: playerName.trim(),
        controlledSurvivorIds: [],
        lastSeenAt: new Date().toISOString(),
      });
    }

    const updated = await this.patchWithRetry(row, currentPlayers, row.state);
    this.activateSession(updated, playerId);
    this.statusMessage.set(`Conectado a la sala ${roomCode}. Elige los supervivientes de tu equipo.`);
    return this.gameState.controlledSurvivorIds();
  }

  /** Reanuda la sala guardada en sessionStorage, si el jugador sigue asignado. */
  async resumeSession(): Promise<boolean> {
    const roomCode = sessionStorage.getItem('dead-sector-room-code');
    const playerId = sessionStorage.getItem('dead-sector-player-id');
    if (!roomCode || !playerId || !this.isConfigured()) return false;

    this.syncStatusState.set('SYNCING');
    try {
      const row = (await this.fetchRoom(roomCode))[0];
      if (!row?.players.some((player) => player.playerId === playerId)) {
        sessionStorage.removeItem('dead-sector-room-code');
        this.syncStatusState.set('IDLE');
        return false;
      }
      this.activateSession(row, playerId);
      this.statusMessage.set(`Partida recuperada · sala ${roomCode}.`);
      return true;
    } catch (error) {
      this.syncStatusState.set('ERROR');
      this.statusMessage.set(this.errorMessage(error, 'No se pudo recuperar la sala.'));
      throw error;
    }
  }

  /** Alias para el flujo existente del Lobby. */
  joinGame(roomCode: string, playerName: string): Promise<string[]> {
    return this.joinRoom(roomCode, playerName);
  }

  /** Añade un superviviente a la asignación del jugador actual. */
  assignSurvivor(survivorId: string): Promise<void> {
    return this.claimSurvivor(survivorId, true);
  }

  /** Reclama o libera un superviviente y sincroniza la asignación del jugador. */
  async claimSurvivor(survivorId: string, claim = true): Promise<void> {
    const assignment = this.localAssignment();
    const nextIds = new Set(assignment.controlledSurvivorIds);
    if (claim) nextIds.add(survivorId);
    else nextIds.delete(survivorId);
    await this.claimSurvivors([...nextIds]);
  }

  /** Valida que los supervivientes no pertenezcan a otro jugador antes de asignarlos. */
  async claimSurvivors(survivorIds: string[]): Promise<void> {
    const row = await this.fetchCurrentRoom();
    const player = row.players.find(
      (candidate) => candidate.playerId === this.gameState.localPlayerId(),
    );
    if (!player) throw new Error('No se encontró tu jugador en esta sala. Vuelve a unirte.');

    const uniqueIds = [...new Set(survivorIds)];
    for (const survivorId of uniqueIds) {
      const owner = row.players.find((candidate) =>
        candidate.controlledSurvivorIds.includes(survivorId),
      );
      if (owner && owner.playerId !== player.playerId) {
        throw new Error('Otro jugador ya controla uno de los supervivientes seleccionados.');
      }
    }

    const players = row.players.map((candidate) => ({
      ...candidate,
      controlledSurvivorIds:
        candidate.playerId === player.playerId
          ? uniqueIds
          : candidate.controlledSurvivorIds.filter((id) => !uniqueIds.includes(id)),
      lastSeenAt:
        candidate.playerId === player.playerId
          ? new Date().toISOString()
          : candidate.lastSeenAt,
    }));
    const updated = await this.patchWithRetry(row, players, row.state);
    this.activateSession(updated, player.playerId);
    if (uniqueIds.length > 0) this.gameState.activateSurvivor(uniqueIds[0]);
    this.statusMessage.set('Equipo asignado. La partida está lista.');
  }

  pausePolling(paused: boolean): void {
    this.pollingPaused.set(paused);
  }

  leaveSession(): void {
    this.stopPolling();
    this.updateEpoch += 1;
    this.roomCodeState.set('');
    this.localVersionState.set(0);
    this.playersState.set([]);
    this.syncStatusState.set('IDLE');
    this.statusMessage.set('');
    this.pollingPaused.set(false);
    this.gameState.localPlayerId.set(null);
    this.gameState.playerAssignments.set([]);
    sessionStorage.removeItem('dead-sector-room-code');
  }

  ownerName(survivorId: string): string | null {
    return this.gameState.playerNameForSurvivor(survivorId);
  }

  /**
   * Guarda un estado mediante comparación optimista de versión.
   * Las escrituras se serializan para evitar que dos acciones locales usen la misma versión.
   */
  pushStateUpdate(newState: PersistedGameState): Promise<void> {
    const epoch = this.updateEpoch;
    const operation = this.updateQueue.then(() =>
      epoch === this.updateEpoch ? this.persistStateUpdate(newState) : undefined,
    );
    this.updateQueue = operation.catch(() => undefined);
    return operation;
  }

  private async persistStateUpdate(newState: PersistedGameState): Promise<void> {
    if (!this.isInSession()) throw new Error('No hay una sala cooperativa activa.');

    this.updateInProgress = true;
    this.syncStatusState.set('SYNCING');
    try {
      const rows = await this.patchRoom(
        this.roomCode(),
        this.localVersion(),
        this.players(),
        newState,
      );
      const updated = rows[0];
      if (!updated) {
        await this.handleVersionConflict();
        return;
      }

      this.localVersionState.set(updated.version);
      this.playersState.set(updated.players);
      this.gameState.playerAssignments.set(updated.players);
      this.syncStatusState.set('IDLE');
      this.statusMessage.set(`Sincronizado · versión ${updated.version}.`);
    } catch (error) {
      if (this.isConflict(error)) {
        await this.handleVersionConflict();
      } else {
        this.syncStatusState.set('ERROR');
        this.statusMessage.set(this.errorMessage(error, 'No se pudieron guardar los cambios en Neon.'));
        throw error;
      }
    } finally {
      this.updateInProgress = false;
    }
  }

  /** Descarta la escritura local en conflicto y carga inmediatamente el estado remoto más reciente. */
  private async handleVersionConflict(): Promise<void> {
    this.updateEpoch += 1;
    try {
      const latest = (await this.fetchRoom(this.roomCode()))[0];
      if (latest) this.applyRemoteRow(latest);
    } catch (error) {
      this.syncStatusState.set('ERROR');
      this.statusMessage.set(this.errorMessage(error, 'Conflicto de versión; no se pudo recargar la sala.'));
      return;
    }
    this.syncStatusState.set('CONFLICT');
    this.statusMessage.set('Otro jugador guardó primero. Se ha cargado la versión más reciente de la sala.');
  }

  private async patchWithRetry(
    row: NeonGameRow,
    players: PlayerAssignment[],
    state: PersistedGameState,
  ): Promise<NeonGameRow> {
    const rows = await this.patchRoom(row.room_code, row.version, players, state);
    if (rows[0]) return rows[0];
    throw new Error('La sala cambió mientras se actualizaba. Vuelve a intentarlo.');
  }

  private async patchRoom(
    roomCode: string,
    expectedVersion: number,
    players: PlayerAssignment[],
    state: PersistedGameState,
  ): Promise<NeonGameRow[]> {
    const url = `${this.gamesUrl()}?room_code=eq.${encodeURIComponent(roomCode)}&version=eq.${expectedVersion}&select=*`;
    return this.normalizeRows(
      await firstValueFrom(this.http.patch<NeonGameRow | NeonGameRow[]>(
        url,
        { version: expectedVersion + 1, players, state, updated_at: new Date().toISOString() },
        { headers: this.getHeaders(roomCode) },
      )),
    );
  }

  /** Inicia el sondeo periódico de la sala activa; omite lecturas durante una escritura local. */
  private startPolling(): void {
    this.stopPolling();
    this.pollingSubscription = interval(1500)
      .pipe(
        switchMap(() => {
          if (this.pollingPaused() || this.syncStatus() === 'SYNCING' || !this.isInSession()) {
            return EMPTY;
          }
          const roomCode = this.roomCode();
          return this.http
            .get<NeonGameRow | NeonGameRow[]>(
              `${this.gamesUrl()}?room_code=eq.${encodeURIComponent(roomCode)}&select=version,players,state`,
              {
                headers: this.getHeaders(roomCode),
              },
            )
            .pipe(
              tap((response) => {
                const row = this.normalizeRows(response, roomCode)[0];
                if (row && row.version > this.localVersion()) this.applyRemoteRow(row);
                else if (row) this.syncStatusState.set('IDLE');
              }),
              catchError((error: unknown) => {
                this.syncStatusState.set('ERROR');
                this.statusMessage.set(this.errorMessage(error, 'Se perdió la conexión con la sala.'));
                return EMPTY;
              }),
            );
        }),
      )
      .subscribe();
  }

  private activateSession(row: NeonGameRow, playerId: string): void {
    this.updateEpoch += 1;
    this.roomCodeState.set(row.room_code);
    this.playerIdState.set(playerId);
    this.localVersionState.set(row.version);
    this.playersState.set(row.players);
    this.gameState.localPlayerId.set(playerId);
    this.gameState.playerAssignments.set(row.players);
    this.gameState.applyPersistedState(row.state);
    if (
      this.gameState.pendingFoundItem() === null &&
      !this.gameState.canControlSurvivor(this.gameState.activeSurvivorId())
    ) {
      const firstControlledId = this.gameState.controlledSurvivorIds()[0];
      if (firstControlledId) this.gameState.activateSurvivor(firstControlledId);
    }
    this.observedRevision = this.gameState.actionRevision();
    this.updateQueue = Promise.resolve();
    this.syncStatusState.set('IDLE');
    sessionStorage.setItem('dead-sector-room-code', row.room_code);
    this.startPolling();
  }

  private applyRemoteRow(row: NeonGameRow): void {
    this.localVersionState.set(row.version);
    this.playersState.set(row.players);
    this.gameState.playerAssignments.set(row.players);
    this.gameState.applyPersistedState(row.state);
    if (
      this.gameState.pendingFoundItem() === null &&
      !this.gameState.canControlSurvivor(this.gameState.activeSurvivorId())
    ) {
      const firstControlledId = this.gameState.controlledSurvivorIds()[0];
      if (firstControlledId) this.gameState.activateSurvivor(firstControlledId);
    }
    this.syncStatusState.set('IDLE');
    this.statusMessage.set(`Cambios recibidos · versión ${row.version}.`);
  }

  private async fetchCurrentRoom(): Promise<NeonGameRow> {
    const row = (await this.fetchRoom(this.roomCode()))[0];
    if (!row) throw new Error('La sala ya no está disponible.');
    if (row.version > this.version()) this.applyRemoteRow(row);
    return row;
  }

  private async fetchRoom(roomCode: string): Promise<NeonGameRow[]> {
    return this.normalizeRows(
      await firstValueFrom(this.http.get<NeonGameRow | NeonGameRow[]>(
        this.roomUrl(roomCode),
        { headers: this.getHeaders(roomCode) },
      )),
    );
  }

  private localAssignment(): PlayerAssignment {
    const assignment = this.gameState.playerAssignments().find(
      (player) => player.playerId === this.gameState.localPlayerId(),
    );
    if (!assignment) throw new Error('No se encontró tu jugador en esta sala.');
    return assignment;
  }

  private getPlayerId(): string {
    const key = 'dead-sector-player-id';
    const existing = sessionStorage.getItem(key);
    if (existing) {
      this.playerIdState.set(existing);
      return existing;
    }
    const playerId = globalThis.crypto?.randomUUID?.() ??
      `player-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(key, playerId);
    this.playerIdState.set(playerId);
    return playerId;
  }

  private createRoomCode(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const values = new Uint8Array(6);
    globalThis.crypto.getRandomValues(values);
    return Array.from(values, (value) => alphabet[value % alphabet.length]).join('');
  }

  private normalizeRows(
    response: NeonGameRow | NeonGameRow[] | null,
    roomCodeFallback?: string,
  ): NeonGameRow[] {
    const rows = Array.isArray(response) ? response : response ? [response] : [];
    return rows
      .map((row) => ({
        ...row,
        room_code: typeof row.room_code === 'string' ? row.room_code : roomCodeFallback ?? '',
      }))
      .filter(
        (row) =>
          typeof row.room_code === 'string' &&
          Number.isInteger(row.version) &&
          Array.isArray(row.players) &&
          row.players.every(
            (player) =>
              typeof player.playerId === 'string' &&
              typeof player.playerName === 'string' &&
              Array.isArray(player.controlledSurvivorIds),
          ) &&
          row.state !== null &&
          typeof row.state === 'object' &&
          Array.isArray(row.state.survivors) &&
          Array.isArray(row.state.zombies) &&
          Array.isArray(row.state.zones) &&
          Array.isArray(row.state.combatLog),
      );
  }

  /** Construye las cabeceras REST y añade el código de sala para el contexto de RLS. */
  private getHeaders(roomCode: string): HttpHeaders {
    return new HttpHeaders({
      apikey: environment.neonApiKey,
      Authorization: `Bearer ${environment.neonApiKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      'x-room-code': roomCode.toUpperCase(),
    });
  }

  private gamesUrl(): string {
    return `${environment.neonApiUrl.replace(/\/+$/, '')}/games`;
  }

  private roomUrl(roomCode: string): string {
    return `${this.gamesUrl()}?room_code=eq.${encodeURIComponent(roomCode)}&select=*`;
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new Error('Configura la URL de Neon Data API y un JWT de acceso para habilitar las salas.');
    }
  }

  private isConflict(error: unknown): boolean {
    return error instanceof HttpErrorResponse && (error.status === 409 || error.status === 412);
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (error instanceof Error && error.message) return error.message;
    if (error instanceof HttpErrorResponse) {
      return error.status === 0
        ? 'No se pudo conectar con Neon. Comprueba la URL, CORS y tu conexión.'
        : `${fallback} (HTTP ${error.status}).`;
    }
    return fallback;
  }

  private stopPolling(): void {
    this.pollingSubscription?.unsubscribe();
    this.pollingSubscription = null;
  }
}
