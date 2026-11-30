import { Injectable, computed, inject } from '@angular/core';
import type { CombatResult, Weapon } from '../models/card.models';
import { ZOMBIE_CATALOG } from '../models/entity.models';
import type { Survivor, Zombie } from '../models/entity.models';
import type { Zone } from '../models/board.models';
import type { ZombieType } from '../models/game.models';
import { BoardService } from './board.service';
import { GameStateService } from './game-state.service';

const RANGED_TARGET_PRIORITY: ZombieType[] = ['WALKER', 'FATTY', 'ABOMINATION', 'RUNNER'];

@Injectable({ providedIn: 'root' })
export class CombatService {
  private readonly state = inject(GameStateService);
  private readonly boardService = inject(BoardService);

  readonly validTargetZones = computed(() => {
    const targeting = this.state.targetingMode();
    const survivor = this.state.activeSurvivor();
    return targeting?.stage === 'ZONE' && survivor
      ? this.getValidTargetZones(targeting.weapon, survivor)
      : [];
  });

  getValidTargetZones(weapon: Weapon, survivor: Survivor): Zone[] {
    return this.boardService
      .getZonesInRange(this.state.zones(), survivor.zoneId, weapon.range)
      .filter((zone) =>
        this.state.zombies().some((zombie) => zombie.zoneId === zone.id),
      );
  }

  resolveTargetedAttack(zombieId?: string): CombatResult | null {
    const mode = this.state.targetingMode();
    const survivor = this.state.activeSurvivor();
    const isRanged = mode !== null && mode.weapon.range[1] >= 1;
    const skills = survivor.unlockedSkills.map((skill) => skill.id);
    const freeCombatAction = this.state.hasAvailableFreeCombatAction(survivor);
    const stageIsValid = isRanged
      ? mode?.stage === 'RESOLVE'
      : mode?.stage === 'ZOMBIE' && zombieId !== undefined;
    const zombie = zombieId
      ? this.state.zombies().find((candidate) => candidate.id === zombieId)
      : undefined;

    if (
      !mode ||
      !stageIsValid ||
      !mode.zoneId ||
      (!isRanged && (!zombie || zombie.zoneId !== mode.zoneId)) ||
      (survivor.actionsLeft < 1 && !freeCombatAction) ||
      !survivor.equipped.some((weapon) => weapon?.id === mode.weapon.id) ||
      !this.getValidTargetZones(mode.weapon, survivor).some((zone) => zone.id === mode.zoneId)
    ) {
      return null;
    }

    const diceCount = mode.weapon.dice + Number(skills.includes('PLUS_ONE_DICE'));
    const accuracy = Math.max(
      2,
      mode.weapon.accuracy - Number(skills.includes('PLUS_ONE_TO_HIT')),
    );
    const damage = mode.weapon.damage + Number(skills.includes('PLUS_ONE_DAMAGE'));
    const roll = Array.from({ length: diceCount }, () =>
      Math.floor(Math.random() * 6) + 1,
    );
    if (skills.includes('LUCKY_REROLL')) {
      roll.forEach((die, index) => {
        if (die < accuracy) roll[index] = Math.floor(Math.random() * 6) + 1;
      });
    }
    const hits = roll.filter((die) => die >= accuracy).length;
    const targetNames: string[] = [];
    const killedTargets: string[] = [];
    let targetId: string | null = null;
    let damageDealt = 0;

    if (
      !this.state.spendAction(
        survivor.id,
        `atacar con ${mode.weapon.name}`,
        freeCombatAction,
      )
    ) return null;

    if (isRanged) {
      const rangedResult = this.resolveRangedHits(mode.zoneId, mode.weapon, damage, hits);
      targetNames.push(...rangedResult.targetNames);
      killedTargets.push(...rangedResult.killedTargets);
      targetId = rangedResult.targetId;
      damageDealt = rangedResult.damageDealt;
    } else if (zombie) {
      const meleeResult = this.resolveMeleeHits(zombie, damage, hits, survivor);
      targetNames.push(meleeResult.targetName);
      if (meleeResult.killed) killedTargets.push(meleeResult.targetName);
      targetId = zombie.id;
      damageDealt = meleeResult.damageDealt;
    }

    this.state.cancelTargeting();
    const uniqueTargetNames = [...new Set(targetNames)];
    return {
      roll,
      hits,
      targetId,
      targetName: uniqueTargetNames.join(', ') || 'Sin objetivo alcanzado',
      targetNames: uniqueTargetNames,
      killedTargets,
      damageDealt,
      killed: killedTargets.length > 0,
    };
  }

  private resolveMeleeHits(
    zombie: Zombie,
    damage: number,
    hits: number,
    survivor: Survivor,
  ): { targetName: string; damageDealt: number; killed: boolean } {
    const stats = ZOMBIE_CATALOG[zombie.type];
    const damageDealt = damage >= stats.minDamageRequired
      ? hits * damage
      : 0;
    const remainingHp = zombie.hp - damageDealt;
    const killed = damageDealt > 0 && remainingHp <= 0;

    if (killed) {
      this.removeZombie(zombie, survivor.id);
    } else if (damageDealt > 0) {
      this.state.zombies.update((zombies) =>
        zombies.map((candidate) =>
          candidate.id === zombie.id ? { ...candidate, hp: remainingHp } : candidate,
        ),
      );
    }

    return { targetName: stats.name, damageDealt, killed };
  }

  private resolveRangedHits(
    zoneId: string,
    weapon: Weapon,
    damage: number,
    hits: number,
  ): { targetId: string | null; targetNames: string[]; killedTargets: string[]; damageDealt: number } {
    const targetNames: string[] = [];
    const killedTargets: string[] = [];
    let targetId: string | null = null;
    let damageDealt = 0;

    for (let hit = 0; hit < hits; hit += 1) {
      const survivor = this.state.survivors().find(
        (candidate) => candidate.zoneId === zoneId && candidate.hp > 0,
      );
      if (survivor) {
        targetId ??= survivor.id;
        targetNames.push(survivor.name);
        this.state.damageSurvivor(survivor.id);
        damageDealt += 1;
        continue;
      }

      const target = this.findRangedZombieTarget(zoneId);
      if (!target) break;

      const stats = ZOMBIE_CATALOG[target.type];
      targetId ??= target.id;
      targetNames.push(stats.name);
      if (damage < stats.minDamageRequired) break;

      damageDealt += damage;
      const remainingHp = target.hp - damage;
      if (remainingHp <= 0) {
        killedTargets.push(stats.name);
        this.removeZombie(target, this.state.activeSurvivorId());
      } else {
        this.state.zombies.update((zombies) =>
          zombies.map((candidate) =>
            candidate.id === target.id ? { ...candidate, hp: remainingHp } : candidate,
          ),
        );
      }
    }

    return { targetId, targetNames, killedTargets, damageDealt };
  }

  private findRangedZombieTarget(zoneId: string): Zombie | undefined {
    const zombies = this.state.zombies().filter((zombie) => zombie.zoneId === zoneId);
    for (const type of RANGED_TARGET_PRIORITY) {
      const target = zombies.find((zombie) => zombie.type === type);
      if (target) return target;
    }
    return undefined;
  }

  private removeZombie(zombie: Zombie, survivorId: string): void {
    const stats = ZOMBIE_CATALOG[zombie.type];
    this.state.zombies.update((zombies) =>
      zombies.filter((candidate) => candidate.id !== zombie.id),
    );
    this.state.zombieStock.update((stock) => ({
      ...stock,
      [zombie.type]: stock[zombie.type] + 1,
    }));
    this.state.addExperience(survivorId, stats.xpReward);
  }
}
