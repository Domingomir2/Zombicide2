import { Injectable, inject, signal } from '@angular/core';
import type { Zombie } from '../models/entity.models';
import type { DangerLevel, ZombieType } from '../models/game.models';
import { BoardService } from './board.service';
import { GameStateService } from './game-state.service';

@Injectable({ providedIn: 'root' })
export class AiDirectorService {
  private readonly state = inject(GameStateService);
  private readonly boardService = inject(BoardService);
  readonly isRunning = signal(false);

  async executeZombiePhase(): Promise<void> {
    if (this.isRunning()) return;
    this.isRunning.set(true);
    if (!this.state.beginZombiePhase()) {
      this.isRunning.set(false);
      return;
    }
    this.state.addCombatLog('Fase de zombis iniciada.');

    const zombiesAtPhaseStart = this.state.zombies().filter((zombie) => zombie.hp > 0);
    for (const { id } of zombiesAtPhaseStart) {
      await this.wait(500);
      this.activateZombie(id);
    }

    const livingRunnerIds = this.state.zombies()
      .filter((zombie) => zombie.type === 'RUNNER' && zombie.hp > 0)
      .map((zombie) => zombie.id);
    for (const zombieId of livingRunnerIds) {
      await this.wait(500);
      this.activateZombie(zombieId);
    }

    await this.wait(500);
    this.spawnZombies();

    await this.wait(500);
    this.state.finishZombiePhase();
    this.state.addCombatLog('Fase final completada. Ruido eliminado y nuevas acciones asignadas.');
    this.isRunning.set(false);
  }

  spawnBuildingRooms(roomIds: string[]): void {
    const requestedRoomIds = new Set(roomIds);
    const connectedRooms = this.state.zones().filter(
      (zone) => requestedRoomIds.has(zone.id) && zone.type === 'BUILDING',
    );
    if (connectedRooms.length === 0) return;

    const roomsToSpawn = connectedRooms.filter((room) => !room.hasSpawned);
    const connectedRoomIds = new Set(connectedRooms.map((room) => room.id));
    const roomIdsToSpawn = new Set(roomsToSpawn.map((room) => room.id));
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
    for (const room of roomsToSpawn) {
      const type = types[Math.floor(Math.random() * types.length)];
      if (!this.spawnZombieInZone(room.id, type)) break;
      spawnedCount += 1;
    }

    const roomLabel = connectedRooms.length === 1 ? 'habitación' : 'habitaciones';
    const zombieLabel = spawnedCount === 1 ? 'zombi' : 'zombis';
    this.state.addCombatLog(
      `¡Puerta abierta! Se revelan ${connectedRooms.length} ${roomLabel} y aparecen ${spawnedCount} ${zombieLabel}.`,
    );
    this.state.markLocalMutation();
  }

  /**
   * Encuentra el objetivo visible por BFS o, si no hay línea de visión,
   * elige la zona con más ruido. Las rutas candidatas empatadas se dividen.
   */
  private activateZombie(zombieId: string): void {
    const zombie = this.state.zombies().find(
      (candidate) => candidate.id === zombieId && candidate.hp > 0,
    );
    if (!zombie) return;

    const survivorInZone = this.state
      .survivors()
      .find((survivor) => survivor.hp > 0 && survivor.zoneId === zombie.zoneId);
    if (survivorInZone) {
      this.state.damageSurvivor(survivorInZone.id);
      this.state.addCombatLog(
        `${this.getZombieName(zombie.type)} hiere automáticamente a ${survivorInZone.name}.`,
      );
      return;
    }

    const visibleSurvivors = this.state
      .survivors()
      .filter((survivor) =>
        survivor.hp > 0 &&
        this.boardService.hasLineOfSight(this.state.zones(), zombie.zoneId, survivor.zoneId),
      );

    const targetZoneIds = visibleSurvivors.length > 0
      ? visibleSurvivors.map((survivor) => survivor.zoneId)
      : this.getNoisiestZoneIds();

    if (targetZoneIds.length === 0) return;

    const routes = targetZoneIds
      .map((targetZoneId) =>
        this.boardService.findShortestPath(this.state.zones(), zombie.zoneId, targetZoneId),
      )
      .filter((route) => route.length > 1);

    if (routes.length === 0) return;
    const shortestLength = Math.min(...routes.map((route) => route.length));
    const shortestRoutes = routes.filter((route) => route.length === shortestLength);
    const firstSteps = Array.from(new Set(shortestRoutes.map((route) => route[1])));

    const splitIndex =
      Array.from(zombieId).reduce((total, character) => total + character.charCodeAt(0), 0) %
      firstSteps.length;
    const targetZoneId = firstSteps[splitIndex];

    this.state.moveZombie(zombie.id, targetZoneId);
    this.state.addCombatLog(
      `${this.getZombieName(zombie.type)} avanza a la zona ${targetZoneId.replace('z-', '')}.`,
    );
  }

  private getNoisiestZoneIds(): string[] {
    const zones = this.state.zones();
    const livingSurvivors = this.state.survivors().filter((survivor) => survivor.hp > 0);
    const totalNoiseByZone = zones.map((zone) => ({
      zoneId: zone.id,
      totalNoise:
        zone.noiseTokens +
        livingSurvivors.filter((survivor) => survivor.zoneId === zone.id).length,
    }));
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
    const spawnZones = this.state.zones().filter((zone) => zone.isSpawnZone);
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
