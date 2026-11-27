import { Injectable, computed, inject } from '@angular/core';
import type { CombatResult, Weapon } from '../models/card.models';
import { ZOMBIE_CATALOG } from '../models/entity.models';
import type { Survivor, Zombie } from '../models/entity.models';
import type { Zone } from '../models/board.models';
import { GameStateService } from './game-state.service';

@Injectable({ providedIn: 'root' })
export class CombatService {
  private readonly state = inject(GameStateService);
  readonly validTargetZones = computed(() => {
    const targeting = this.state.targetingMode();
    const survivor = this.state.activeSurvivor();
    return targeting && survivor
      ? this.getValidTargetZones(targeting.weapon, survivor)
      : [];
  });

  getValidTargetZones(weapon: Weapon, survivor: Survivor): Zone[] {
    const zones = this.state.zones();
    const origin = zones.find((zone) => zone.id === survivor.zoneId);
    if (!origin) return [];

    return zones.filter((zone) => {
      const distance = Math.abs(zone.x - origin.x) + Math.abs(zone.y - origin.y);
      return (
        this.state.zombies().some((zombie) => zombie.zoneId === zone.id) &&
        distance >= weapon.range[0] &&
        distance <= weapon.range[1] &&
        this.hasLineOfSight(survivor.zoneId, zone.id)
      );
    });
  }

  resolveTargetedAttack(zombieId: string): CombatResult | null {
    const mode = this.state.targetingMode();
    const survivor = this.state.activeSurvivor();
    const zombie = this.state.zombies().find((candidate) => candidate.id === zombieId);
    if (
      !mode ||
      mode.stage !== 'ZOMBIE' ||
      !mode.zoneId ||
      !zombie ||
      zombie.zoneId !== mode.zoneId ||
      survivor.actionsLeft < 1 ||
      !survivor.equipped.some((weapon) => weapon?.id === mode.weapon.id) ||
      !this.getValidTargetZones(mode.weapon, survivor).some((zone) => zone.id === mode.zoneId)
    ) {
      return null;
    }

    const roll = Array.from({ length: mode.weapon.dice }, () =>
      Math.floor(Math.random() * 6) + 1,
    );
    const hits = roll.filter((die) => die >= mode.weapon.accuracy).length;
    const stats = ZOMBIE_CATALOG[zombie.type];
    const damageDealt = mode.weapon.damage >= stats.minDamageRequired
      ? hits * mode.weapon.damage
      : 0;
    const remainingHp = zombie.hp - damageDealt;
    const killed = remainingHp <= 0;

    this.state.spendAction(survivor.id);
    if (killed) {
      this.state.zombies.update((zombies) => zombies.filter((candidate) => candidate.id !== zombie.id));
      this.state.zombieStock.update((stock) => ({
        ...stock,
        [zombie.type]: stock[zombie.type] + 1,
      }));
      this.state.survivors.update((survivors) =>
        survivors.map((candidate) =>
          candidate.id === survivor.id
            ? { ...candidate, xp: candidate.xp + stats.xpReward }
            : candidate,
        ),
      );
    } else if (damageDealt > 0) {
      this.state.zombies.update((zombies) =>
        zombies.map((candidate) =>
          candidate.id === zombie.id ? { ...candidate, hp: remainingHp } : candidate,
        ),
      );
    }

    this.state.cancelTargeting();
    return {
      roll,
      hits,
      targetId: zombie.id,
      targetName: stats.name,
      damageDealt,
      killed,
    };
  }

  private hasLineOfSight(originZoneId: string, targetZoneId: string): boolean {
    const zones = this.state.zones();
    const origin = zones.find((zone) => zone.id === originZoneId);
    const target = zones.find((zone) => zone.id === targetZoneId);
    if (!origin || !target) return false;
    if (origin.id === target.id) return true;

    const distance = Math.abs(origin.x - target.x) + Math.abs(origin.y - target.y);
    if (origin.x !== target.x && origin.y !== target.y) return false;

    if (origin.type === 'BUILDING' || target.type === 'BUILDING') {
      if (distance !== 1) return false;
      return this.isOpenDoorBetween(origin, target);
    }

    const stepX = Math.sign(target.x - origin.x);
    const stepY = Math.sign(target.y - origin.y);
    let current = origin;

    for (let step = 0; step < distance; step += 1) {
      const next = zones.find(
        (zone) => zone.x === current.x + stepX && zone.y === current.y + stepY,
      );
      if (!next || !current.connections.some((connection) => connection.targetZoneId === next.id)) {
        return false;
      }
      if (!this.isOpenDoorBetween(current, next)) return false;
      if (next.type === 'BUILDING' && next.id !== target.id) return false;
      current = next;
    }

    return true;
  }

  private isOpenDoorBetween(first: Zone, second: Zone): boolean {
    const firstConnection = first.connections.find(
      (connection) => connection.targetZoneId === second.id,
    );
    const secondConnection = second.connections.find(
      (connection) => connection.targetZoneId === first.id,
    );
    const connection = firstConnection ?? secondConnection;
    return connection !== undefined && (!connection.hasDoor || connection.isDoorOpen);
  }

}
