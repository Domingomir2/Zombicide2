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
    const freeAttackBonus = mode
      ? this.state.availableFreeAttackBonus(survivor, mode.weapon)
      : null;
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
      (survivor.actionsLeft < 1 && freeAttackBonus === null) ||
      !survivor.equipped.some((weapon) => weapon?.id === mode.weapon.id) ||
      !this.getValidTargetZones(mode.weapon, survivor).some((zone) => zone.id === mode.zoneId)
    ) {
      return null;
    }

    const diceCount = mode.weapon.dice + Number(skills.includes('PLUS_ONE_DICE'));
    const effectiveAccuracy = Math.max(
      2,
      mode.weapon.accuracy - Number(skills.includes('PLUS_ONE_TO_HIT')),
    );
    const effectiveDamage = mode.weapon.damage + Number(
      survivor.unlockedSkills.some((skill) => skill.id === 'PLUS_ONE_DAMAGE'),
    );
    const initialRoll = Array.from({ length: diceCount }, () =>
      Math.floor(Math.random() * 6) + 1,
    );
    const failedIndices = survivor.unlockedSkills.some(
      (skill) => skill.id === 'LUCKY_REROLL',
    )
      ? initialRoll.flatMap((die, index) => die < effectiveAccuracy ? [index] : [])
      : [];
    const failedDice = failedIndices.map((index) => initialRoll[index]);
    const rerolledDice = failedIndices.map(() => Math.floor(Math.random() * 6) + 1);
    const roll = [...initialRoll];
    failedIndices.forEach((index, rerollIndex) => {
      roll[index] = rerolledDice[rerollIndex];
    });
    const hits =
      initialRoll.filter((die) => die >= effectiveAccuracy).length +
      rerolledDice.filter((die) => die >= effectiveAccuracy).length;
    const reroll = failedIndices.length > 0
      ? { failed: failedDice, results: rerolledDice }
      : null;
    const targetNames: string[] = [];
    const killedTargets: string[] = [];
    let targetId: string | null = null;
    let damageDealt = 0;

    if (
      !this.state.spendAction(
        survivor.id,
        `atacar con ${mode.weapon.name}`,
        freeAttackBonus,
      )
    ) return null;

    if (isRanged) {
      const rangedResult = this.resolveRangedHits(
        mode.zoneId,
        effectiveDamage,
        hits,
      );
      targetNames.push(...rangedResult.targetNames);
      killedTargets.push(...rangedResult.killedTargets);
      targetId = rangedResult.targetId;
      damageDealt = rangedResult.damageDealt;
    } else if (zombie) {
      const meleeResult = this.resolveMeleeHits(zombie, effectiveDamage, hits, survivor);
      targetNames.push(meleeResult.targetName);
      if (meleeResult.killed) killedTargets.push(meleeResult.targetName);
      targetId = zombie.id;
      damageDealt = meleeResult.damageDealt;
    }

    this.state.cancelTargeting();
    const uniqueTargetNames = [...new Set(targetNames)];
    return {
      roll,
      initialRoll,
      reroll,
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
    effectiveDamage: number,
    hits: number,
    survivor: Survivor,
  ): { targetName: string; damageDealt: number; killed: boolean } {
    const stats = ZOMBIE_CATALOG[zombie.type];
    const damageDealt = effectiveDamage >= stats.minDamageRequired
      ? hits * effectiveDamage
      : 0;
    const remainingHp = zombie.hp - damageDealt;
    const killed = damageDealt > 0 && remainingHp <= 0;

    if (killed) {
      this.removeZombie(zombie, survivor.id);
    } else if (damageDealt > 0) {
      this.state.zombies.update((zombies) =>
        zombies.map((candidate) =>
          candidate.id === zombie.id && candidate.zoneId === zombie.zoneId
            ? { ...candidate, hp: remainingHp }
            : candidate,
        ),
      );
    }

    return { targetName: stats.name, damageDealt, killed };
  }

  private resolveRangedHits(
    targetZoneId: string,
    effectiveDamage: number,
    hits: number,
  ): { targetId: string | null; targetNames: string[]; killedTargets: string[]; damageDealt: number } {
    const targetNames: string[] = [];
    const killedTargets: string[] = [];
    let targetId: string | null = null;
    let damageDealt = 0;

    for (let hit = 0; hit < hits; hit += 1) {
      const survivor = this.state.survivors().find(
        (candidate) => candidate.zoneId === targetZoneId && candidate.hp > 0,
      );
      if (survivor) {
        targetId ??= survivor.id;
        targetNames.push(survivor.name);
        this.state.damageSurvivor(survivor.id);
        damageDealt += 1;
        continue;
      }

      const target = this.findRangedZombieTarget(targetZoneId);
      if (!target) break;

      const stats = ZOMBIE_CATALOG[target.type];
      targetId ??= target.id;
      targetNames.push(stats.name);
      if (effectiveDamage < stats.minDamageRequired) break;

      damageDealt += effectiveDamage;
      const remainingHp = target.hp - effectiveDamage;
      if (remainingHp <= 0) {
        killedTargets.push(stats.name);
        this.removeZombie(target, this.state.activeSurvivorId(), targetZoneId);
      } else {
        this.state.zombies.update((zombies) =>
          zombies.map((candidate) =>
            candidate.id === target.id && candidate.zoneId === targetZoneId
              ? { ...candidate, hp: remainingHp }
              : candidate,
          ),
        );
      }
    }

    return { targetId, targetNames, killedTargets, damageDealt };
  }

  private findRangedZombieTarget(targetZoneId: string): Zombie | undefined {
    const zombies = this.state.zombies().filter(
      (zombie) => zombie.zoneId === targetZoneId,
    );
    for (const type of RANGED_TARGET_PRIORITY) {
      const target = zombies.find((zombie) => zombie.type === type);
      if (target) return target;
    }
    return undefined;
  }

  private removeZombie(
    zombie: Zombie,
    survivorId: string,
    targetZoneId = zombie.zoneId,
  ): void {
    const stats = ZOMBIE_CATALOG[zombie.type];
    this.state.zombies.update((zombies) =>
      zombies.filter(
        (candidate) =>
          candidate.id !== zombie.id || candidate.zoneId !== targetZoneId,
      ),
    );
    this.state.zombieStock.update((stock) => ({
      ...stock,
      [zombie.type]: stock[zombie.type] + 1,
    }));
    this.state.recordZombieKill(survivorId, zombie.type);
    this.state.addExperience(survivorId, stats.xpReward);
  }
}
