import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import type { Weapon } from '../../../core/models/card.models';
import { weaponHandsRequired } from '../../../core/models/weapon-inventory.utils';
import type { ActiveTrapChallenge } from '../../../core/models/board.models';
import type { DangerLevel } from '../../../core/models/game.models';
import type { Survivor } from '../../../core/models/entity.models';
import { AiDirectorService } from '../../../core/services/ai-director.service';
import { CombatService } from '../../../core/services/combat.service';
import { GameStateService } from '../../../core/services/game-state.service';
import { SupabaseSyncService } from '../../../core/services/supabase-sync.service';

@Component({
  selector: 'app-active-survivor-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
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

  protected trapActionLabel(trap: ActiveTrapChallenge): string {
    const labels = {
      ALLY_ACTIONS_RESCUE: 'Liberar Compañero',
      SELF_ROLL_LOCKS: `Forzar Cerrojo (${trap.config.successRollMin ?? 4}+)`,
      ZONE_ACTIONS_RISK: 'Cruzar Trampa',
      ZONE_ROLL_KEY_RISK: `Buscar Llave (${trap.config.successRollMin ?? 5}+)`,
      DISCARD_OR_WOUND: 'Resolver Descarte',
      KILL_LINKED_FATTY: 'Eliminar al Gordo',
    } as const;
    return labels[trap.config.mechanism];
  }

  protected weaponTooltip(weapon: Weapon): string {
    const stats = `${weapon.name} · Manos: ${this.weaponHandsLabel(weapon)} · Rango: ${weapon.range[0]}-${weapon.range[1]} · Dados: ${weapon.dice} · Precisión: ${weapon.accuracy}+ · Daño: ${weapon.damage} · Ruido: ${weapon.isNoisy ? 'sí' : 'no'} · Abre puertas: ${weapon.canOpenDoors ? 'sí' : 'no'}`;
    return weapon.specialRule ? `${stats} · ${weapon.specialRule}` : stats;
  }

  protected weaponHandsLabel(weapon: Weapon): string {
    return `${weaponHandsRequired(weapon)}M`;
  }

  protected isSecondHandOccupied(): boolean {
    const equipped = this.state.activeSurvivor().equipped;
    return equipped[1] === null && equipped.some(
      (weapon) => weaponHandsRequired(weapon) === 2,
    );
  }

  protected selectWeapon(weapon: Weapon): void {
    this.selectedWeapon.set(weapon);
  }

  protected attackIsFree(): boolean {
    const survivor = this.state.activeSurvivor();
    const weapon = this.getSelectedAttackWeapon(survivor);
    return weapon !== null && this.state.availableFreeAttackBonus(survivor, weapon) !== null;
  }

  protected canAttackSelected(): boolean {
    const survivor = this.state.activeSurvivor();
    const weapon = this.getSelectedAttackWeapon(survivor);
    return this.state.canControlActiveSurvivor() &&
      !survivor.forcedFirstActionSearch &&
      (!survivor.bloodlustAttackPending || weapon?.range[1] === 0);
  }

  protected dualWieldingWeapon(): Weapon | null {
    const survivor = this.state.activeSurvivor();
    const weapon = survivor.equipped.find((item): item is Weapon => item !== null);
    return weapon && this.combat.isDualWielding(survivor, weapon) ? weapon : null;
  }

  protected attackDiceLabel(): string {
    const survivor = this.state.activeSurvivor();
    const weapon = this.getSelectedAttackWeapon(survivor);
    if (!weapon) return '';
    const diceCount = this.combat.attackDiceCount(
      survivor,
      weapon,
      this.state.targetingMode()?.zoneId ?? undefined,
    );
    return ` · ${diceCount} dado${diceCount === 1 ? '' : 's'}`;
  }

  protected searchIsFree(): boolean {
    return this.state.hasAvailableFreeSearch(this.state.activeSurvivor());
  }

  protected consumables(): Weapon[] {
    const survivor = this.state.activeSurvivor();
    return [...survivor.equipped, ...survivor.backpack].filter(
      (weapon): weapon is Weapon => weapon?.xpOnConsume !== undefined,
    );
  }

  protected useConsumable(weapon: Weapon): void {
    this.state.useConsumable(this.state.activeSurvivorId(), weapon.id);
  }

  protected craftMolotov(): void {
    this.state.craftMolotov(this.state.activeSurvivorId());
  }

  protected attack(): void {
    const survivor = this.state.activeSurvivor();
    const weapon = this.getSelectedAttackWeapon(survivor);
    if (!weapon) return;

    const isMelee = weapon.range[1] === 0;
    if (survivor.forcedFirstActionSearch || (survivor.bloodlustAttackPending && !isMelee)) return;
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
      ? 'Elige el tipo o variante de zombi que quieres priorizar.'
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
