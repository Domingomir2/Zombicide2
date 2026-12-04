import { Injectable, inject, signal } from '@angular/core';
import type { Zombie } from '../models/entity.models';
import type { DangerLevel, ZombieType } from '../models/game.models';
import { BoardService } from './board.service';
import { GameStateService } from './game-state.service';

interface ZombieAttack {
  zoneId: string;
  type: ZombieType;
}

@Injectable({ providedIn: 'root' })
export class AiDirectorService {
  private readonly state = inject(GameStateService);
  private readonly boardService = inject(BoardService);
  readonly isRunning = signal(false);

  async executeZombiePhase(): Promise<void> {
    if (this.isRunning()) return;
    this.isRunning.set(true);
    try {
      if (!this.state.beginZombiePhase()) return;
      this.state.addCombatLog('Fase de zombis iniciada.');

      const zombiesAtPhaseStart = this.state.zombies().filter((zombie) => zombie.hp > 0);
      const firstPassAttacks: ZombieAttack[] = [];
      for (const { id } of zombiesAtPhaseStart) {
        await this.wait(500);
        this.activateZombie(id, firstPassAttacks);
      }
      await this.resolveZombieAttacks(firstPassAttacks);
      if (!this.isZombiePhaseActive()) return;

      const livingRunnerIds = this.state.zombies()
        .filter((zombie) => zombie.type === 'RUNNER' && zombie.hp > 0)
        .map((zombie) => zombie.id);
      const runnerAttacks: ZombieAttack[] = [];
      for (const zombieId of livingRunnerIds) {
        await this.wait(500);
        this.activateZombie(zombieId, runnerAttacks);
      }
      await this.resolveZombieAttacks(runnerAttacks);
      if (!this.isZombiePhaseActive()) return;

      await this.wait(500);
      this.spawnZombies();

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

    const types = this.getSpawnTypes(this.state.dangerLevel());
    let spawnedCount = 0;
    for (const room of roomsToSpawn.filter((entry) => entry.shouldSpawn)) {
      const type = types[Math.floor(Math.random() * types.length)];
      if (!this.spawnZombieInZone(room.room.id, type)) break;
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

  /** Attacks survivors in the current logical zone, otherwise advances through the logical-zone BFS. */
  private activateZombie(zombieId: string, attacks: ZombieAttack[]): void {
    const zombie = this.state.zombies().find(
      (candidate) => candidate.id === zombieId && candidate.hp > 0,
    );
    if (!zombie) return;

    const zones = this.state.zones();
    const zombieZoneIds = new Set(this.boardService.getLogicalZoneIds(zombie.zoneId, zones));
    const survivorsInZone = this.state.survivors().filter(
      (survivor) => survivor.hp > 0 && zombieZoneIds.has(survivor.zoneId),
    );
    if (survivorsInZone.length > 0) {
      attacks.push({ zoneId: zombie.zoneId, type: zombie.type });
      return;
    }

    const visibleSurvivors = this.state
      .survivors()
      .filter((survivor) =>
        survivor.hp > 0 &&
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
        this.boardService.findShortestPath(zones, zombie.zoneId, targetZoneId),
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

    this.state.moveZombie(zombie.id, targetZoneId);
    this.state.addCombatLog(
      `${this.getZombieName(zombie.type)} avanza a la zona ${targetZoneId.replace('z-', '')}.`,
    );
  }

  private async resolveZombieAttacks(attacks: ZombieAttack[]): Promise<void> {
    const attacksByZone = new Map<string, ZombieAttack[]>();
    for (const attack of attacks) {
      const logicalZoneId =
        this.boardService.getLogicalZoneIds(attack.zoneId, this.state.zones())[0] ??
        attack.zoneId;
      const zoneAttacks = attacksByZone.get(logicalZoneId) ?? [];
      zoneAttacks.push(attack);
      attacksByZone.set(logicalZoneId, zoneAttacks);
    }

    for (const [logicalZoneId, zoneAttacks] of attacksByZone) {
      const survivors = this.state.survivors().filter(
        (survivor) =>
          survivor.hp > 0 &&
          this.boardService.areSameLogicalZone(
            survivor.zoneId,
            logicalZoneId,
            this.state.zones(),
          ),
      );
      if (survivors.length === 0) continue;

      const totalDamage = zoneAttacks.length;
      const sourceDescription = this.attackSourceDescription(logicalZoneId, zoneAttacks);
      if (survivors.length === 1) {
        const survivor = survivors[0];
        this.state.damageSurvivor(survivor.id, totalDamage);
        this.state.addCombatLog(
          `${sourceDescription}: ${survivor.name} recibe ${totalDamage} ${totalDamage === 1 ? 'herida' : 'heridas'}.`,
        );
        this.state.markLocalMutation();
      } else {
        const combinedHealth = survivors.reduce(
          (total, survivor) => total + survivor.hp,
          0,
        );
        if (totalDamage >= combinedHealth) {
          for (const survivor of survivors) {
            this.state.damageSurvivor(survivor.id, survivor.hp);
          }
          this.state.addCombatLog(
            `${sourceDescription}: el daño derriba a todos los supervivientes de la zona.`,
          );
          this.state.markLocalMutation();
        } else {
          await this.state.requestDamageAllocation(
            logicalZoneId,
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

  private isZombiePhaseActive(): boolean {
    return this.state.phase() === 'ZOMBIES' && this.state.status() === 'PLAYING';
  }

  private getNoisiestZoneIds(): string[] {
    const zones = this.state.zones();
    const livingSurvivors = this.state.survivors().filter((survivor) => survivor.hp > 0);
    const totalNoiseByZone = zones.flatMap((zone) => {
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
    const spawnZones = this.state.zones()
      .filter((zone) => zone.isSpawnZone)
      .sort((first, second) => (first.spawnOrder ?? 99) - (second.spawnOrder ?? 99));
    for (const spawnZone of spawnZones) {
      const types = this.getSpawnTypes(this.state.dangerLevel());
      const type = types[Math.floor(Math.random() * types.length)];
      if (!this.spawnZombieInZone(spawnZone.id, type)) break;
      this.state.addCombatLog(
        `Aparición en ${spawnZone.id.replace('z-', '')}: ${this.getZombieName(type)}.`,
      );
    }
  }

  private spawnZombieInZone(zoneId: string, type: ZombieType): boolean {
    if (!this.state.consumeZombieMiniature(type)) return false;
    const zombie: Zombie = {
      id: crypto.randomUUID(),
      type,
      zoneId,
      hp: type === 'FATTY' ? 2 : type === 'ABOMINATION' ? 3 : 1,
    };
    this.state.zombies.update((zombies) => [...zombies, zombie]);
    return true;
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

  private getZombieName(type: ZombieType): string {
    const names: Record<ZombieType, string> = {
      WALKER: 'Caminante',
      RUNNER: 'Corredor',
      FATTY: 'Gordo',
      ABOMINATION: 'Abominación',
    };
    return names[type];
  }

  private wait(milliseconds: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }
}
