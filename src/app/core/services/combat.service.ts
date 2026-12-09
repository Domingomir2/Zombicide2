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

  /** Uses BoardService's logical-zone range and line-of-sight rules for attack targets. */
  getValidTargetZones(weapon: Weapon, survivor: Survivor): Zone[] {
    return this.boardService
      .getValidAttackZones(survivor.zoneId, weapon, this.state.zones())
      .filter((zone) =>
        this.state.zombies().some((zombie) =>
          this.boardService.areSameLogicalZone(zombie.zoneId, zone.id, this.state.zones()),
        ),
      );
  }

  logAttackResult(result: CombatResult): void {
    const impact = result.damageDealt > 0
      ? `${result.damageDealt} de daño${result.killedTargets.length ? `; eliminado(s): ${result.killedTargets.join(', ')}` : ''}.`
      : result.hits > 0
        ? 'Sin daño; el objetivo absorbe los impactos.'
        : 'Ningún dado alcanzó la precisión necesaria.';
    const reroll = result.reroll
      ? ` | Suerte repite [${result.reroll.failed.join(', ')}] -> [${result.reroll.results.join(', ')}]`
      : '';
    const dice = `Tirada: [${result.initialRoll.join(', ')}]${reroll} | Total: ${result.hits} ${result.hits === 1 ? 'impacto' : 'impactos'}.`;
    this.state.addCombatLog(`${result.targetName}: ${dice} ${impact}`);
  }

  resolveTargetedAttack(zombieId?: string): CombatResult | null {
    const mode = this.state.targetingMode();
    const survivor = this.state.activeSurvivor();
    const isRanged = mode !== null && mode.weapon.range[1] >= 1;
    const skills = survivor.unlockedSkills.map((skill) => skill.id);
    const freeAttackBonus = mode
      ? this.state.availableFreeAttackBonus(survivor, mode.weapon)
      : null;
    const validTargetZoneIds = mode
      ? new Set(
          this.getValidTargetZones(mode.weapon, survivor).map((zone) => zone.id),
        )
      : new Set<string>();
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
      (!isRanged &&
        (!zombie ||
          !this.boardService.areSameLogicalZone(
            zombie.zoneId,
            mode.zoneId,
            this.state.zones(),
          ))) ||
      (survivor.actionsLeft < 1 && freeAttackBonus === null) ||
      !survivor.equipped.some((weapon) => weapon?.id === mode.weapon.id) ||
      !validTargetZoneIds.has(mode.zoneId)
    ) {
      return null;
    }

    const bonusDice = survivor.unlockedSkills.filter(
      (skill) =>
        skill.id === 'PLUS_ONE_DICE' &&
        (skill.weaponRange !== 'RANGED' || isRanged),
    ).length;
    const diceCount = mode.weapon.dice + bonusDice;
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
    const successfulHits =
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
        successfulHits,
      );
      targetNames.push(...rangedResult.targetNames);
      killedTargets.push(...rangedResult.killedTargets);
      targetId = rangedResult.targetId;
      damageDealt = rangedResult.damageDealt;
    } else if (zombie) {
      const meleeResult = this.resolveMeleeHits(
        zombie,
        effectiveDamage,
        successfulHits,
        survivor,
      );
      targetNames.push(meleeResult.targetName);
      if (meleeResult.killed) killedTargets.push(meleeResult.targetName);
      targetId = zombie.id;
      damageDealt = meleeResult.damageDealt;
    }

    this.state.cancelTargeting();
    this.state.completeSurvivorAction(survivor.id);
    const uniqueTargetNames = [...new Set(targetNames)];
    return {
      roll,
      initialRoll,
      reroll,
      hits: successfulHits,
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
    successfulHits: number,
    survivor: Survivor,
  ): { targetName: string; damageDealt: number; killed: boolean } {
    const stats = ZOMBIE_CATALOG[zombie.type];
    let damageDealt = 0;
    let killed = false;

    for (let hit = 0; hit < successfulHits; hit += 1) {
      if (killed || effectiveDamage < stats.minDamageRequired) continue;

      const remainingHp = zombie.hp - damageDealt;
      damageDealt += Math.min(effectiveDamage, remainingHp);
      killed = remainingHp <= effectiveDamage;
    }

    const remainingHp = zombie.hp - damageDealt;
    if (killed) {
      killed = this.removeZombie(zombie, survivor.id);
      if (!killed) damageDealt = 0;
    } else if (damageDealt > 0) {
      this.state.updateZombieHp(zombie.id, zombie.zoneId, remainingHp);
    }

    return { targetName: stats.name, damageDealt, killed };
  }

  private resolveRangedHits(
    targetZoneId: string,
    effectiveDamage: number,
    successfulHits: number,
  ): { targetId: string | null; targetNames: string[]; killedTargets: string[]; damageDealt: number } {
    const targetNames: string[] = [];
    const killedTargets: string[] = [];
    const targetZoneIds = new Set(
      this.boardService.getLogicalZoneIds(targetZoneId, this.state.zones()),
    );
    let targetId: string | null = null;
    let damageDealt = 0;

    for (let hit = 0; hit < successfulHits; hit += 1) {
      const survivor = this.state.survivors().find(
        (candidate) => candidate.hp > 0 && targetZoneIds.has(candidate.zoneId),
      );
      if (survivor) {
        targetId ??= survivor.id;
        targetNames.push(survivor.name);
        this.state.damageSurvivor(
          survivor.id,
          1,
          `fuego amigo de ${this.state.activeSurvivor().name} en la zona ${targetZoneId.replace('z-', '')}`,
        );
        damageDealt += 1;
        if (this.state.status() === 'DEFEAT') break;
        continue;
      }

      const target = this.findRangedZombieTarget(targetZoneIds);
      if (!target) break;

      const stats = ZOMBIE_CATALOG[target.type];
      targetId ??= target.id;
      targetNames.push(stats.name);
      if (effectiveDamage < stats.minDamageRequired) break;

      damageDealt += Math.min(effectiveDamage, target.hp);
      const remainingHp = target.hp - effectiveDamage;
      if (remainingHp <= 0) {
        killedTargets.push(stats.name);
        this.removeZombie(target, this.state.activeSurvivorId());
      } else {
        this.state.updateZombieHp(target.id, target.zoneId, remainingHp);
      }
    }

    return { targetId, targetNames, killedTargets, damageDealt };
  }

  private findRangedZombieTarget(logicalZoneIds: ReadonlySet<string>): Zombie | undefined {
    const zombies = this.state.zombies().filter(
      (zombie) => logicalZoneIds.has(zombie.zoneId),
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
  ): boolean {
    const removed = this.state.removeZombie(zombie.id, targetZoneId);
    if (!removed) return false;

    const stats = ZOMBIE_CATALOG[removed.type];
    this.state.zombieStock.update((stock) => ({
      ...stock,
      [removed.type]: stock[removed.type] + 1,
    }));
    this.state.recordZombieKill(survivorId, removed.type);
    this.state.addExperience(survivorId, stats.xpReward);
    return true;
  }
}
