import { Component, computed, effect, inject, signal } from '@angular/core';
import { GameStateService } from './core/services/game-state.service';
import { BoardComponent } from './features/board/board.component';
import { CombatService } from './core/services/combat.service';
import { AiDirectorService } from './core/services/ai-director.service';
import type { Weapon } from './core/models/card.models';
import type { DangerLevel } from './core/models/game.models';
import type { SkillId, Survivor } from './core/models/entity.models';
import { InventoryComponent } from './features/hud/inventory.component';
import { SurvivorSkillsComponent } from './features/hud/survivor-skills.component';
import { TradeComponent } from './features/hud/trade.component';
import { LobbyComponent } from './features/lobby/lobby.component';
import { SupabaseSyncService } from './core/services/supabase-sync.service';

@Component({
  selector: 'app-root',
  imports: [BoardComponent, InventoryComponent, SurvivorSkillsComponent, TradeComponent, LobbyComponent],
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly state = inject(GameStateService);
  private readonly combat = inject(CombatService);
  protected readonly aiDirector = inject(AiDirectorService);
  protected readonly supabaseSync = inject(SupabaseSyncService);
  protected readonly selectedWeapon = signal<Weapon | null>(null);
  protected readonly boardZoom = signal(100);
  protected readonly inventoryOpen = signal(false);
  protected readonly inspectedSurvivorId = signal<string | null>(null);
  protected readonly tradeOpen = signal(false);
  protected readonly lobbyOpen = signal(true);
  protected readonly finishedGameExitOpen = signal(false);
  protected readonly finishedGameExitBusy = signal(false);
  protected readonly finishedGameExitError = signal('');
  protected readonly teamZombieKills = computed(() =>
    this.state.survivors().reduce((total, survivor) => total + survivor.stats.zombiesKilled, 0),
  );
  protected readonly matchMvpId = computed(() => {
    const mvp = this.state.survivors().reduce<Survivor | null>((current, survivor) => {
      if (
        !current ||
        survivor.stats.zombiesKilled > current.stats.zombiesKilled ||
        (survivor.stats.zombiesKilled === current.stats.zombiesKilled &&
          survivor.stats.xpEarned > current.stats.xpEarned)
      ) return survivor;
      return current;
    }, null);
    return mvp && mvp.stats.zombiesKilled > 0 ? mvp.id : null;
  });
  protected readonly actionSlots = [1, 2, 3, 4, 5, 6];

  constructor() {
    effect(() => {
      if (
        this.state.pendingFoundItem() &&
        this.state.canControlSurvivor(this.state.activeSurvivorId())
      ) {
        this.inventoryOpen.set(true);
      }
    });
    effect(() => {
      if (this.supabaseSync.roomClosedRevision() > 0) this.openLobby();
    });
  }

  protected setBoardZoom(delta: number): void {
    this.boardZoom.update((zoom) => Math.min(180, Math.max(60, zoom + delta)));
  }

  protected onBoardWheel(event: WheelEvent): void {
    event.preventDefault();
    this.setBoardZoom(event.deltaY < 0 ? 10 : -10);
  }

  protected selectWeapon(weapon: Weapon | null): void {
    this.selectedWeapon.set(weapon);
  }

  protected inspectFromHud(survivorId: string): void {
    if (this.state.survivorNeedingLevelUp()) return;
    this.state.activateSurvivor(survivorId);
    //this.inspectedSurvivorId.set(survivorId);
  }

  protected inspectSurvivor(survivorId: string): void {
    this.inspectedSurvivorId.set(survivorId);
  }

  protected inspectedSurvivor(): Survivor | null {
    return this.state.survivors().find(
      (survivor) => survivor.id === this.inspectedSurvivorId(),
    ) ?? null;
  }

  protected chooseLevelUpSkill(skillId: SkillId): void {
    const survivor = this.state.survivorNeedingLevelUp();
    if (survivor) this.state.chooseLevelUpSkill(survivor.id, skillId);
  }

  protected confirmTrade(trade: {
    survivorSlots: (Weapon | null)[];
    partnerSlots: (Weapon | null)[];
  }): void {
    const partner = this.state.nearbySurvivor();
    if (!partner) return;
    if (
      this.state.commitTrade(
        this.state.activeSurvivorId(),
        partner.id,
        trade.survivorSlots,
        trade.partnerSlots,
      )
    ) {
      this.tradeOpen.set(false);
    } else {
      this.state.addCombatLog('No se pudo completar el intercambio; comprueba la zona y las acciones disponibles.');
    }
  }

  protected weaponTooltip(weapon: Weapon): string {
    return `${weapon.name} · Rango: ${weapon.range[0]}-${weapon.range[1]} · Dados: ${weapon.dice} · Precisión: ${weapon.accuracy}+ · Daño: ${weapon.damage} · Ruido: ${weapon.isNoisy ? 'sí' : 'no'} · Abre puertas: ${weapon.canOpenDoors ? 'sí' : 'no'}`;
  }

  protected dangerLabel(level: DangerLevel): string {
    return { BLUE: 'Azul', YELLOW: 'Amarillo', ORANGE: 'Naranja', RED: 'Rojo' }[level];
  }

  protected survivorDangerLevel(survivor: Survivor): DangerLevel {
    if (survivor.xp >= 43) return 'RED';
    if (survivor.xp >= 19) return 'ORANGE';
    if (survivor.xp >= 7) return 'YELLOW';
    return 'BLUE';
  }

  protected survivorXpProgress(survivor: Survivor): number {
    const level = this.survivorDangerLevel(survivor);
    if (level === 'RED') return 100;
    const nextLevelXp = { BLUE: 7, YELLOW: 19, ORANGE: 43 }[level];
    return Math.min(100, Math.max(0, (survivor.xp / nextLevelXp) * 100));
  }

  protected survivorExperienceColor(survivor: Survivor): string {
    return {
      BLUE: '#72a6ff',
      YELLOW: '#f2d13d',
      ORANGE: '#ff9b45',
      RED: 'var(--danger)',
    }[this.survivorDangerLevel(survivor)];
  }

  protected survivorXpLabel(survivor: Survivor): string {
    const level = this.survivorDangerLevel(survivor);
    if (level === 'RED') {
      return `${survivor.xp} XP · Nivel máximo`;
    }
    const nextLevelXp = { BLUE: 7, YELLOW: 19, ORANGE: 43 }[level];
    return `${survivor.xp} XP · Faltan ${nextLevelXp - survivor.xp} XP`;
  }

  protected readyActionPips(survivor: Survivor): number {
    return Math.min(
      6,
      survivor.actionsLeft + this.state.availableFreeActionCount(survivor),
    );
  }

  protected actionPipsLabel(survivor: Survivor): string {
    return `${survivor.actionsLeft} acciones y ${this.state.availableFreeActionCount(survivor)} gratuitas`;
  }

  protected attackIsFree(): boolean {
    const survivor = this.state.activeSurvivor();
    const equipped = survivor.equipped.filter((weapon): weapon is Weapon => weapon !== null);
    const weapon =
      equipped.find((item) => item.id === this.selectedWeapon()?.id) ?? equipped[0];
    return weapon !== undefined &&
      this.state.availableFreeAttackBonus(survivor, weapon) !== null;
  }

  protected searchIsFree(): boolean {
    return this.state.hasAvailableFreeSearch(this.state.activeSurvivor());
  }

  protected attack(): void {
    const survivor = this.state.activeSurvivor();
    const equipped = survivor.equipped.filter((weapon): weapon is Weapon => weapon !== null);
    const weapon =
      equipped.find((item) => item.id === this.selectedWeapon()?.id) ?? equipped[0];
    if (!weapon) return;

    if (this.combat.getValidTargetZones(weapon, survivor).length === 0) {
      this.state.addCombatLog(`No hay zombis en rango y con línea de visión para ${weapon.name}.`);
      return;
    }

    if (this.state.beginTargeting(weapon)) {
      this.state.addCombatLog(`${survivor.name} apunta con ${weapon.name}. Selecciona una zona.`);
    }
  }

  protected cancelAttack(): void {
    this.state.cancelTargeting();
  }

  protected search(): void {
    const foundWeapon = this.state.searchBuilding();
    if (!foundWeapon) {
      this.state.addCombatLog('La búsqueda no encuentra ningún objeto válido.');
      return;
    }
    if (this.state.pendingFoundItem()) this.inventoryOpen.set(true);
  }

  protected makeNoise(): void {
    this.state.makeNoise();
  }

  protected canSearch(): boolean {
    const survivor = this.state.activeSurvivor();
    const zone = this.state.zones().find((candidate) => candidate.id === survivor.zoneId);
    return (
      this.state.phase() === 'PLAYERS' &&
      this.state.status() === 'PLAYING' &&
      this.state.canControlActiveSurvivor() &&
      zone?.type === 'BUILDING' &&
      !survivor.hasSearchedThisTurn &&
      (survivor.actionsLeft > 0 || this.state.hasAvailableFreeSearch(survivor)) &&
      !this.state.survivorNeedingLevelUp() &&
      !this.state.zombies().some((zombie) => zombie.zoneId === zone.id)
    );
  }

  protected async executeZombiePhase(): Promise<void> {
    this.supabaseSync.pausePolling(true);
    try {
      await this.aiDirector.executeZombiePhase();
    } finally {
      this.supabaseSync.pausePolling(false);
    }
  }

  protected resetToMenu(): void {
    this.state.clearSavedGame();
    this.state.returnToMenu();
  }

  protected showFinishedGameExitConfirmation(): void {
    this.finishedGameExitError.set('');
    this.finishedGameExitOpen.set(true);
  }

  protected cancelFinishedGameExit(): void {
    if (this.finishedGameExitBusy()) return;
    this.finishedGameExitOpen.set(false);
  }

  protected async closeFinishedGameAndExit(): Promise<void> {
    if (this.finishedGameExitBusy()) return;
    this.finishedGameExitBusy.set(true);
    this.finishedGameExitError.set('');
    try {
      if (this.supabaseSync.isInSession()) {
        await this.supabaseSync.deleteFinishedGame();
      } else {
        this.state.clearSavedGame();
        this.state.returnToMenu();
      }
      this.finishedGameExitOpen.set(false);
      this.openLobby();
    } catch (error) {
      this.finishedGameExitError.set(
        error instanceof Error ? error.message : 'No se pudo cerrar la partida.',
      );
    } finally {
      this.finishedGameExitBusy.set(false);
    }
  }

  protected async leaveFinishedGameForOthers(): Promise<void> {
    if (
      this.finishedGameExitBusy() ||
      !this.supabaseSync.isInSession() ||
      !this.supabaseSync.presenceReady() ||
      this.supabaseSync.connectedOthersCount() === 0
    ) return;
    this.finishedGameExitBusy.set(true);
    this.finishedGameExitError.set('');
    try {
      await this.supabaseSync.leaveGame();
      this.finishedGameExitOpen.set(false);
      this.openLobby();
    } catch (error) {
      this.finishedGameExitError.set(
        error instanceof Error ? error.message : 'No se pudo salir de la partida.',
      );
    } finally {
      this.finishedGameExitBusy.set(false);
    }
  }

  protected enterBoard(): void {
    this.lobbyOpen.set(false);
  }

  protected openLobby(): void {
    this.lobbyOpen.set(true);
    this.inventoryOpen.set(false);
    this.inspectedSurvivorId.set(null);
    this.tradeOpen.set(false);
    this.state.cancelTargeting();
  }
}
