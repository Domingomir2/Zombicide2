import { Injectable, inject, signal } from '@angular/core';
import type { Zone } from '../models/board.models';
import type { Survivor, Zombie } from '../models/entity.models';
import type { DangerLevel, ZombieType } from '../models/game.models';
import { GameStateService } from './game-state.service';

@Injectable({ providedIn: 'root' })
export class AiDirectorService {
  private readonly state = inject(GameStateService);
  readonly isRunning = signal(false);

  async executeZombiePhase(): Promise<void> {
    if (this.isRunning()) return;
    this.isRunning.set(true);
    this.state.beginZombiePhase();
    this.state.addCombatLog('Fase de zombis iniciada.');

    const zombies = [...this.state.zombies()];
    for (const zombie of zombies) {
      const actions = zombie.type === 'RUNNER' ? 2 : 1;
      for (let action = 0; action < actions; action += 1) {
        await this.wait(500);
        this.activateZombie(zombie.id);
      }
    }

    await this.wait(500);
    this.spawnZombies();

    await this.wait(500);
    this.state.finishZombiePhase();
    this.state.addCombatLog('Fase final completada. Ruido eliminado y nuevas acciones asignadas.');
    this.isRunning.set(false);
  }

  /**
   * Encuentra el objetivo visible por BFS o, si no hay línea de visión,
   * elige la zona con más ruido. Las rutas candidatas empatadas se dividen.
   */
  private activateZombie(zombieId: string): void {
    const zombie = this.state.zombies().find((candidate) => candidate.id === zombieId);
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
      .filter((survivor) => survivor.hp > 0 && this.hasLineOfSight(zombie.zoneId, survivor.zoneId));

    const targetZoneIds = visibleSurvivors.length > 0
      ? visibleSurvivors.map((survivor) => survivor.zoneId)
      : this.getNoisiestZoneIds();

    if (targetZoneIds.length === 0) return;

    const routes = targetZoneIds
      .map((targetZoneId) => this.findShortestRoute(zombie.zoneId, targetZoneId))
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

  private hasLineOfSight(originZoneId: string, targetZoneId: string): boolean {
    const zones = this.state.zones();
    const origin = zones.find((zone) => zone.id === originZoneId);
    const target = zones.find((zone) => zone.id === targetZoneId);
    if (!origin || !target) return false;

    if (origin.type === 'STREET' && target.type === 'STREET') {
      return origin.x === target.x || origin.y === target.y;
    }

    return origin.id === target.id;
  }

  private getNoisiestZoneIds(): string[] {
    const zones = this.state.zones();
    const highestNoise = Math.max(0, ...zones.map((zone) => zone.noiseTokens));
    if (highestNoise === 0) {
      return this.state.survivors().filter((survivor) => survivor.hp > 0).map((survivor) => survivor.zoneId);
    }
    return zones
      .filter((zone) => zone.noiseTokens === highestNoise)
      .map((zone) => zone.id);
  }

  private findShortestRoute(startZoneId: string, targetZoneId: string): string[] {
    if (startZoneId === targetZoneId) return [startZoneId];
    const zones = this.state.zones();
    const queue: Array<{ zoneId: string; route: string[] }> = [
      { zoneId: startZoneId, route: [startZoneId] },
    ];
    const visited = new Set<string>([startZoneId]);

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) break;
      const zone = zones.find((candidate) => candidate.id === current.zoneId);
      if (!zone) continue;

      for (const connection of zone.connections) {
        if (connection.hasDoor && !connection.isDoorOpen) continue;
        if (visited.has(connection.targetZoneId)) continue;

        const route = [...current.route, connection.targetZoneId];
        if (connection.targetZoneId === targetZoneId) return route;

        visited.add(connection.targetZoneId);
        queue.push({ zoneId: connection.targetZoneId, route });
      }
    }

    return [];
  }

  private spawnZombies(): void {
    const spawnZones = this.state.zones().filter((zone) => zone.isSpawnZone);
    for (const spawnZone of spawnZones) {
      const types = this.getSpawnTypes(this.state.dangerLevel());
      const type = types[Math.floor(Math.random() * types.length)];
      if (!this.state.consumeZombieMiniature(type)) break;
      const existingCount = this.state.zombies().length;
      const zombie: Zombie = {
        id: `zombie-spawn-${existingCount}-${spawnZone.id}`,
        type,
        zoneId: spawnZone.id,
        hp: type === 'FATTY' ? 2 : type === 'ABOMINATION' ? 3 : 1,
      };
      this.state.zombies.update((zombies) => [...zombies, zombie]);
      this.state.addCombatLog(
        `Aparición en ${spawnZone.id.replace('z-', '')}: ${this.getZombieName(type)}.`,
      );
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
