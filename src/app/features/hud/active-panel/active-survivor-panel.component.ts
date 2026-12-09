import { Component, inject, output, signal } from '@angular/core';
import type { Weapon } from '../../../core/models/card.models';
import type { DangerLevel } from '../../../core/models/game.models';
import type { Survivor } from '../../../core/models/entity.models';
import { AiDirectorService } from '../../../core/services/ai-director.service';
import { CombatService } from '../../../core/services/combat.service';
import { GameStateService } from '../../../core/services/game-state.service';
import { SupabaseSyncService } from '../../../core/services/supabase-sync.service';

@Component({
  selector: 'app-active-survivor-panel',
  standalone: true,
  templateUrl: './active-survivor-panel.component.html',
  styleUrl: './active-survivor-panel.component.css',
})
export class ActiveSurvivorPanelComponent {
  readonly state = inject(GameStateService);
  readonly aiDirector = inject(AiDirectorService);
  readonly supabaseSync = inject(SupabaseSyncService);
  private readonly combat = inject(CombatService);
  readonly selectedWeapon = signal<Weapon | null>(null);
  readonly actionSlots = [1, 2, 3, 4, 5, 6];
  readonly inventoryRequested = output<void>();
  readonly tradeRequested = output<void>();
  readonly survivorInspected = output<string>();
  readonly lobbyRequested = output<void>();

  protected dangerLabel(level: DangerLevel): string {
    return { BLUE: 'Azul', YELLOW: 'Amarillo', ORANGE: 'Naranja', RED: 'Rojo' }[level];
  }

  protected readyActionPips(survivor: Survivor): number {
    return Math.min(
      6,
      this.baseActionPips(survivor) + Math.max(0, this.state.availableFreeActionCount(survivor)),
    );
  }

  protected baseActionPips(survivor: Survivor): number {
    return Math.min(6, Math.max(0, survivor.actionsLeft));
  }

  protected actionPipsLabel(survivor: Survivor): string {
    return `${survivor.actionsLeft} acciones y ${this.state.availableFreeActionCount(survivor)} gratuitas`;
  }

  protected weaponTooltip(weapon: Weapon): string {
    return `${weapon.name} · Rango: ${weapon.range[0]}-${weapon.range[1]} · Dados: ${weapon.dice} · Precisión: ${weapon.accuracy}+ · Daño: ${weapon.damage} · Ruido: ${weapon.isNoisy ? 'sí' : 'no'} · Abre puertas: ${weapon.canOpenDoors ? 'sí' : 'no'}`;
  }

  protected selectWeapon(weapon: Weapon): void {
    this.selectedWeapon.set(weapon);
  }

  protected attackIsFree(): boolean {
    const survivor = this.state.activeSurvivor();
    const weapon = this.getSelectedAttackWeapon(survivor);
    return weapon !== null && this.state.availableFreeAttackBonus(survivor, weapon) !== null;
  }

  protected searchIsFree(): boolean {
    return this.state.hasAvailableFreeSearch(this.state.activeSurvivor());
  }

  protected attack(): void {
    const survivor = this.state.activeSurvivor();
    const weapon = this.getSelectedAttackWeapon(survivor);
    if (!weapon) return;

    const isMelee = weapon.range[1] === 0;
    const automaticMeleeTarget = isMelee
      ? this.state.getAutomaticMeleeTarget(survivor)
      : null;
    if (this.combat.getValidTargetZones(weapon, survivor).length === 0) {
      this.state.addCombatLog(`No hay zombis en rango y con línea de visión para ${weapon.name}.`);
      return;
    }
    if (!this.state.beginTargeting(weapon, automaticMeleeTarget?.zoneId)) return;

    if (automaticMeleeTarget) {
      const result = this.combat.resolveTargetedAttack(automaticMeleeTarget.id);
      if (result) {
        this.combat.logAttackResult(result);
      } else {
        this.state.cancelTargeting();
        this.state.addCombatLog('No se pudo resolver el ataque; comprueba el arma y el objetivo.');
      }
      return;
    }

    const instruction = isMelee
      ? 'Elige un zombi de la sala.'
      : 'Selecciona una zona.';
    this.state.addCombatLog(`${survivor.name} apunta con ${weapon.name}. ${instruction}`);
  }

  private getSelectedAttackWeapon(survivor: Survivor): Weapon | null {
    const selectedWeapon = this.selectedWeapon();
    if (selectedWeapon) {
      return survivor.equipped.find((weapon) => weapon?.id === selectedWeapon.id) ?? null;
    }
    return survivor.equipped.find((weapon): weapon is Weapon => weapon !== null) ?? null;
  }

  protected cancelAttack(): void {
    this.state.cancelTargeting();
  }

  protected search(): void {
    const foundWeapon = this.state.searchBuilding();
    if (!foundWeapon) this.state.addCombatLog('La búsqueda no encuentra ningún objeto válido.');
  }

  protected canSearch(): boolean {
    const survivor = this.state.activeSurvivor();
    const zone = this.state.zones().find((candidate) => candidate.id === survivor.zoneId);
    return (
      this.state.phase() === 'PLAYERS' &&
      this.state.status() === 'PLAYING' &&
      this.state.canControlActiveSurvivor() &&
      zone?.type === 'BUILDING' &&
      zone.hasSearchChest === true &&
      !zone.isChestSearched &&
      !survivor.hasSearchedThisTurn &&
      (survivor.actionsLeft > 0 || this.state.hasAvailableFreeSearch(survivor)) &&
      !this.state.survivorNeedingLevelUp() &&
      !this.state.zombies().some((zombie) => zombie.zoneId === zone.id)
    );
  }

  protected makeNoise(): void {
    this.state.makeNoise();
  }

  protected endTurn(): void {
    this.state.endActiveSurvivorTurn();
  }

  protected zombiePhaseHint(): string {
    const remaining = this.state.survivorsRemainingTurnCount();
    if (remaining === 0) return 'Todos los supervivientes han terminado su turno.';
    return `Falta${remaining === 1 ? '' : 'n'} ${remaining} superviviente${remaining === 1 ? '' : 's'} por actuar.`;
  }

  protected resetToMenu(): void {
    this.state.clearSavedGame();
    this.state.returnToMenu();
  }

  protected async executeZombiePhase(): Promise<void> {
    this.supabaseSync.pausePolling(true);
    try {
      await this.aiDirector.executeZombiePhase();
    } finally {
      this.supabaseSync.pausePolling(false);
    }
  }
}
