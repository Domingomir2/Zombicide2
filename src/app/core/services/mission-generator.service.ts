import { Injectable } from '@angular/core';
import type { TacticalColor, Zone } from '../models/board.models';
import { WEAPON_CATALOG } from '../models/card.models';
import type { Mission } from '../models/game.models';

export type MissionGridSize = 3 | 6 | 8 | 9;
const WEAPON_IDS = new Set(WEAPON_CATALOG.map((weapon) => weapon.id));

export interface MissionGenerationOptions {
  gridSize: MissionGridSize;
  spawnCount: number;
  objectiveCount: number;
  survivorCount: number;
}

@Injectable({ providedIn: 'root' })
export class MissionGeneratorService {
  generateMission(options: MissionGenerationOptions): Mission {
    this.validateOptions(options);

    const { gridSize, spawnCount, objectiveCount, survivorCount } = options;
    const startingZoneId = this.zoneId(0, 0);
    const exitZoneId = this.zoneId(gridSize - 1, gridSize - 1);
    const interiorCells = this.shuffle(
      Array.from({ length: (gridSize - 2) ** 2 }, (_, index) => ({
        x: (index % (gridSize - 2)) + 1,
        y: Math.floor(index / (gridSize - 2)) + 1,
      })),
    );
    const buildingCount = Math.max(
      objectiveCount,
      Math.round(interiorCells.length * 0.65),
    );
    const buildingKeys = new Set(
      interiorCells.slice(0, buildingCount).map(({ x, y }) => `${x},${y}`),
    );
    const spawnCells = this.shuffle(
      this.perimeterCells(gridSize).filter(
        ({ x, y }) =>
          this.zoneId(x, y) !== startingZoneId &&
          this.zoneId(x, y) !== exitZoneId,
      ),
    ).slice(0, spawnCount);
    const objectiveCells = this.shuffle(interiorCells.slice(0, buildingCount))
      .slice(0, objectiveCount);
    const objectiveKeys = new Set(objectiveCells.map(({ x, y }) => `${x},${y}`));
    const buildingCells = Array.from(buildingKeys, (key) => {
      const [x, y] = key.split(',').map(Number);
      return { x, y };
    });
    const chestCount = Math.round(buildingCells.length * 0.7);
    const chestKeys = new Set(
      this.shuffle(buildingCells)
        .slice(0, Math.max(chestCount, objectiveCount))
        .map(({ x, y }) => `${x},${y}`),
    );
    const spawnKeys = new Set(spawnCells.map(({ x, y }) => `${x},${y}`));

    const zones: Zone[] = [];
    for (let y = 0; y < gridSize; y += 1) {
      for (let x = 0; x < gridSize; x += 1) {
        const key = `${x},${y}`;
        const isBuilding = buildingKeys.has(key);
        const type = this.zoneId(x, y) === exitZoneId
          ? 'EXIT'
          : isBuilding
            ? 'BUILDING'
            : 'STREET';
        zones.push({
          id: this.zoneId(x, y),
          x,
          y,
          type,
          noiseTokens: 0,
          hasObjective: objectiveKeys.has(key),
          ...(objectiveKeys.has(key)
            ? {
                objectiveConfig: {
                  label: 'Objetivo',
                  color: 'RED' as const,
                  xpReward: 5,
                  countsTowardVictory: true,
                },
              }
            : {}),
          isSpawnZone: spawnKeys.has(key),
          ...(isBuilding
            ? {
                hasSearchChest: chestKeys.has(key),
                isChestSearched: false,
                isRevealed: false,
                hasSpawned: false,
              }
            : {}),
          connections: [],
        });
      }
    }

    for (const zone of zones) {
      zone.connections = zones
        .filter((neighbor) => this.areOrthogonallyAdjacent(zone, neighbor))
        .map((neighbor) => ({
          targetZoneId: neighbor.id,
          hasDoor: zone.type === 'BUILDING' || neighbor.type === 'BUILDING',
          isDoorOpen: false,
        }));
    }

    const hydratedZones = this.hydrateMapMarkers(zones);
    this.validateReachability(
      hydratedZones,
      [startingZoneId, ...objectiveCells.map(({ x, y }) => this.zoneId(x, y)), exitZoneId],
    );

    return {
      id: 'procedural-mission',
      name: `Sector Procedural ${gridSize}×${gridSize}`,
      description: 'Explora el sector, recupera los objetivos y alcanza la zona de extracción.',
      objective: `${objectiveCount} ${objectiveCount === 1 ? 'objetivo' : 'objetivos'} + salida`,
      difficulty: 'YELLOW',
      survivorCount,
      zones: hydratedZones,
      startingZoneId,
    };
  }

  createBlankZones(gridSize: MissionGridSize): Zone[] {
    const zones = Array.from({ length: gridSize ** 2 }, (_, index): Zone => ({
      id: this.zoneId(index % gridSize, Math.floor(index / gridSize)),
      x: index % gridSize,
      y: Math.floor(index / gridSize),
      type: 'STREET',
      noiseTokens: 0,
      hasObjective: false,
      isSpawnZone: false,
      connections: [],
    }));

    return zones.map((zone) => ({
      ...zone,
      connections: zones
        .filter((neighbor) => this.areOrthogonallyAdjacent(zone, neighbor))
        .map((neighbor) => ({
          targetZoneId: neighbor.id,
          hasDoor: false,
          isDoorOpen: true,
        })),
    }));
  }

  hydrateMapMarkers(zones: Zone[]): Zone[] {
    const voidZoneIds = new Set(
      zones.filter((zone) => zone.type === 'VOID').map((zone) => zone.id),
    );
    const invalidRoomGroupIds = new Set(
      zones.flatMap((zone) =>
        zone.type === 'VOID' && zone.roomGroupId ? [zone.roomGroupId] : [],
      ),
    );
    const spawnOrders = new Map(
      zones
        .filter((zone) => zone.isSpawnZone && zone.type !== 'VOID')
        .sort((first, second) => first.y - second.y || first.x - second.x)
        .map((zone, index) => [zone.id, index + 1]),
    );

    return zones.map((zone) => {
      const { spawnOrder: _spawnOrder, ...zoneWithoutSpawnOrder } = zone;
      if (zone.type === 'VOID') {
        return {
          ...zoneWithoutSpawnOrder,
          roomGroupId: undefined,
          noiseTokens: 0,
          hasObjective: false,
          objectiveConfig: undefined,
          objectiveColor: undefined,
          randomizeObjectiveColor: false,
          isSpawnZone: false,
          spawnColor: undefined,
          switchColor: undefined,
          switchActivated: undefined,
          hasSearchChest: false,
          isChestSearched: false,
          isRevealed: false,
          hasSpawned: false,
          noteNumber: undefined,
          connections: [],
        };
      }

      return {
        ...zoneWithoutSpawnOrder,
        ...(zone.roomGroupId && invalidRoomGroupIds.has(zone.roomGroupId)
          ? { roomGroupId: undefined }
          : {}),
        connections: zone.connections.filter(
          (connection) => !voidZoneIds.has(connection.targetZoneId),
        ),
        ...(zone.isSpawnZone ? { spawnOrder: spawnOrders.get(zone.id) } : {}),
        ...(zone.type === 'BUILDING' && zone.hasSearchChest
          ? { hasSearchChest: true, isChestSearched: false }
          : {}),
      };
    });
  }

  validateMissionMap(
    zones: Zone[],
    startingZoneId: string,
    initialSurvivorPositions: string[] = [],
  ): void {
    const gridSize = Math.sqrt(zones.length);
    if (
      !Number.isInteger(gridSize) ||
      (gridSize !== 3 && gridSize !== 6 && gridSize !== 8 && gridSize !== 9) ||
      zones.some(
        (zone) =>
          !Number.isInteger(zone.x) ||
          !Number.isInteger(zone.y) ||
          zone.x < 0 ||
          zone.y < 0 ||
          zone.x >= gridSize ||
          zone.y >= gridSize,
      ) ||
      new Set(zones.map((zone) => `${zone.x},${zone.y}`)).size !== zones.length
    ) {
      throw new Error('El mapa debe ser una cuadrícula completa de 3×3, 6×6, 8×8 o 9×9.');
    }

    const zoneById = new Map(zones.map((zone) => [zone.id, zone]));
    if (zoneById.size !== zones.length) {
      throw new Error('El mapa contiene identificadores de zona duplicados.');
    }
    const voidZoneIds = new Set(
      zones.filter((zone) => zone.type === 'VOID').map((zone) => zone.id),
    );
    const tacticalColors: TacticalColor[] = ['RED', 'BLUE', 'GREEN'];
    if (
      zones.some((zone) =>
        zone.type === 'VOID' &&
        (zone.hasObjective ||
          zone.isSpawnZone ||
          zone.hasSearchChest ||
          zone.objectiveConfig !== undefined ||
          zone.objectiveColor !== undefined ||
          zone.spawnColor !== undefined ||
          zone.switchColor !== undefined ||
          zone.switchActivated !== undefined ||
          zone.randomizeObjectiveColor === true ||
          zone.noteNumber !== undefined ||
          Boolean(zone.roomGroupId) ||
          zone.noiseTokens > 0 ||
          zone.connections.length > 0),
      ) ||
      zones.some((zone) =>
        zone.connections.some((connection) => voidZoneIds.has(connection.targetZoneId)),
      )
    ) {
      throw new Error('Las casillas inaccesibles no pueden tener marcadores, grupos ni conexiones.');
    }
    if (zones.some((zone) =>
      (zone.objectiveColor !== undefined && !tacticalColors.includes(zone.objectiveColor)) ||
      (zone.spawnColor !== undefined && !tacticalColors.includes(zone.spawnColor)) ||
      (zone.switchColor !== undefined && zone.switchColor !== 'BLUE' && zone.switchColor !== 'GREEN') ||
      (zone.switchActivated !== undefined && typeof zone.switchActivated !== 'boolean') ||
      (zone.randomizeObjectiveColor !== undefined && typeof zone.randomizeObjectiveColor !== 'boolean') ||
      (zone.randomizeObjectiveColor === true && !zone.hasObjective) ||
      (zone.objectiveConfig !== undefined &&
        (!zone.hasObjective ||
          typeof zone.objectiveConfig.label !== 'string' ||
          !zone.objectiveConfig.label.trim() ||
          zone.objectiveConfig.label.length > 64 ||
          (zone.objectiveConfig.icon !== undefined &&
            (typeof zone.objectiveConfig.icon !== 'string' ||
              zone.objectiveConfig.icon.length > 8)) ||
          !tacticalColors.includes(zone.objectiveConfig.color) ||
          !Number.isInteger(zone.objectiveConfig.xpReward) ||
          zone.objectiveConfig.xpReward < 0 ||
          zone.objectiveConfig.xpReward > 25 ||
          (zone.objectiveConfig.rewardWeaponId !== undefined &&
            !WEAPON_IDS.has(zone.objectiveConfig.rewardWeaponId)) ||
          typeof zone.objectiveConfig.countsTowardVictory !== 'boolean')) ||
      zone.noteNumber !== undefined &&
        (!Number.isInteger(zone.noteNumber) || zone.noteNumber < 1) ||
      (zone.objectiveConfig?.emitsNoiseEachTurn !== undefined &&
        typeof zone.objectiveConfig.emitsNoiseEachTurn !== 'boolean') ||
      zone.connections.some((connection) =>
        connection.doorColor !== undefined &&
        (!tacticalColors.includes(connection.doorColor) || !connection.hasDoor),
      )
    )) {
      throw new Error('El mapa contiene una configuración de color táctico no válida.');
    }

    if (
      [startingZoneId, ...initialSurvivorPositions].some(
        (zoneId) => zoneById.get(zoneId)?.type === 'VOID',
      )
    ) {
      throw new Error('Los supervivientes no pueden iniciar en una casilla inaccesible.');
    }

    for (const zone of zones) {
      for (const connection of zone.connections) {
        const target = zoneById.get(connection.targetZoneId);
        const reciprocal = target?.connections.find(
          (candidate) => candidate.targetZoneId === zone.id,
        );
        if (
          !target ||
          !reciprocal ||
          !this.areOrthogonallyAdjacent(zone, target) ||
          reciprocal.hasDoor !== connection.hasDoor ||
          reciprocal.isDoorOpen !== connection.isDoorOpen ||
          reciprocal.doorColor !== connection.doorColor
        ) {
          throw new Error('El mapa contiene una conexión entre zonas no válida.');
        }
      }
    }

    const exits = zones.filter((zone) => zone.type === 'EXIT');
    if (exits.length !== 1) {
      throw new Error('La misión debe tener exactamente una zona de salida.');
    }
    if ([startingZoneId, ...initialSurvivorPositions].includes(exits[0].id)) {
      throw new Error('La zona inicial y la salida deben ser casillas distintas.');
    }
    if (!zones.some(
      (zone) => zone.type === 'STREET' && zone.id !== startingZoneId && !zone.isSpawnZone,
    )) {
      throw new Error('El mapa necesita una calle libre para colocar a los zombis.');
    }
    const requiredZoneIds = [
      startingZoneId,
      ...initialSurvivorPositions,
      ...zones
        .filter((zone) => zone.hasObjective || zone.isSpawnZone)
        .map((zone) => zone.id),
      exits[0].id,
    ];
    this.validateReachability(zones, requiredZoneIds);
  }

  private validateOptions(options: MissionGenerationOptions): void {
    if (
      options.gridSize !== 3 &&
      options.gridSize !== 6 &&
      options.gridSize !== 8 &&
      options.gridSize !== 9
    ) {
      throw new Error('El tamaño del tablero debe ser 3, 6, 8 o 9.');
    }
    if (
      !Number.isInteger(options.spawnCount) ||
      options.spawnCount < 2 ||
      options.spawnCount > (options.gridSize === 3 ? 5 : 6)
    ) {
      const maxSpawnCount = options.gridSize === 3 ? 5 : 6;
      throw new Error(`La cantidad de zonas de aparición debe estar entre 2 y ${maxSpawnCount}.`);
    }
    if (
      !Number.isInteger(options.objectiveCount) ||
      options.objectiveCount < 1 ||
      options.objectiveCount > 5 ||
      options.objectiveCount > (options.gridSize - 2) ** 2
    ) {
      throw new Error('La cantidad de objetivos no es válida para el tamaño del tablero.');
    }
    if (
      !Number.isInteger(options.survivorCount) ||
      options.survivorCount < 2 ||
      options.survivorCount > 6
    ) {
      throw new Error('La cantidad de supervivientes debe estar entre 2 y 6.');
    }
  }

  private validateReachability(zones: Zone[], requiredZoneIds: string[]): void {
    const zoneById = new Map(zones.map((zone) => [zone.id, zone]));
    const startZoneId = requiredZoneIds[0];
    if (!startZoneId || !zoneById.has(startZoneId)) {
      throw new Error('No se pudo validar la zona inicial de la misión.');
    }

    const visited = new Set([startZoneId]);
    const queue = [startZoneId];
    while (queue.length > 0) {
      const currentId = queue.shift();
      const current = currentId ? zoneById.get(currentId) : undefined;
      if (!current || current.type === 'VOID') continue;

      for (const connection of current.connections) {
        const target = zoneById.get(connection.targetZoneId);
        if (
          !target ||
          target.type === 'VOID' ||
          visited.has(target.id) ||
          !this.areOrthogonallyAdjacent(current, target)
        ) continue;

        visited.add(target.id);
        queue.push(target.id);
      }
    }

    if (requiredZoneIds.some((zoneId) => !visited.has(zoneId))) {
      throw new Error('La misión generada contiene objetivos o salida inaccesibles.');
    }
  }

  private perimeterCells(gridSize: number): Array<{ x: number; y: number }> {
    const cells: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < gridSize; y += 1) {
      for (let x = 0; x < gridSize; x += 1) {
        if (x === 0 || y === 0 || x === gridSize - 1 || y === gridSize - 1) {
          cells.push({ x, y });
        }
      }
    }
    return cells;
  }

  private shuffle<T>(items: T[]): T[] {
    const shuffled = [...items];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    return shuffled;
  }

  private areOrthogonallyAdjacent(first: Zone, second: Zone): boolean {
    return (
      (Math.abs(first.x - second.x) === 1 && first.y === second.y) ||
      (Math.abs(first.y - second.y) === 1 && first.x === second.x)
    );
  }

  private zoneId(x: number, y: number): string {
    return `z-${x}-${y}`;
  }
}
