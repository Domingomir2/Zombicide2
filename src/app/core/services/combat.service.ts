import { Injectable, inject } from '@angular/core';
import type { CombatResult } from '../models/card.models';
import type { Weapon } from '../models/card.models';
import type { Survivor, Zombie } from '../models/entity.models';
import type { Zone } from '../models/board.models';
import { GameStateService } from './game-state.service';

@Injectable({ providedIn: 'root' })
export class CombatService {
  private readonly state = inject(GameStateService);

  /**
   * Selecciona el objetivo según la prioridad de disparos de Zombicide:
   * supervivientes de la zona primero y luego zombis por su orden de prioridad.
   */
  selectRangedTarget(
    weapon: Weapon,
    survivor: Survivor,
    targetZoneId?: string,
  ): Survivor | Zombie | null {
    const zones = this.state.zones();
    const origin = zones.find((zone) => zone.id === survivor.zoneId);
    if (!origin) return null;

    const candidates = zones.filter((zone) => {
      if (targetZoneId) return zone.id === targetZoneId;
      const distance = Math.abs(zone.x - origin.x) + Math.abs(zone.y - origin.y);
      return distance >= weapon.range[0] && distance <= weapon.range[1];
    });

    for (const zone of candidates) {
      const survivorTarget = this.state
        .survivors()
        .find((candidate) => candidate.zoneId === zone.id && candidate.id !== survivor.id);
      if (survivorTarget) return survivorTarget;

      const zombies = this.state.zombies().filter((zombie) => zombie.zoneId === zone.id);
      const priority: Zombie['type'][] = ['WALKER', 'FATTY', 'RUNNER', 'ABOMINATION'];
      for (const type of priority) {
        const zombie = zombies.find((candidate) => candidate.type === type);
        if (zombie) return zombie;
      }
    }

    return null;
  }

  rollAttack(weapon: Weapon, survivor: Survivor, targetZoneId?: string): CombatResult {
    const target = weapon.range[0] === 0
      ? this.selectMeleeTarget(survivor)
      : this.selectRangedTarget(weapon, survivor, targetZoneId);

    if (!target) {
      return {
        roll: [],
        hits: 0,
        targetId: null,
        targetName: 'ningún objetivo',
        damageDealt: 0,
        killed: false,
      };
    }

    const roll = Array.from({ length: weapon.dice }, () =>
      Math.floor(Math.random() * 6) + 1,
    );
    const hits = roll.filter((die) => die >= weapon.accuracy).length;
    let damageDealt = 0;
    let killed = false;

    if (hits > 0) {
      const zombieDamageAllowed =
        !('type' in target) ||
        (target.type !== 'FATTY' && target.type !== 'ABOMINATION') ||
        (target.type === 'FATTY' && weapon.damage >= 2) ||
        (target.type === 'ABOMINATION' && weapon.damage >= 3);

      damageDealt = zombieDamageAllowed ? hits * weapon.damage : 0;
      if ('type' in target) {
        const remainingHp = target.hp - damageDealt;
        killed = remainingHp <= 0;
        this.state.zombies.update((zombies) =>
          killed
            ? zombies.filter((zombie) => zombie.id !== target.id)
            : zombies.map((zombie) =>
                zombie.id === target.id ? { ...zombie, hp: remainingHp } : zombie,
              ),
        );

        if (killed) {
          const xp = target.type === 'ABOMINATION' ? 5 : 1;
          this.state.survivors.update((survivors) =>
            survivors.map((candidate) =>
              candidate.id === survivor.id
                ? { ...candidate, xp: candidate.xp + xp }
                : candidate,
            ),
          );
        }
      } else {
        const remainingHp = target.hp - damageDealt;
        killed = remainingHp <= 0;
        this.state.survivors.update((survivors) =>
          survivors.map((candidate) =>
            candidate.id === target.id
              ? { ...candidate, hp: Math.max(0, remainingHp) }
              : candidate,
          ),
        );
      }
    }

    const targetName = 'type' in target
      ? this.getZombieName(target.type)
      : target.name;

    return { roll, hits, targetId: target.id, targetName, damageDealt, killed };
  }

  selectMeleeTarget(survivor: Survivor): Zombie | null {
    const zombies = this.state.zombies().filter((zombie) => zombie.zoneId === survivor.zoneId);
    const priority: Zombie['type'][] = ['WALKER', 'FATTY', 'RUNNER', 'ABOMINATION'];
    for (const type of priority) {
      const zombie = zombies.find((candidate) => candidate.type === type);
      if (zombie) return zombie;
    }
    return null;
  }

  private getZombieName(type: Zombie['type']): string {
    const names: Record<Zombie['type'], string> = {
      WALKER: 'Caminante',
      RUNNER: 'Corredor',
      FATTY: 'Gordo',
      ABOMINATION: 'Abominación',
    };
    return names[type];
  }
}
