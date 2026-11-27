import { Component, inject, input, signal } from '@angular/core';
import { CombatService } from '../../core/services/combat.service';
import type { Zone } from '../../core/models/board.models';
import { ZOMBIE_CATALOG } from '../../core/models/entity.models';
import type { Zombie } from '../../core/models/entity.models';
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

  protected survivorsInZone(zoneId: string): string[] {
    return this.state
      .survivors()
      .filter((survivor) => survivor.zoneId === zoneId)
      .map((survivor) => survivor.name);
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
    return this.attackZoneIds().includes(zoneId);
  }

  protected onZombieClick(event: MouseEvent, zombie: Zombie): void {
    event.stopPropagation();
    const targeting = this.state.targetingMode();

    if (targeting?.stage === 'ZOMBIE' && targeting.zoneId === zombie.zoneId) {
      const result = this.combat.resolveTargetedAttack(zombie.id);
      if (!result) {
        this.state.addCombatLog('No se pudo resolver el ataque; comprueba el arma y el objetivo.');
        return;
      }

      const dice = result.roll.length ? ` Dados: ${result.roll.join(', ')}.` : '';
      const impact = result.damageDealt > 0
        ? `${result.damageDealt} de daño${result.killed ? ', eliminado' : ''}.`
        : 'Sin daño; el arma no supera el daño mínimo requerido.';
      this.state.addCombatLog(
        `${result.targetName}: ${result.hits} impacto(s). ${impact}${dice}`,
      );
      this.inspectedZombieId.set(null);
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
    return this.state.validMovementZoneIds().includes(zoneId);
  }

  protected isClosedDoorZone(zoneId: string): boolean {
    const survivor = this.state.activeSurvivor();
    return this.boardService
      .getClosedDoorConnections(this.state.zones(), survivor)
      .some((connection) => connection.targetZoneId === zoneId);
  }

  protected canOpenDoors(): boolean {
    return this.state
      .activeSurvivor()
      .equipped.some((weapon) => weapon?.canOpenDoors === true);
  }

  protected onZoneClick(zone: Zone): void {
    const targeting = this.state.targetingMode();
    if (targeting?.stage === 'ZONE') {
      this.state.selectTargetZone(zone.id, this.attackZoneIds());
      if (this.state.targetingMode()?.stage === 'ZOMBIE') {
        this.state.addCombatLog(`Zona ${zone.id.replace('z-', '')} seleccionada. Elige un zombi.`);
      }
      return;
    }
    if (targeting?.stage === 'ZOMBIE') return;

    if (this.isValidMovementZone(zone.id)) {
      this.state.moveSurvivor(this.state.activeSurvivorId(), zone.id);
      return;
    }

    if (this.isClosedDoorZone(zone.id) && this.canOpenDoors()) {
      this.state.openDoor(zone.id);
    }
  }
}
