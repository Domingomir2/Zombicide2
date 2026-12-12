import { Injectable, computed, inject } from '@angular/core';
import type { CombatResult, Weapon } from '../models/card.models';
import type { Survivor, Zombie } from '../models/entity.models';
import type { Zone } from '../models/board.models';
import type { TargetingMode, ZombieType } from '../models/game.models';
import { weaponHandsRequired } from '../models/weapon-inventory.utils';
import { BoardService } from './board.service';
import { GameStateService } from './game-state.service';
import { ZombieCatalogService } from './zombie-catalog.service';

const RANGED_TARGET_PRIORITY: ZombieType[] = ['WALKER', 'FATTY', 'ABOMINATION', 'RUNNER'];
const baseWeaponId = (id: string): string =>
  id.replace(
    /(?:[-_:](?:instance|copy|duplicate)[-_:]?[\w-]+|[-_:][\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|[-_:]\d+|[#@~][\w-]+)$/i,
    '',
  );

@Injectable({ providedIn: 'root' })
export class CombatService {
  private readonly state = inject(GameStateService);
  private readonly boardService = inject(BoardService);
  private readonly zombieCatalog = inject(ZombieCatalogService);

  readonly validTargetZones = computed(() => {
    const targeting = this.state.targetingMode();
    const survivor = this.state.activeSurvivor();
    return targeting?.stage === 'ZONE' && survivor
      ? this.getValidTargetZones(targeting.weapon, survivor)
      : [];
  });

  isDualWielding(survivor: Survivor, weapon: Weapon): boolean {
    const [first, second] = survivor.equipped;
    if (
      !first ||
      !second ||
      weaponHandsRequired(weapon) !== 1 ||
      weaponHandsRequired(first) !== 1 ||
      weaponHandsRequired(second) !== 1 ||
      weapon.isConsumable === true ||
      first.isConsumable === true ||
      second.isConsumable === true ||
      weapon.category === 'UTILITY' ||
      first.category === 'UTILITY' ||
      second.category === 'UTILITY' ||
      weapon.dualWieldable !== true ||
      first.dualWieldable !== true ||
      second.dualWieldable !== true
    ) {
      return false;
    }

    const matchesWeapon = (candidate: Weapon): boolean =>
      candidate.name === weapon.name ||
      baseWeaponId(candidate.id) === baseWeaponId(weapon.id);
    return matchesWeapon(first) && matchesWeapon(second);
  }

  attackDiceCount(
    survivor: Survivor,
    weapon: Weapon,
    targetZoneId?: string,
  ): number {
    const baseDice = weapon.dice * (this.isDualWielding(survivor, weapon) ? 2 : 1);
    const isRanged = weapon.range[1] >= 1;
    const bonusDice = survivor.unlockedSkills.filter(
      (skill) =>
        (skill.id === 'PLUS_ONE_DICE' &&
          (skill.weaponRange !== 'RANGED' || isRanged)) ||
        (skill.id === 'PLUS_ONE_DICE_MELEE' && !isRanged) ||
        (skill.id === 'PLUS_ONE_DICE_RANGED' && isRanged),
    ).length;
    const targetZoneHasAbomination = targetZoneId !== undefined &&
      this.state.zombies().some((zombie) =>
        zombie.type === 'ABOMINATION' &&
        this.boardService.areSameLogicalZone(zombie.zoneId, targetZoneId, this.state.zones()),
      );
    return baseDice + bonusDice + Number(
      targetZoneHasAbomination && this.state.hasSurvivorSkill(survivor, 'HALLOWEEN_HUNTER'),
    );
  }

  /** Uses BoardService's logical-zone range and line-of-sight rules for attack targets. */
  getValidTargetZones(weapon: Weapon, survivor: Survivor): Zone[] {
    if (this.state.isSurvivorInVehicle(survivor.id)) return [];
    const isMolotov = this.isMolotovWeapon(weapon);
    const attackWeapon = this.state.hasSurvivorSkill(survivor, 'POINT_BLANK') &&
        weapon.range[1] >= 1
      ? { ...weapon, range: [0, weapon.range[1]] as Weapon['range'] }
      : weapon;
    return this.boardService
      .getValidAttackZones(survivor.zoneId, attackWeapon, this.state.zones())
      .filter((zone) => {
        const logicalZoneIds = new Set(
          this.boardService.getLogicalZoneIds(zone.id, this.state.zones()),
        );
        const isRanged = weapon.range[1] >= 1 && !isMolotov;
        const hasAttackableZombie = this.state.zombies().some((zombie) =>
          logicalZoneIds.has(zombie.zoneId) &&
          (!isRanged || !this.hasZombieAbility(zombie, 'RANGED_IMMUNE')),
        );
        return hasAttackableZombie ||
          (isMolotov &&
            this.state.survivors().some((candidate) =>
              candidate.hp > 0 && logicalZoneIds.has(candidate.zoneId),
            ));
      });
  }

  logAttackResult(result: CombatResult): void {
    if (result.initialRoll.length === 0) {
      const affected = result.targetNames.length
        ? `Afectados: ${result.targetNames.join(', ')}.`
        : 'No había objetivos en la zona.';
      const eliminated = result.killedTargets.length
        ? ` Eliminados: ${result.killedTargets.join(', ')}.`
        : '';
      this.state.addCombatLog(`${result.targetName}. ${affected}${eliminated}`);
      return;
    }

    const impact = result.damageDealt > 0
      ? `${result.damageDealt} de daño${result.killedTargets.length ? `; eliminado(s): ${result.killedTargets.join(', ')}` : ''}.`
      : result.hits > 0
        ? 'Sin daño; el objetivo absorbe los impactos.'
        : 'Ningún dado alcanzó la precisión necesaria.';
    const reroll = result.reroll
      ? ` | Se repiten [${result.reroll.failed.join(', ')}] -> [${result.reroll.results.join(', ')}]`
      : '';
    const dice = `Tirada: [${result.initialRoll.join(', ')}]${reroll} | Total: ${result.hits} ${result.hits === 1 ? 'impacto' : 'impactos'}.`;
    this.state.addCombatLog(`${result.targetName}: ${dice} ${impact}`);
  }

  resolveTargetedAttack(
    zombieId?: string,
    preferredZombieKey?: string,
  ): CombatResult | null {
    const mode = this.state.targetingMode();
    const survivor = this.state.activeSurvivor();
    if (mode && this.isMolotovWeapon(mode.weapon)) {
      return this.resolveMolotovAttack(mode, survivor);
    }

    const isRanged = mode !== null && mode.weapon.range[1] >= 1;
    const requiresSpecificRangedTarget = isRanged && mode?.stage === 'ZOMBIE';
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
      ? requiresSpecificRangedTarget
        ? mode?.stage === 'ZOMBIE' && zombieId !== undefined
        : mode?.stage === 'RESOLVE'
      : mode?.stage === 'ZOMBIE';
    const zombie = zombieId
      ? this.state.zombies().find((candidate) => candidate.id === zombieId)
      : undefined;
    const targetZoneIds = mode?.zoneId
      ? new Set(this.boardService.getLogicalZoneIds(mode.zoneId, this.state.zones()))
      : new Set<string>();
    const preferredTargetKey = preferredZombieKey ?? (zombie?.catalogId ?? zombie?.type);
    const needsMeleePreference = !isRanged &&
      mode?.zoneId !== null &&
      mode?.zoneId !== undefined &&
      this.state.hasMultipleZombieTargetTypes(mode.zoneId);
    const hasValidMeleePreference = preferredTargetKey !== undefined &&
      this.state.zombies().some((candidate) =>
        targetZoneIds.has(candidate.zoneId) &&
        (candidate.catalogId ?? candidate.type) === preferredTargetKey,
      );

    if (
      !mode ||
      this.state.isSurvivorInVehicle(survivor.id) ||
      !stageIsValid ||
      !mode.zoneId ||
      (requiresSpecificRangedTarget &&
        (!zombie ||
          !this.boardService.areSameLogicalZone(
            zombie.zoneId,
            mode.zoneId,
            this.state.zones(),
          ) ||
          (isRanged && this.hasZombieAbility(zombie, 'RANGED_IMMUNE')))) ||
      (needsMeleePreference && !hasValidMeleePreference) ||
      (survivor.actionsLeft < 1 &&
        freeAttackBonus === null &&
        !this.state.hasAvailableBakedFreeAction(survivor)) ||
      !survivor.equipped.some((weapon) => weapon?.id === mode.weapon.id) ||
      !validTargetZoneIds.has(mode.zoneId)
    ) {
      return null;
    }

    const isDualWielding = this.isDualWielding(survivor, mode.weapon);
    const diceCount = this.attackDiceCount(survivor, mode.weapon, mode.zoneId);
    const effectiveAccuracy = Math.max(
      2,
      mode.weapon.accuracy -
        Number(skills.includes('PLUS_ONE_TO_HIT')) -
        Number(!isRanged && this.state.hasSurvivorSkill(survivor, 'PLUS_ONE_TO_HIT_MELEE')),
    );
    const targetHasAbomination = this.state.zombies().some((target) =>
      target.type === 'ABOMINATION' &&
      this.boardService.areSameLogicalZone(target.zoneId, mode.zoneId!, this.state.zones()),
    );
    const slayerBonus = !isRanged &&
      targetHasAbomination &&
      this.state.hasSurvivorSkill(survivor, 'SLAYER_MELEE_ABOM') &&
      !survivor.turnBonuses.slayerMeleeAbomUsed;
    const baseDamage = !isRanged && this.state.hasSurvivorSkill(survivor, 'SUPER_STRENGTH')
      ? Math.max(2, mode.weapon.damage)
      : mode.weapon.damage;
    const effectiveDamage = baseDamage +
      Number(survivor.unlockedSkills.some((skill) => skill.id === 'PLUS_ONE_DAMAGE')) +
      Number(slayerBonus);
    const initialRoll = Array.from({ length: diceCount }, () =>
      Math.floor(Math.random() * 6) + 1,
    );
    const ammoEffect = mode.weapon.ammoType === 'BULLETS'
      ? 'REROLL_BULLETS'
      : mode.weapon.ammoType === 'SHELLS'
        ? 'REROLL_SHELLS'
        : null;
    const hasAmmoReroll = ammoEffect !== null &&
      [...survivor.equipped, ...survivor.backpack].some(
        (item) => item?.utilityEffect === ammoEffect,
      );
    const canReroll = hasAmmoReroll || survivor.unlockedSkills.some(
      (skill) => skill.id === 'LUCKY_REROLL',
    );
    const failedIndices = canReroll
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

    const actionDescription = isDualWielding
      ? `atacar con Par Conjuntado de ${mode.weapon.name} (${diceCount} dados)`
      : `atacar con ${mode.weapon.name}`;
    if (!this.state.spendAction(survivor.id, actionDescription, freeAttackBonus)) return null;
    if (isDualWielding) {
      this.state.addCombatLog(
        `${survivor.name} ataca con Par Conjuntado de ${mode.weapon.name} (${diceCount} dados).`,
      );
    }
    if (slayerBonus) this.state.consumeSlayerMeleeBonus(survivor.id);

    if (isRanged) {
      const rangedResult = this.resolveRangedHits(
        mode.zoneId,
        effectiveDamage,
        successfulHits,
        requiresSpecificRangedTarget ? zombieId : undefined,
      );
      targetNames.push(...rangedResult.targetNames);
      killedTargets.push(...rangedResult.killedTargets);
      targetId = rangedResult.targetId;
      damageDealt = rangedResult.damageDealt;
    } else {
      const meleeResult = this.resolveMeleeHits(
        mode.zoneId,
        effectiveDamage,
        successfulHits,
        survivor,
        preferredTargetKey,
      );
      targetNames.push(...meleeResult.targetNames);
      killedTargets.push(...meleeResult.killedTargets);
      targetId = meleeResult.targetId;
      damageDealt = meleeResult.damageDealt;
    }

    this.state.cancelTargeting();
    if (killedTargets.length > 0) this.state.grantHitAndRunMove(survivor.id);
    if (survivor.bloodlustAttackPending === true) {
      this.state.finishBloodlustAttack(survivor.id);
    }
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

  private resolveMolotovAttack(
    mode: TargetingMode,
    survivor: Survivor,
  ): CombatResult | null {
    const targetZoneId = mode.zoneId;
    const freeAttackBonus = this.state.availableFreeAttackBonus(survivor, mode.weapon);
    if (
      this.state.isSurvivorInVehicle(survivor.id) ||
      mode.stage !== 'RESOLVE' ||
      targetZoneId === null ||
      (survivor.actionsLeft < 1 &&
        freeAttackBonus === null &&
        !this.state.hasAvailableBakedFreeAction(survivor)) ||
      !survivor.equipped.some((weapon) => weapon?.id === mode.weapon.id) ||
      !this.getValidTargetZones(mode.weapon, survivor).some((zone) => zone.id === targetZoneId)
    ) {
      return null;
    }
    if (!this.state.spendAction(
      survivor.id,
      `atacar con ${mode.weapon.name}`,
      freeAttackBonus,
    )) return null;

    const result = this.resolveMolotov(targetZoneId, survivor);
    if (result.killedTargets.length > 0) this.state.grantHitAndRunMove(survivor.id);
    if (!this.state.discardInventoryWeapon(survivor.id, mode.weapon)) {
      throw new Error('No se pudo consumir el Cóctel Molotov.');
    }
    this.state.cancelTargeting();
    const survivorAfterDetonation = this.state.survivors().find(
      (candidate) => candidate.id === survivor.id,
    );
    const hasBackpackItems = survivorAfterDetonation !== undefined &&
      survivorAfterDetonation.hp > 0 &&
      survivorAfterDetonation.backpack.some((item) => item !== null);
    const openedReorganization = hasBackpackItems &&
      this.state.openFreeInventoryReorganization(survivor.id);
    if (!openedReorganization) this.state.completeSurvivorAction(survivor.id);
    return {
      roll: [],
      initialRoll: [],
      reroll: null,
      hits: 0,
      targetId: result.targetId,
      targetName: `El Cóctel Molotov de ${survivor.name} detona en la zona ${targetZoneId.replace('z-', '')}`,
      targetNames: [...new Set(result.targetNames)],
      killedTargets: result.killedTargets,
      damageDealt: result.damageDealt,
      killed: result.killedTargets.length > 0,
    };
  }

  private resolveMeleeHits(
    targetZoneId: string,
    effectiveDamage: number,
    successfulHits: number,
    survivor: Survivor,
    preferredTargetKey?: string,
  ): { targetId: string | null; targetNames: string[]; killedTargets: string[]; damageDealt: number } {
    const targetZoneIds = new Set(
      this.boardService.getLogicalZoneIds(targetZoneId, this.state.zones()),
    );
    const candidates = this.state.zombies()
      .filter((zombie) =>
        targetZoneIds.has(zombie.zoneId) &&
        effectiveDamage >= this.zombieCatalog.statsForZombie(zombie).minDamageRequired,
      )
      .sort((first, second) =>
        Number((second.catalogId ?? second.type) === preferredTargetKey) -
        Number((first.catalogId ?? first.type) === preferredTargetKey),
      );
    const targetNames: string[] = [];
    const killedTargets: string[] = [];
    let targetId: string | null = null;
    let damageDealt = 0;

    for (let hit = 0; hit < successfulHits; hit += 1) {
      const target = candidates.shift();
      if (!target) break;
      const stats = this.zombieCatalog.statsForZombie(target);
      if (!this.removeZombie(target, survivor.id)) continue;
      targetId ??= target.id;
      targetNames.push(stats.name);
      killedTargets.push(stats.name);
      damageDealt += Math.min(effectiveDamage, target.hp);
      if (stats.specialAbilities?.includes('TOXIC_SPLASH')) {
        this.state.damageSurvivor(
          survivor.id,
          1,
          `salpicadura tóxica de ${stats.name}`,
        );
      }
    }

    return { targetId, targetNames, killedTargets, damageDealt };
  }

  private resolveRangedHits(
    targetZoneId: string,
    effectiveDamage: number,
    successfulHits: number,
    selectedZombieId?: string,
  ): { targetId: string | null; targetNames: string[]; killedTargets: string[]; damageDealt: number } {
    const targetNames: string[] = [];
    const killedTargets: string[] = [];
    const targetZoneIds = new Set(
      this.boardService.getLogicalZoneIds(targetZoneId, this.state.zones()),
    );
    let targetId: string | null = null;
    let damageDealt = 0;

    for (let hit = 0; hit < successfulHits; hit += 1) {
      const survivor = selectedZombieId
        ? undefined
        : this.state.survivors().find(
            (candidate) =>
              candidate.hp > 0 &&
              targetZoneIds.has(candidate.zoneId) &&
              !this.state.hasSurvivorSkill(candidate, 'LOW_PROFILE'),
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

      const selectedZombie = selectedZombieId
        ? this.state.zombies().find((candidate) =>
            candidate.id === selectedZombieId &&
            targetZoneIds.has(candidate.zoneId) &&
            !this.hasZombieAbility(candidate, 'RANGED_IMMUNE'),
          )
        : undefined;
      const target = selectedZombie ?? this.findRangedZombieTarget(targetZoneIds);
      if (!target) break;

      const stats = this.zombieCatalog.statsForZombie(target);
      targetId ??= target.id;
      targetNames.push(stats.name);
      if (
        effectiveDamage < stats.minDamageRequired ||
        (effectiveDamage === 1 && stats.specialAbilities?.includes('ARMORED_RANGED'))
      ) break;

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

  private resolveMolotov(
    targetZoneId: string,
    survivor: Survivor,
  ): { targetId: string | null; targetNames: string[]; killedTargets: string[]; damageDealt: number } {
    const targetZoneIds = new Set(
      this.boardService.getLogicalZoneIds(targetZoneId, this.state.zones()),
    );
    const targetNames: string[] = [];
    const killedTargets: string[] = [];
    let targetId: string | null = null;
    let damageDealt = 0;

    for (const zombie of this.state.zombies().filter((candidate) =>
      targetZoneIds.has(candidate.zoneId),
    )) {
      const stats = this.zombieCatalog.statsForZombie(zombie);
      targetId ??= zombie.id;
      targetNames.push(stats.name);
      const damage = stats.specialAbilities?.includes('MOLOTOV_RESISTANT')
        ? Math.min(2, zombie.hp)
        : zombie.hp;
      damageDealt += damage;
      if (damage >= zombie.hp) {
        if (this.removeZombie(zombie, survivor.id)) killedTargets.push(stats.name);
      } else {
        this.state.updateZombieHp(zombie.id, zombie.zoneId, zombie.hp - damage);
      }
    }

    for (const target of this.state.survivors().filter((candidate) =>
      candidate.hp > 0 &&
      targetZoneIds.has(candidate.zoneId) &&
      !this.state.hasSurvivorSkill(candidate, 'LOW_PROFILE'),
    )) {
      targetId ??= target.id;
      targetNames.push(target.name);
      damageDealt += target.hp;
      this.state.damageSurvivor(
        target.id,
        target.hp,
        `Cóctel Molotov de ${survivor.name} en la zona ${targetZoneId.replace('z-', '')}`,
      );
      if (this.state.survivors().find((candidate) => candidate.id === target.id)?.hp === 0) {
        killedTargets.push(target.name);
      }
    }

    return { targetId, targetNames, killedTargets, damageDealt };
  }

  private isMolotovWeapon(weapon: Weapon): boolean {
    return weapon.isMolotov === true || weapon.id === 'molotov';
  }

  private findRangedZombieTarget(logicalZoneIds: ReadonlySet<string>): Zombie | undefined {
    const zombies = this.state.zombies().filter(
      (zombie) =>
        logicalZoneIds.has(zombie.zoneId) &&
        !this.hasZombieAbility(zombie, 'RANGED_IMMUNE'),
    );
    for (const type of RANGED_TARGET_PRIORITY) {
      const target = zombies.find((zombie) =>
        zombie.type === type && !this.hasZombieAbility(zombie, 'LOW_TARGET_PRIORITY'),
      );
      if (target) return target;
    }
    return zombies.find((zombie) => this.hasZombieAbility(zombie, 'LOW_TARGET_PRIORITY'));
  }

  private removeZombie(
    zombie: Zombie,
    survivorId: string,
    targetZoneId = zombie.zoneId,
  ): boolean {
    const removed = this.state.removeZombie(zombie.id, targetZoneId);
    if (!removed) return false;

    const stats = this.zombieCatalog.statsForZombie(removed);
    this.state.zombieStock.update((stock) => ({
      ...stock,
      [removed.type]: stock[removed.type] + 1,
    }));
    this.state.recordZombieKill(survivorId, removed.type);
    this.state.addExperience(survivorId, stats.xpReward);
    return true;
  }

  private hasZombieAbility(
    zombie: Zombie,
    ability: 'RANGED_IMMUNE' | 'LOW_TARGET_PRIORITY',
  ): boolean {
    return this.zombieCatalog.statsForZombie(zombie).specialAbilities?.includes(ability) === true;
  }
}
