import {
  Component,
  ChangeDetectionStrategy,
  computed,
  inject,
  Injector,
  OnInit,
  output,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import type {
  Survivor,
  SurvivorCatalogEntry,
  SurvivorPackId,
} from '../../core/models/entity.models';
import type { Mission } from '../../core/models/game.models';
import type { MissionDefinition } from '../../core/models/multiplayer.models';
import { GameStateService } from '../../core/services/game-state.service';
import { MissionGeneratorService } from '../../core/services/mission-generator.service';
import { MissionService } from '../../core/services/mission.service';
import { SupabaseSyncService } from '../../core/services/supabase-sync.service';
import { ZombieCatalogService } from '../../core/services/zombie-catalog.service';
import type { SurvivorCatalogService } from '../../core/services/survivor-catalog.service';
import { MissionEditorComponent } from '../mission-editor/mission-editor.component';
import { SurvivorEditorComponent } from '../survivor-editor/survivor-editor.component';
import { ZombieEditorComponent } from '../zombie-editor/zombie-editor.component';
import {
  MissionBriefingModalComponent,
  type MissionBriefingData,
} from '../hud/mission-briefing-modal/mission-briefing-modal.component';
import { SkillGlossaryModalComponent } from '../hud/skill-glossary-modal/skill-glossary-modal.component';
import { LobbyLeaderboardComponent } from './lobby-leaderboard/lobby-leaderboard.component';
import { LobbySurvivorCardComponent } from './lobby-survivor-card/lobby-survivor-card.component';
import { LobbyCreateRoomComponent } from './lobby-create-room/lobby-create-room.component';
import type { LobbySetupAction, LobbySetupView } from './lobby-setup.models';

@Component({
  selector: 'app-lobby',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LobbyLeaderboardComponent,
    LobbyCreateRoomComponent,
    LobbySurvivorCardComponent,
    MissionEditorComponent,
    SurvivorEditorComponent,
    ZombieEditorComponent,
    MissionBriefingModalComponent,
    SkillGlossaryModalComponent,
  ],
  templateUrl: './lobby.component.html',
  styleUrls: [
    './lobby.component.css',
    './lobby-missions.css',
    './lobby-room.css',
    './lobby-catalog.css',
    './lobby-survivor-pack.css',
  ],
  encapsulation: ViewEncapsulation.None,
})
export class LobbyComponent implements OnInit {
  protected readonly state = inject(GameStateService);
  protected readonly sync = inject(SupabaseSyncService);
  private readonly zombieCatalog = inject(ZombieCatalogService);
  private readonly injector = inject(Injector);
  protected readonly survivorCatalog = signal<SurvivorCatalogService | null>(null);
  private readonly missionGenerator = inject(MissionGeneratorService);
  private readonly missionService = inject(MissionService);
  protected readonly missions = this.missionService.missionCatalog;
  protected readonly missionCatalogTab = signal<'OFFICIAL' | 'CUSTOM'>('OFFICIAL');
  protected readonly missionSearchQuery = signal('');
  protected readonly officialMissions = computed(() => {
    const query = this.normalizeMissionSearch(this.missionSearchQuery());
    return this.missions().filter((mission) =>
      mission.isPredefined === true &&
      (!query || this.normalizeMissionSearch(`${mission.name} ${mission.description}`).includes(query)),
    );
  });
  protected readonly customMissions = computed(() => {
    const query = this.normalizeMissionSearch(this.missionSearchQuery());
    return this.missions().filter((mission) =>
      mission.isPredefined === false &&
      (!query || this.normalizeMissionSearch(`${mission.name} ${mission.description}`).includes(query)),
    );
  });
  protected readonly playerName = signal('');
  private readonly playerNameEdited = signal(false);
  protected readonly showMissionEditor = signal(false);
  protected readonly showSurvivorEditor = signal(false);
  protected readonly showZombieEditor = signal(false);
  protected readonly skillGlossaryOpen = signal(false);
  protected readonly editingSurvivor = signal<SurvivorCatalogEntry | null>(null);
  protected readonly editingMission = signal<MissionDefinition | null>(null);
  protected readonly selectedMissionId = signal('sector-4');
  protected readonly missionBriefingOpen = signal(false);
  private readonly proceduralMission = signal<Mission | null>(null);
  protected readonly roomCodeInput = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly authBusy = signal(false);
  protected readonly isAuthenticated = signal(false);
  protected readonly busy = signal(false);
  protected readonly errorMessage = signal('');
  protected readonly isSyncingMissions = signal(false);
  protected readonly missionSyncMessage = signal('');
  protected readonly activeLobbyTab = signal<'operations' | 'history'>('operations');
  protected readonly claimedSurvivorIds = computed(
    () => new Set(this.sync.players().flatMap((player) => player.controlledSurvivorIds)),
  );
  protected readonly lobbySurvivorRoster = computed(
    () => this.state.createLobbySurvivorRoster(),
  );
  protected readonly survivorPackTab = signal<SurvivorPackId>('STANDARD');
  protected readonly survivorPackTabs = computed(
    () => this.survivorCatalog()?.packs() ?? ['STANDARD', 'HALLOWEEN'],
  );
  protected readonly isJoiningStartedMatch = computed(() =>
    this.sync.isInSession() &&
    this.state.survivors().length > 0 &&
    this.state.status() !== 'START',
  );
  protected readonly selectableSurvivors = computed(() => {
    if (this.isJoiningStartedMatch()) {
      const survivors = this.state.survivors();
      const turnOrder = this.state.turnOrder();
      if (turnOrder.length === 0) return survivors;
      const turnPositions = new Map(turnOrder.map((survivorId, index) => [survivorId, index]));
      return survivors
        .map((survivor, index) => ({ survivor, index }))
        .sort((left, right) =>
          (turnPositions.get(left.survivor.id) ?? turnOrder.length) -
            (turnPositions.get(right.survivor.id) ?? turnOrder.length) ||
          left.index - right.index,
        )
        .map(({ survivor }) => survivor);
    }

    return this.lobbySurvivorRoster().filter(
      (survivor) => (survivor.packId ?? 'STANDARD') === this.survivorPackTab(),
    );
  });
  protected readonly claimedSurvivors = computed(() => {
    const claimedIds = this.claimedSurvivorIds();
    return this.selectableSurvivors().filter((survivor) => claimedIds.has(survivor.id));
  });
  protected readonly claimedSurvivorCount = computed(() => this.claimedSurvivorIds().size);
  protected readonly missionBriefing = computed<MissionBriefingData | null>(() => {
    if (this.sync.isInSession() && this.state.mission()) {
      const meta = this.state.missionMeta();
      if (!meta) return null;
      return {
        ...meta,
        zones: this.state.mission()?.zones ?? this.state.zones(),
        notes: this.state.mission()?.notes ?? this.state.notes(),
        exitStartsLocked: this.state.mission()?.exitStartsLocked,
        activeSurvivorCount: this.claimedSurvivorCount(),
        activeSurvivorLabel: 'Asignados ahora',
      };
    }
    if (this.selectedMissionId() === 'procedural-mission') {
      const mission = this.proceduralMission();
      if (!mission) return null;
      return {
        id: mission.id,
        name: mission.name,
        description: mission.description,
        story: mission.story,
        survivorCount: mission.survivorCount ?? 2,
        victoryRules: mission.victoryRules,
        zones: mission.zones ?? [],
        notes: mission.notes ?? [],
        exitStartsLocked: mission.exitStartsLocked,
      };
    }
    const mission = this.selectedMission();
    return { ...mission, zones: mission.zones };
  });
  protected readonly missionSurvivorLimit = computed(
    () => this.state.mission()?.survivorCount ?? 2,
  );
  protected readonly survivorProgressChoices = signal<Record<string, boolean>>({});
  protected readonly setupView = computed<LobbySetupView>(() => ({
    isAuthenticated: this.isAuthenticated(),
    isSuperAdmin: this.sync.isSuperAdmin(),
    authBusy: this.authBusy(),
    email: this.email(),
    password: this.password(),
    playerName: this.playerName(),
    selectedMissionId: this.selectedMissionId(),
    missions: this.missions(),
    missionCatalogTab: this.missionCatalogTab(),
    missionSyncMessage: this.missionSyncMessage(),
    isSyncingMissions: this.isSyncingMissions(),
    missionSearchQuery: this.missionSearchQuery(),
    officialMissions: this.officialMissions(),
    customMissions: this.customMissions(),
    busy: this.busy(),
    isConfigured: this.sync.isConfigured(),
    errorMessage: this.errorMessage(),
    roomCodeInput: this.roomCodeInput(),
    hasSavedGame: this.state.hasSavedGame(),
  }));
  readonly enteredBoard = output<void>();

  ngOnInit(): void {
    this.restorePlayerName(null, null);
    void this.initializeLobby().catch((error: unknown) => {
      this.errorMessage.set(this.messageFor(error));
    });
    void this.restoreRoom();
  }

  private async initializeLobby(): Promise<void> {
    let identity: { userId: string | null; email: string | null };
    try {
      identity = await this.sync.initializeAuth();
    } catch (error) {
      this.missions.set(await this.missionService.loadPredefinedMissions());
      await this.zombieCatalog.loadCatalog();
      this.errorMessage.set(this.messageFor(error));
      return;
    }
    this.isAuthenticated.set(this.sync.isAuthenticated);
    this.restorePlayerName(identity.userId, identity.email);
    await this.loadSurvivorCatalog();
    await this.zombieCatalog.loadCatalog();
    await this.refreshMissions();
    await this.loadPlayerSurvivors();
  }

  private async refreshMissions(): Promise<void> {
    try {
      const missions = await this.missionService.loadMissions();
      this.missions.set(missions);
      if (!missions.some((mission) => mission.id === this.selectedMissionId())) {
        this.selectedMissionId.set(missions[0]?.id ?? this.defaultMission.id);
      }
    } catch (error) {
      const missions = await this.missionService.loadPredefinedMissions();
      this.missions.set(missions);
      this.selectedMissionId.set(missions[0]?.id ?? this.defaultMission.id);
      throw error;
    }
  }

  protected createMission(): void {
    this.editingMission.set(null);
    this.showMissionEditor.set(true);
  }

  protected editMission(mission: MissionDefinition): void {
    if (mission.isPredefined) return;
    this.editingMission.set(mission);
    this.showMissionEditor.set(true);
  }

  protected editOfficialMission(mission: MissionDefinition): void {
    if (!this.sync.isSuperAdmin() || !mission.isPredefined) return;
    this.editingMission.set(mission);
    this.showMissionEditor.set(true);
  }

  protected openSurvivorEditor(): void {
    if (!this.sync.isSuperAdmin()) return;
    this.skillGlossaryOpen.set(false);
    this.editingSurvivor.set(null);
    this.showSurvivorEditor.set(true);
  }

  protected openZombieEditor(): void {
    if (!this.sync.isSuperAdmin()) return;
    this.showSurvivorEditor.set(false);
    this.skillGlossaryOpen.set(false);
    this.showZombieEditor.set(true);
  }

  protected editSurvivor(id: string): void {
    if (!this.sync.isSuperAdmin()) return;
    const profile = this.survivorCatalog()?.find(id);
    if (!profile) return;
    this.skillGlossaryOpen.set(false);
    this.editingSurvivor.set(profile);
    this.showSurvivorEditor.set(true);
  }

  protected survivorCatalogChanged(): void {
    const catalog = this.survivorCatalog()?.catalog();
    if (catalog) this.state.setSurvivorCatalog(catalog);
    this.showSurvivorEditor.set(false);
    this.editingSurvivor.set(null);
  }

  protected survivorCountForPack(packId: string): number {
    return this.lobbySurvivorRoster().filter((survivor) =>
      (survivor.packId ?? 'STANDARD') === packId,
    ).length;
  }

  private async loadSurvivorCatalog(): Promise<void> {
    const { SurvivorCatalogService } = await import(
      '../../core/services/survivor-catalog.service'
    );
    const service = this.injector.get(SurvivorCatalogService);
    this.survivorCatalog.set(service);
    await service.loadCatalog();
    this.state.setSurvivorCatalog(service.catalog());
  }

  protected survivorPackLabel(packId: string): string {
    if (packId === 'STANDARD') return 'Estándar';
    if (packId === 'HALLOWEEN') return 'Halloween';
    return packId;
  }

  protected async cloneMission(mission: MissionDefinition): Promise<void> {
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      const clone = await this.missionService.clonePredefinedMission(mission);
      this.editingMission.set(clone);
      this.showMissionEditor.set(true);
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async syncOfficialMissions(): Promise<void> {
    if (this.isSyncingMissions()) return;
    this.isSyncingMissions.set(true);
    this.errorMessage.set('');
    this.missionSyncMessage.set('');
    try {
      const synchronizedCount = await this.missionService.syncOfficialMissions(true);
      this.missionSyncMessage.set(
        `Catálogo oficial actualizado: ${synchronizedCount} misiones sincronizadas.`,
      );
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.isSyncingMissions.set(false);
    }
  }

  protected missionSaved(mission: MissionDefinition): void {
    this.missions.update((missions) => [
      ...missions.filter((candidate) => candidate.id !== mission.id),
      mission,
    ]);
    this.selectedMissionId.set(mission.id);
    this.missionCatalogTab.set(mission.isPredefined ? 'OFFICIAL' : 'CUSTOM');
    this.showMissionEditor.set(false);
    this.editingMission.set(null);
  }

  protected selectCatalogMission(mission: MissionDefinition): void {
    this.selectedMissionId.set(mission.id);
    this.proceduralMission.set(null);
  }

  protected showMissionDetails(mission: MissionDefinition): void {
    this.selectCatalogMission(mission);
    this.missionBriefingOpen.set(true);
  }

  protected updateMissionSearch(event: Event): void {
    this.missionSearchQuery.set((event.target as HTMLInputElement).value);
  }

  protected clearMissionSearch(): void {
    this.missionSearchQuery.set('');
  }

  protected handleSetupAction(action: LobbySetupAction): void {
    switch (action.type) {
      case 'sign-in': void this.signIn(); break;
      case 'sign-up': void this.signUp(); break;
      case 'sign-out': void this.signOut(); break;
      case 'update-email': this.updateEmail(action.event); break;
      case 'update-password': this.updatePassword(action.event); break;
      case 'update-player-name': this.updatePlayerName(action.event); break;
      case 'update-room-code': this.updateRoomCode(action.event); break;
      case 'update-mission': this.updateMission(action.event); break;
      case 'update-mission-search': this.updateMissionSearch(action.event); break;
      case 'clear-mission-search': this.clearMissionSearch(); break;
      case 'mission-catalog-tab': this.missionCatalogTab.set(action.tab); break;
      case 'sync-official-missions': void this.syncOfficialMissions(); break;
      case 'create-mission': this.createMission(); break;
      case 'show-mission-briefing': this.showMissionBriefing(); break;
      case 'select-catalog-mission': this.selectCatalogMission(action.mission); break;
      case 'show-mission-details': this.showMissionDetails(action.mission); break;
      case 'edit-official-mission': this.editOfficialMission(action.mission); break;
      case 'clone-mission': void this.cloneMission(action.mission); break;
      case 'edit-mission': this.editMission(action.mission); break;
      case 'join-game': void this.joinGame(action.roomCode); break;
      case 'open-games-error': this.handleOpenGamesError(action.error); break;
      case 'create-room': void this.createRoom(); break;
      case 'start-local-game': this.startLocalGame(); break;
      case 'continue-local-game': this.continueLocalGame(); break;
      case 'entered-board': this.enteredBoard.emit(); break;
    }
  }

  protected closeMissionEditor(): void {
    this.showMissionEditor.set(false);
    this.editingMission.set(null);
  }

  protected missionDeleted(): void {
    this.selectedMissionId.set(this.missions()[0]?.id ?? this.defaultMission.id);
    this.closeMissionEditor();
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
      this.sync.openGames.set([]);
      await this.loadSurvivorCatalog();
      await this.zombieCatalog.loadCatalog();
      await this.refreshMissions();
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
      await this.loadSurvivorCatalog();
      await this.zombieCatalog.loadCatalog();
      await this.refreshMissions();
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
    const missionId = (event.target as HTMLSelectElement).value;
    this.selectedMissionId.set(missionId);
    this.proceduralMission.set(
      missionId === 'procedural-mission' ? this.generateProceduralMission() : null,
    );
  }

  protected showMissionBriefing(): void {
    this.missionBriefingOpen.set(true);
  }

  protected canClaimSurvivor(survivorId: string): boolean {
    const isFinishedAdminSession = this.sync.isSuperAdmin() &&
      this.sync.isInSession() &&
      this.state.status() !== 'START' &&
      this.state.status() !== 'PLAYING';
    return !this.isSurvivorControlledByMe(survivorId) &&
      !isFinishedAdminSession &&
      !this.isSurvivorUnavailable(survivorId) &&
      (this.isJoiningStartedMatch() ||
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

  protected showOperations(): void {
    this.activeLobbyTab.set('operations');
  }

  protected showHistory(): void {
    this.activeLobbyTab.set('history');
  }

  protected async claimSurvivor(survivorId: string): Promise<void> {
    if (this.busy()) return;
    if (!this.canClaimSurvivor(survivorId)) {
      if (
        !this.isSurvivorUnavailable(survivorId) &&
        this.claimedSurvivorCount() >= this.missionSurvivorLimit()
      ) {
        this.errorMessage.set(
          `La misión admite un máximo de ${this.missionSurvivorLimit()} supervivientes.`,
        );
      }
      return;
    }
    await this.updateSurvivorClaim(survivorId, true);
  }

  protected async takeOverSurvivor(survivorId: string): Promise<void> {
    if (this.busy() || !this.isSurvivorOwnerInactive(survivorId)) return;
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      await this.sync.takeoverInactiveSurvivor(survivorId);
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async releaseSurvivor(survivorId: string): Promise<void> {
    if (this.busy() || !this.isSurvivorControlledByMe(survivorId)) return;
    await this.updateSurvivorClaim(survivorId, false);
  }

  private async updateSurvivorClaim(survivorId: string, claim: boolean): Promise<void> {
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      await this.sync.claimSurvivor(survivorId, claim);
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

  protected isSurvivorOwnerInactive(survivorId: string): boolean {
    const owner = this.sync.playerForSurvivor(survivorId);
    return owner !== null && this.sync.isPlayerInactive(owner.playerId);
  }

  protected async createRoom(): Promise<void> {
    this.errorMessage.set('');
    const name = this.normalizedPlayerName();
    if (!name) return;
    this.savePlayerName(name);
    this.busy.set(true);
    this.survivorProgressChoices.set({});
    try {
      this.state.startMission(this.selectedMissionForStart());
      this.state.status.set('START');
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
    await this.joinGame(this.roomCodeInput());
  }

  protected async joinGame(roomCode: string): Promise<void> {
    if (this.busy()) return;
    this.errorMessage.set('');
    const name = this.normalizedPlayerName();
    if (!name) return;
    this.savePlayerName(name);
    this.busy.set(true);
    this.survivorProgressChoices.set({});
    try {
      await this.sync.joinGame(roomCode, name);
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected handleOpenGamesError(error: unknown): void {
    this.errorMessage.set(this.messageFor(error));
  }

  protected async enterGame(): Promise<void> {
    const hasLocalAssignment = this.state.controlledSurvivorIds().length > 0;
    const canObserveAssignedTeam = this.canObserveAssignedTeam();
    if (!hasLocalAssignment && !canObserveAssignedTeam) {
      this.errorMessage.set('Controla al menos un superviviente para entrar al tablero.');
      return;
    }
    const isAdminRejoiningExistingGame = this.isAdminRejoiningExistingGame();
    const joiningStartedMatch = this.isJoiningStartedMatch();
    if (!isAdminRejoiningExistingGame && !joiningStartedMatch) {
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
    }
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      if (!isAdminRejoiningExistingGame && !joiningStartedMatch) {
        await this.sync.synchronizeCurrentGameState();
      }
      this.enteredBoard.emit();
    } catch (error) {
      this.errorMessage.set(this.messageFor(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected canEnterBoard(): boolean {
    const hasLocalAssignment = this.state.controlledSurvivorIds().length > 0;
    return !this.busy() && (
      this.canObserveAssignedTeam() ||
      (hasLocalAssignment &&
        (this.isJoiningStartedMatch() ||
          this.isAdminRejoiningExistingGame() ||
          this.claimedSurvivorCount() === this.missionSurvivorLimit()))
    );
  }

  private canObserveAssignedTeam(): boolean {
    return this.sync.isSuperAdmin() &&
      this.sync.isInSession() &&
      this.claimedSurvivorCount() === this.missionSurvivorLimit();
  }

  private isAdminRejoiningExistingGame(): boolean {
    return this.sync.isSuperAdmin() &&
      this.sync.isInSession() &&
      this.state.status() !== 'START';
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
    this.state.startMission(this.selectedMissionForStart());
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

  private normalizeMissionSearch(value: string): string {
    return value.trim().toLocaleLowerCase('es-ES')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  private selectedMission(): MissionDefinition {
    return this.missions().find((mission) => mission.id === this.selectedMissionId()) ??
      this.defaultMission;
  }

  private selectedMissionForStart() {
    if (this.selectedMissionId() === 'procedural-mission') {
      return this.proceduralMission() ?? this.generateProceduralMission();
    }
    return this.missionService.toGameMission(this.selectedMission());
  }

  private generateProceduralMission(): Mission {
    const mission = this.missionGenerator.generateMission({
      gridSize: 6,
      spawnCount: 4,
      objectiveCount: 3,
      survivorCount: 2,
    });
    this.proceduralMission.set(mission);
    return mission;
  }

  private readonly defaultMission: MissionDefinition = {
    id: 'sector-4',
    missionKey: 'sector-4',
    name: 'Sector 4',
    description: 'Recupera el transmisor y alcanza el punto de extracción.',
    objective: 'Objetivo + salida',
    difficulty: 'YELLOW' as const,
    isPredefined: true,
    survivorCount: 2,
    gridSize: 6,
    zones: [],
    initialSurvivors: [],
  };
}
