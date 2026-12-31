import { Component, computed, effect, inject, signal } from '@angular/core';
import { LobbyComponent } from './features/lobby/lobby.component';
import { BoardComponent } from './features/board/board.component';
import { GameHeaderComponent } from './features/hud/game-header/game-header.component';
import { TeamPanelComponent } from './features/hud/team-panel/team-panel.component';
import { ActiveSurvivorPanelComponent } from './features/hud/active-panel/active-survivor-panel.component';
import { CombatLogModalComponent } from './features/hud/combat-log-modal/combat-log-modal.component';
import { GameModalsComponent } from './features/hud/game-modals/game-modals.component';
import {
  MissionBriefingModalComponent,
  type MissionBriefingData,
} from './features/hud/mission-briefing-modal/mission-briefing-modal.component';
import { GameStateService } from './core/services/game-state.service';
import { SupabaseSyncService } from './core/services/supabase-sync.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    LobbyComponent,
    BoardComponent,
    GameHeaderComponent,
    TeamPanelComponent,
    ActiveSurvivorPanelComponent,
    CombatLogModalComponent,
    GameModalsComponent,
    MissionBriefingModalComponent,
  ],
  styleUrls: ['./app.css', './app-footer.css'],
  templateUrl: './app.html',
})
export class App {
  readonly state = inject(GameStateService);
  readonly supabaseSync = inject(SupabaseSyncService);
  readonly boardZoom = signal(100);
  readonly lobbyOpen = signal(true);
  readonly fullLogModalOpen = signal(false);
  readonly missionBriefingOpen = signal(false);
  readonly showLobby = computed(() =>
    (this.state.status() === 'START' &&
      !(this.supabaseSync.isSuperAdmin() && this.supabaseSync.isInSession() && !this.lobbyOpen())) ||
    this.lobbyOpen() ||
    (this.supabaseSync.isInSession() &&
      !this.supabaseSync.hasControlAssignment() &&
      !this.supabaseSync.isSuperAdmin()),
  );
  readonly inGame = computed(() =>
    (this.state.status() !== 'START' ||
      (this.supabaseSync.isSuperAdmin() && this.supabaseSync.isInSession())) &&
    !this.lobbyOpen() &&
    (!this.supabaseSync.isInSession() ||
      this.supabaseSync.hasControlAssignment() ||
      this.supabaseSync.isSuperAdmin()),
  );
  readonly missionBriefing = computed<MissionBriefingData | null>(() => {
    const meta = this.state.missionMeta();
    return meta
      ? {
          ...meta,
          zones: this.state.zones(),
          notes: this.state.notes(),
          activeStations: this.state.activeStations(),
          isExitUnlocked: this.state.isExitUnlocked(),
          exitStartsLocked: this.state.mission()?.exitStartsLocked,
          survivors: this.state.survivors(),
          activeSurvivorCount: this.state.survivors().filter((survivor) => survivor.hp > 0).length,
          activeSurvivorLabel: 'Vivos / activos',
        }
      : null;
  });

  constructor() {
    effect(() => {
      if (this.supabaseSync.roomClosedRevision() > 0) this.openLobby();
    });
  }

  setBoardZoom(delta: number): void {
    this.boardZoom.update((zoom) => Math.min(200, Math.max(60, zoom + delta)));
  }

  setBoardCellOpacity(
    event: Event,
    board: { setCellOpacity(value: number): void },
  ): void {
    if (event.target instanceof HTMLInputElement) {
      board.setCellOpacity(event.target.valueAsNumber);
    }
  }

  onBoardWheel(event: WheelEvent): void {
    event.preventDefault();
    this.setBoardZoom(event.deltaY < 0 ? 15 : -15);
  }

  enterBoard(): void {
    this.lobbyOpen.set(false);
  }

  openLobby(): void {
    this.lobbyOpen.set(true);
    this.state.cancelTargeting();
  }

  openFullLogModal(): void {
    this.fullLogModalOpen.set(true);
  }

  openMissionBriefing(): void {
    this.missionBriefingOpen.set(true);
  }
}
