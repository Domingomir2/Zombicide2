import { Component, inject, input, output, signal } from '@angular/core';
import { CombatService } from '../../core/services/combat.service';
import type { Zone } from '../../core/models/board.models';
import { ZOMBIE_CATALOG } from '../../core/models/entity.models';
import type { Survivor, Zombie } from '../../core/models/entity.models';
import type { ZombieType } from '../../core/models/game.models';
import { BoardService } from '../../core/services/board.service';
import { GameStateService } from '../../core/services/game-state.service';

@Component({
  selector: 'app-board',
  standalone: true,
  templateUrl: './board.component.html',
  styleUrl: './board.component.css',
})
export class BoardComponent {
  protected readonly state = inject(GameStateService);
  protected readonly boardService = inject(BoardService);
  protected readonly combat = inject(CombatService);
  protected readonly inspectedZombieId = signal<string | null>(null);
  readonly zoom = input(100);
  readonly survivorSelected = output<string>();

  protected survivorsInZone(zoneId: string): Survivor[] {
    return this.state
      .survivors()
      .filter((survivor) => survivor.zoneId === zoneId);
  }

  protected inspectSurvivor(event: MouseEvent, survivor: Survivor): void {
    event.stopPropagation();
    this.survivorSelected.emit(survivor.id);
  }

  protected zombieCountInZone(zoneId: string): number {
    return this.state.zombies().filter((zombie) => zombie.zoneId === zoneId).length;
  }

  protected zombiesInZone(zoneId: string): Zombie[] {
    return this.state.zombies().filter((zombie) => zombie.zoneId === zoneId);
  }

  protected zombieIcon(type: ZombieType): string {
    return { WALKER: 'C', RUNNER: 'R', FATTY: 'G', ABOMINATION: 'A' }[type];
  }

  protected zombieTitle(zombie: Zombie): string {
    const stats = ZOMBIE_CATALOG[zombie.type];
    return `${stats.name} · ${zombie.hp}/${stats.maxHp} HP · ${stats.actionsPerTurn} acción(es) · Daño ${stats.minDamageRequired}+ · ${stats.xpReward} XP`;
  }

  protected inspectedZombie(): Zombie | null {
    return this.state.zombies().find((zombie) => zombie.id === this.inspectedZombieId()) ?? null;
  }

  protected inspectedZombieStats() {
    const zombie = this.inspectedZombie();
    return zombie ? ZOMBIE_CATALOG[zombie.type] : null;
  }

  protected attackZoneIds(): string[] {
    return this.combat.validTargetZones().map((zone) => zone.id);
  }

  protected isAttackZone(zoneId: string): boolean {
    return this.state.canControlActiveSurvivor() && this.attackZoneIds().includes(zoneId);
  }

  protected onZombieClick(event: MouseEvent, zombie: Zombie): void {
    event.stopPropagation();
    const targeting = this.state.targetingMode();

    if (targeting?.stage === 'ZOMBIE' && targeting.zoneId === zombie.zoneId) {
      if (!this.state.canControlActiveSurvivor()) return;
      const result = this.combat.resolveTargetedAttack(zombie.id);
      if (!result) {
        this.state.addCombatLog('No se pudo resolver el ataque; comprueba el arma y el objetivo.');
        return;
      }

      this.logAttackResult(result);
      return;
    }

    this.inspectedZombieId.update((id) => id === zombie.id ? null : zombie.id);
  }

  protected zoneLabel(zone: Zone): string {
    if (zone.isSpawnZone) return 'APARICIÓN';
    if (zone.type === 'EXIT') return 'SALIDA';
    if (zone.type === 'BUILDING') return 'EDIFICIO';
    if (zone.hasObjective) return 'OBJETIVO';
    return 'CALLE';
  }

  protected isValidMovementZone(zoneId: string): boolean {
    return this.state.canControlActiveSurvivor() &&
      this.state.validMovementZoneIds().includes(zoneId);
  }

  protected isUnaffordableMovementZone(zoneId: string): boolean {
    return this.state.canControlActiveSurvivor() &&
      this.state.unaffordableMovementZoneIds().includes(zoneId);
  }

  protected missingMovementActions(zoneId: string): number {
    const cost = this.state.movementCostForZone(zoneId);
    return cost === null ? 0 : Math.max(0, cost - this.state.activeSurvivor().actionsLeft);
  }

  protected movementMarker(zoneId: string): string {
    const survivor = this.state.activeSurvivor();
    const isFree = this.state.hasAvailableFreeMove(survivor);
    if (this.state.isSprintDestination(zoneId, survivor)) {
      return isFree ? 'ESPRINTAR · GRATIS' : 'ESPRINTAR · 1 ACCIÓN';
    }
    if (isFree) return 'MOVER · GRATIS';
    const cost = this.state.movementCostForZone(zoneId) ?? 0;
    return `MOVER · ${cost} ${cost === 1 ? 'ACCIÓN' : 'ACCIONES'}`;
  }

  protected isClosedDoorZone(zoneId: string): boolean {
    const survivor = this.state.activeSurvivor();
    return this.boardService
      .getClosedDoorConnections(this.state.zones(), survivor)
      .some((connection) => connection.targetZoneId === zoneId);
  }

  protected canOpenDoors(): boolean {
    return this.state.canControlActiveSurvivor() &&
      this.state
      .activeSurvivor()
      .equipped.some((weapon) => weapon?.canOpenDoors === true);
  }

  protected onZoneClick(zone: Zone): void {
    if (!this.state.canControlActiveSurvivor()) return;
    const targeting = this.state.targetingMode();
    if (targeting?.stage === 'ZONE') {
      this.state.selectTargetZone(zone.id, this.attackZoneIds());
      const selectedTargeting = this.state.targetingMode();
      if (selectedTargeting?.stage === 'ZOMBIE') {
        this.state.addCombatLog(`Zona ${zone.id.replace('z-', '')} seleccionada. Elige un zombi.`);
      } else if (selectedTargeting?.stage === 'RESOLVE') {
        const result = this.combat.resolveTargetedAttack();
        if (result) this.logAttackResult(result);
        else this.state.addCombatLog('No se pudo resolver el ataque; comprueba el arma y el objetivo.');
      }
      return;
    }
    if (targeting) return;

    if (this.isValidMovementZone(zone.id)) {
      this.state.moveSurvivor(this.state.activeSurvivorId(), zone.id);
      return;
    }

    if (this.isUnaffordableMovementZone(zone.id)) {
      this.state.moveSurvivor(this.state.activeSurvivorId(), zone.id);
      return;
    }

    if (this.isClosedDoorZone(zone.id) && this.canOpenDoors()) {
      this.state.openDoor(zone.id);
    }
  }

  private logAttackResult(result: NonNullable<ReturnType<CombatService['resolveTargetedAttack']>>): void {
    const impact = result.damageDealt > 0
      ? `${result.damageDealt} de daño${result.killedTargets.length ? `; eliminado(s): ${result.killedTargets.join(', ')}` : ''}.`
      : result.hits > 0
        ? 'Sin daño; el objetivo absorbe los impactos.'
        : 'Ningún dado alcanzó la precisión necesaria.';
    const reroll = result.reroll
      ? ` | Suerte repite [${result.reroll.failed.join(', ')}] -> [${result.reroll.results.join(', ')}]`
      : '';
    const dice = `Tirada: [${result.initialRoll.join(', ')}]${reroll} | Total: ${result.hits} ${result.hits === 1 ? 'impacto' : 'impactos'}.`;
    this.state.addCombatLog(
      `${result.targetName}: ${dice} ${impact}`,
    );
    this.inspectedZombieId.set(null);
  }
}
