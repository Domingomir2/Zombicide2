import { Injectable, inject, signal } from '@angular/core';
import type { Zombie, ZombieStats } from '../models/entity.models';
import type { DangerLevel, ZombieType } from '../models/game.models';
import { BoardService } from './board.service';
import { GameStateService } from './game-state.service';
import { ZombieCatalogService } from './zombie-catalog.service';

interface ZombieAttack {
  zombieId: string;
  zoneId: string;
  logicalZoneKey: string;
  type: ZombieType;
}

@Injectable({ providedIn: 'root' })
export class AiDirectorService {
  private readonly state = inject(GameStateService);
  private readonly boardService = inject(BoardService);
  private readonly zombieCatalog = inject(ZombieCatalogService);
  readonly isRunning = signal(false);

  constructor() {
    this.state.registerUniqueBossActivationHandler((zombieId) =>
      this.activateUniqueBossImmediately(zombieId),
    );
  }

  async activateUniqueBossImmediately(zombieId: string): Promise<void> {
    const zombie = this.state.zombies().find((candidate) =>
      candidate.id === zombieId && candidate.hp > 0,
    );
    if (!zombie) return;
    const attacks: ZombieAttack[] = [];
    this.activateZombie(zombieId, attacks);
    await this.resolveZombieAttacks(attacks);
    this.state.markLocalMutation();
  }

  async executeZombiePhase(): Promise<void> {
    if (this.isRunning()) return;
    this.isRunning.set(true);
    try {
      if (!this.state.beginZombiePhase()) return;
      this.state.addCombatLog('Fase de zombis iniciada.');
      this.state.addObjectiveNoiseTokens();

      const zombiesAtPhaseStart = this.state.zombies().filter((zombie) => zombie.hp > 0);
      const maxActions = Math.max(
        1,
        ...zombiesAtPhaseStart.map((zombie) =>
          this.zombieCatalog.statsForZombie(zombie).actionsPerTurn,
        ),
      );
      for (let action = 1; action <= maxActions; action += 1) {
        const attacks: ZombieAttack[] = [];
        for (const zombie of zombiesAtPhaseStart) {
          if (this.zombieCatalog.statsForZombie(zombie).actionsPerTurn < action) continue;
          await this.wait(500);
          this.activateZombie(zombie.id, attacks);
        }
        await this.resolveZombieAttacks(attacks);
        if (!this.isZombiePhaseActive()) return;
      }

      await this.wait(500);
      this.spawnZombies();
      this.regenerateZombies();

      await this.wait(500);
      this.state.finishZombiePhase();
      this.state.addCombatLog('Fase final completada. Ruido eliminado y nuevas acciones asignadas.');
    } finally {
      this.isRunning.set(false);
    }
  }

  spawnBuildingRooms(roomIds: string[]): void {
    const requestedRoomIds = new Set(roomIds);
    const zones = this.state.zones();
    const connectedRooms = zones.filter(
      (zone) => requestedRoomIds.has(zone.id) && zone.type === 'BUILDING',
    );
    if (connectedRooms.length === 0) return;

    const roomGroups = new Map<string, typeof connectedRooms>();
    for (const room of connectedRooms) {
      const key = room.roomGroupId ? `group:${room.roomGroupId}` : `zone:${room.id}`;
      const group = roomGroups.get(key) ?? [];
      group.push(room);
      roomGroups.set(key, group);
    }
    const roomsToSpawn = Array.from(roomGroups.values())
      .map((requestedRooms) => {
        const room = requestedRooms[0];
        if (!room) return null;
        const groupIds = new Set(this.boardService.getLogicalZoneIds(room.id, zones));
        const members = zones.filter(
          (zone) => groupIds.has(zone.id) && zone.type === 'BUILDING',
        );
        return {
          room,
          members,
          shouldSpawn: members.every((member) => !member.hasSpawned),
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    const connectedRoomIds = new Set(
      connectedRooms.flatMap((room) => this.boardService.getLogicalZoneIds(room.id, zones)),
    );
    const roomIdsToSpawn = new Set(
      roomsToSpawn
        .filter((entry) => entry.shouldSpawn)
        .flatMap((entry) => entry.members.map((member) => member.id)),
    );
    this.state.zones.update((zones) =>
      zones.map((zone) =>
        connectedRoomIds.has(zone.id)
          ? {
              ...zone,
              isRevealed: true,
              hasSpawned: zone.hasSpawned === true || roomIdsToSpawn.has(zone.id),
            }
          : zone,
      ),
    );

    const exhaustedTypesLogged = new Set<ZombieType>();
    let spawnedCount = 0;
    for (const room of roomsToSpawn.filter((entry) => entry.shouldSpawn)) {
      const types = this.getSpawnTypes(this.state.dangerLevel());
      const enemy = this.chooseSpawnVariant(this.state.dangerLevel(), types);
      if (!enemy) break;
      if (!this.spawnZombieInZone(room.room.id, enemy)) {
        if (!exhaustedTypesLogged.has(enemy.type)) {
          exhaustedTypesLogged.add(enemy.type);
          this.state.addCombatLog(
            `Límite de miniaturas alcanzado para ${this.getZombiePluralName(enemy.type)}; se omite esta aparición sin declarar derrota.`,
          );
        }
        continue;
      }
      spawnedCount += 1;
    }

    const roomCount = roomsToSpawn.length;
    const roomLabel = roomCount === 1 ? 'habitación' : 'habitaciones';
    const zombieLabel = spawnedCount === 1 ? 'zombi' : 'zombis';
    this.state.addCombatLog(
      `¡Puerta abierta! Se revelan ${roomCount} ${roomLabel} y aparecen ${spawnedCount} ${zombieLabel}.`,
    );
    this.state.markLocalMutation();
  }

  /** Attacks once in the current logical zone, otherwise advances through the logical-zone BFS. */
  private activateZombie(zombieId: string, attacks: ZombieAttack[]): void {
    const zombie = this.state.zombies().find(
      (candidate) => candidate.id === zombieId && candidate.hp > 0,
    );
    if (!zombie) return;
    if ((zombie.stunnedTurnsRemaining ?? 0) > 0) return;
    if (
      (zombie.isGameMaster === true || zombie.uniqueBossId !== undefined) &&
      this.state.bossStunnedTurns() > 0
    ) return;

    const zones = this.state.zones();
    const survivorsInZone = this.state.survivors().filter(
      (survivor) =>
        survivor.hp > 0 &&
        survivor.isGhost !== true &&
        survivor.isHidden !== true &&
        this.boardService.areSameLogicalZone(zombie.zoneId, survivor.zoneId, zones),
    );
    if (survivorsInZone.length > 0) {
      const zone = zones.find((candidate) => candidate.id === zombie.zoneId);
      if (!zone) return;
      attacks.push({
        zombieId: zombie.id,
        zoneId: zombie.zoneId,
        logicalZoneKey: zone.roomGroupId ?? zone.id,
        type: zombie.type,
      });
      return;
    }

    const visibleSurvivors = this.state
      .survivors()
      .filter((survivor) =>
        survivor.hp > 0 &&
        survivor.isGhost !== true &&
        survivor.isHidden !== true &&
        this.boardService.hasLineOfSight(zones, zombie.zoneId, survivor.zoneId),
      );

    const targetZoneIds = visibleSurvivors.length > 0
      ? Array.from(new Set(visibleSurvivors.map(
          (survivor) =>
            this.boardService.getLogicalZoneIds(survivor.zoneId, this.state.zones())[0],
        )))
      : this.getNoisiestZoneIds();

    if (targetZoneIds.length === 0) return;

    const routes = targetZoneIds
      .map((targetZoneId) =>
        this.boardService.findShortestPath(
          zones,
          zombie.zoneId,
          targetZoneId,
          zombie.isGameMaster === true,
          this.state.unlockedColors(),
          this.zombieCatalog.statsForZombie(zombie).specialAbilities?.includes(
            'IGNORE_WALLS_MOVEMENT',
          ) === true,
        ),
      )
      .filter((route) => route.length > 1);

    if (routes.length === 0) return;
    const shortestLength = Math.min(...routes.map((route) => route.length));
    const shortestRoutes = routes.filter((route) => route.length === shortestLength);
    const firstStepsByGroup = new Map<string, string>();
    for (const route of shortestRoutes) {
      const firstStep = route[1];
      const firstStepZone = firstStep ? zones.find((zone) => zone.id === firstStep) : undefined;
      if (!firstStepZone) continue;
      const groupKey = this.boardService.getLogicalZoneKey(firstStepZone);
      if (!firstStepsByGroup.has(groupKey)) firstStepsByGroup.set(groupKey, firstStepZone.id);
    }
    const firstSteps = Array.from(firstStepsByGroup.values());
    if (firstSteps.length === 0) return;

    const splitIndex =
      Array.from(zombieId).reduce((total, character) => total + character.charCodeAt(0), 0) %
      firstSteps.length;
    const targetZoneId = firstSteps[splitIndex];
    if (
      !targetZoneId ||
      this.boardService.areSameLogicalZone(zombie.zoneId, targetZoneId, zones)
    ) return;

    if (zombie.isGameMaster === true) {
      const sourceZoneIds = new Set(
        this.boardService.getLogicalZoneIds(zombie.zoneId, zones),
      );
      const doorSource = zones.find((zone) =>
        sourceZoneIds.has(zone.id) &&
        zone.connections.some((connection) =>
          connection.targetZoneId === targetZoneId &&
          connection.hasDoor &&
          !connection.isDoorOpen,
        ),
      );
      if (doorSource) {
        const roomsToSpawn = this.state.openDoorForGameMaster(
          doorSource.id,
          targetZoneId,
        );
        if (roomsToSpawn !== null) this.spawnBuildingRooms(roomsToSpawn);
        return;
      }
    }

    this.state.moveZombie(zombie.id, targetZoneId);
    this.state.addCombatLog(
      `${zombie.bossDisplayName ?? this.zombieCatalog.statsForZombie(zombie).name} avanza a la zona ${targetZoneId.replace('z-', '')}.`,
    );
  }

  /** Applies one wound per unique zombie activation, grouped by logical zone for allocation. */
  private async resolveZombieAttacks(attacks: ZombieAttack[]): Promise<void> {
    const attacksByLogicalZone = new Map<string, ZombieAttack[]>();
    const resolvedZombieIds = new Set<string>();
    for (const attack of attacks) {
      if (resolvedZombieIds.has(attack.zombieId)) continue;
      resolvedZombieIds.add(attack.zombieId);
      const zoneAttacks = attacksByLogicalZone.get(attack.logicalZoneKey) ?? [];
      zoneAttacks.push(attack);
      attacksByLogicalZone.set(attack.logicalZoneKey, zoneAttacks);
    }

    const zonesById = new Map(this.state.zones().map((zone) => [zone.id, zone]));
    for (const [logicalZoneKey, zoneAttacks] of attacksByLogicalZone) {
      const survivors = this.state.survivors().filter((survivor) => {
        const zone = zonesById.get(survivor.zoneId);
        return survivor.hp > 0 &&
          survivor.isGhost !== true &&
          survivor.isHidden !== true &&
          !this.state.isSurvivorInVehicle(survivor.id) &&
          survivor.finalTwistShieldActive !== true &&
          zone !== undefined &&
          (zone.roomGroupId ?? zone.id) === logicalZoneKey;
      });
      if (survivors.length === 0) continue;

      const totalDamage = zoneAttacks.length;
      const representativeZoneId = zoneAttacks[0]?.zoneId ?? logicalZoneKey;
      const sourceDescription = this.attackSourceDescription(
        representativeZoneId,
        zoneAttacks,
      );
      const combinedHealth = survivors.reduce(
        (total, survivor) => total + survivor.hp,
        0,
      );
      const availableCancellationCount = survivors.reduce(
        (total, survivor) => total + this.state.woundCancelCardCount(survivor.id),
        0,
      );
      const canCancelWound = availableCancellationCount > 0 &&
        totalDamage <= combinedHealth + availableCancellationCount;
      if (survivors.length === 1 && !canCancelWound) {
        const survivor = survivors[0];
        this.state.damageSurvivor(survivor.id, totalDamage, sourceDescription);
        this.state.addCombatLog(
          `${sourceDescription}: ${survivor.name} recibe ${totalDamage} ${totalDamage === 1 ? 'herida' : 'heridas'}.`,
        );
        this.state.markLocalMutation();
      } else {
        if (totalDamage >= combinedHealth && !canCancelWound) {
          for (const survivor of survivors) {
            this.state.damageSurvivor(survivor.id, survivor.hp, sourceDescription);
          }
          this.state.addCombatLog(
            `${sourceDescription}: el daño derriba a todos los supervivientes de la zona.`,
          );
          this.state.markLocalMutation();
        } else {
          await this.state.requestDamageAllocation(
            representativeZoneId,
            totalDamage,
            sourceDescription,
          );
        }
      }

      if (!this.isZombiePhaseActive()) return;
    }
  }

  private attackSourceDescription(zoneId: string, attacks: ZombieAttack[]): string {
    const counts = new Map<ZombieType, number>();
    for (const attack of attacks) {
      counts.set(attack.type, (counts.get(attack.type) ?? 0) + 1);
    }

    const attackers = Array.from(counts, ([type, count]) => {
      const name = count === 1 ? this.getZombieName(type) : this.getZombiePluralName(type);
      return `${count} ${name}`;
    });
    return `Ataque de ${attackers.join(', ')} en la zona ${zoneId.replace('z-', '')}`;
  }

  private getZombiePluralName(type: ZombieType): string {
    const names: Record<ZombieType, string> = {
      WALKER: 'Caminantes',
      RUNNER: 'Corredores',
      FATTY: 'Gordos',
      ABOMINATION: 'Abominaciones',
    };
    return names[type];
  }

  private getZombieName(type: ZombieType): string {
    const names: Record<ZombieType, string> = {
      WALKER: 'Caminante',
      RUNNER: 'Corredor',
      FATTY: 'Gordo',
      ABOMINATION: 'Abominación',
    };
    return names[type];
  }

  private isZombiePhaseActive(): boolean {
    return this.state.phase() === 'ZOMBIES' && this.state.status() === 'PLAYING';
  }

  private getNoisiestZoneIds(): string[] {
    const zones = this.state.zones();
    const livingSurvivors = this.state.survivors().filter(
      (survivor) =>
        survivor.hp > 0 &&
        survivor.isGhost !== true &&
        survivor.isHidden !== true,
    );
    const totalNoiseByZone = zones.flatMap((zone) => {
      if (zone.type === 'VOID') return [];
      const logicalZoneIds = this.boardService.getLogicalZoneIds(zone.id, zones);
      if (zone.id !== logicalZoneIds[0]) return [];
      const zoneIds = new Set(logicalZoneIds);
      return [{
        zoneId: zone.id,
        totalNoise:
          zones
            .filter((member) => zoneIds.has(member.id))
            .reduce((total, member) => total + member.noiseTokens, 0) +
          livingSurvivors.filter((survivor) => zoneIds.has(survivor.zoneId)).length,
      }];
    });
    const highestNoise = Math.max(
      0,
      ...totalNoiseByZone.map((zone) => zone.totalNoise),
    );

    return highestNoise > 0
      ? totalNoiseByZone
          .filter((zone) => zone.totalNoise === highestNoise)
          .map((zone) => zone.zoneId)
      : [];
  }

  private spawnZombies(): void {
    const unlockedColors = this.state.unlockedColors();
    const spawnZones = this.state.zones()
      .filter((zone) =>
        zone.type !== 'VOID' &&
        zone.isSpawnZone === true &&
        (zone.spawnColor === undefined ||
          zone.spawnColor === 'RED' ||
          unlockedColors[zone.spawnColor]),
      )
      .sort((a, b) => (a.spawnOrder ?? 999) - (b.spawnOrder ?? 999));
    const exhaustedTypesLogged = new Set<ZombieType>();
    for (const spawnZone of spawnZones) {
      const types = this.getSpawnTypes(this.state.dangerLevel());
      const enemy = this.chooseSpawnVariant(this.state.dangerLevel(), types);
      if (!enemy) break;
      if (!this.spawnZombieInZone(spawnZone.id, enemy)) {
        if (!exhaustedTypesLogged.has(enemy.type)) {
          exhaustedTypesLogged.add(enemy.type);
          this.state.addCombatLog(
            `Límite de miniaturas alcanzado para ${this.getZombiePluralName(enemy.type)}; se omite esta aparición sin declarar derrota.`,
          );
        }
        continue;
      }
      const zombieCount = 1;
      const zombieLabel = zombieCount === 1 ? enemy.name : this.getZombiePluralName(enemy.type);
      this.state.addCombatLog(
        `Aparición #${spawnZone.spawnOrder ?? 999} (Zona ${spawnZone.x + 1},${spawnZone.y + 1}): ${zombieCount} ${zombieLabel}.`,
      );
    }
  }

  private spawnZombieInZone(zoneId: string, enemy: ZombieStats): boolean {
    const zone = this.state.zones().find((candidate) => candidate.id === zoneId);
    if (!zone || zone.type === 'VOID') return false;
    if (!this.state.consumeZombieMiniature(enemy.type)) return false;
    const zombie: Zombie = {
      id: crypto.randomUUID(),
      type: enemy.type,
      catalogId: enemy.id,
      zoneId,
      hp: enemy.maxHp,
    };
    this.state.zombies.update((zombies) => [...zombies, zombie]);
    this.state.evaluateStationZombieTriggers(zoneId);
    return true;
  }

  private chooseSpawnVariant(
    dangerLevel: DangerLevel,
    allowedTypes = this.getSpawnTypes(dangerLevel),
  ): ZombieStats | null {
    const allowed = new Set(allowedTypes);
    const allowedEnemyIds = this.state.missionMeta()?.allowedEnemyIds;
    const candidates = this.zombieCatalog.catalog().filter((enemy) =>
      allowed.has(enemy.type) &&
      (!allowedEnemyIds?.length || allowedEnemyIds.includes(enemy.id)) &&
      (enemy.spawnWeight ?? 0) > 0,
    );
    const totalWeight = candidates.reduce(
      (total, enemy) => total + (enemy.spawnWeight ?? 0),
      0,
    );
    if (totalWeight <= 0) return null;

    let remainingWeight = Math.random() * totalWeight;
    for (const enemy of candidates) {
      remainingWeight -= enemy.spawnWeight ?? 0;
      if (remainingWeight < 0) return enemy;
    }
    return candidates.at(-1) ?? null;
  }

  private regenerateZombies(): void {
    for (const zombie of this.state.zombies()) {
      const stats = this.zombieCatalog.statsForZombie(zombie);
      if (
        zombie.hp >= stats.maxHp ||
        !stats.specialAbilities?.includes('REGENERATE_ROUND_END')
      ) continue;
      const hp = Math.min(stats.maxHp, zombie.hp + 1);
      if (this.state.updateZombieHp(zombie.id, zombie.zoneId, hp)) {
        this.state.addCombatLog(`${stats.name} regenera 1 PV al final de la fase.`);
      }
    }
  }

  private getSpawnTypes(dangerLevel: DangerLevel): ZombieType[] {
    switch (dangerLevel) {
      case 'YELLOW':
        return ['WALKER', 'RUNNER'];
      case 'ORANGE':
        return ['RUNNER', 'FATTY'];
      case 'RED':
        return ['FATTY', 'ABOMINATION'];
      default:
        return ['WALKER'];
    }
  }

  private wait(milliseconds: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }
}
