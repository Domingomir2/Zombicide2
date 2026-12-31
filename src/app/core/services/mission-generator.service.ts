import { Injectable } from '@angular/core';
import type { TacticalColor, Zone, ZoneObjectiveConfig } from '../models/board.models';
import { WEAPON_CATALOG } from '../models/card.models';
import type {
  Mission,
  MissionNote,
  MissionVictoryRules,
  NoteEffectType,
} from '../models/game.models';

export type MissionGridSize = 3 | 6 | 8 | 9;
const WEAPON_IDS = new Set(WEAPON_CATALOG.map((weapon) => weapon.id));

export const MISSION_SCENARIO_PRESETS = [
  { id: 'TAPE_HOUSE_6X6', label: 'Escenario 6×6: La Casa de la Cinta' },
  { id: 'HALLOWEEN_NIGHT_9X9', label: 'Escenario 9×9: Noche de Halloween' },
] as const;

export interface MissionScenarioPreset extends Mission {
  gridSize: MissionGridSize;
  survivorCount: number;
  zones: Zone[];
  startingZoneId: string;
  initialSurvivorPositions: string[];
  victoryRules: MissionVictoryRules;
  exitStartsLocked: boolean;
  notes: MissionNote[];
}

type ScenarioCell = readonly [x: number, y: number];

interface ScenarioRoom {
  id: string;
  cells: ScenarioCell[];
}

interface ScenarioObjective {
  cell: ScenarioCell;
  config: ZoneObjectiveConfig;
  randomizeColor?: boolean;
}

interface ScenarioSpawn {
  cell: ScenarioCell;
  color: TacticalColor;
}

interface ScenarioDoorColor {
  first: ScenarioCell;
  second: ScenarioCell;
  color: TacticalColor;
}

interface ScenarioMapOptions {
  gridSize: MissionGridSize;
  startingCell: ScenarioCell;
  exitCell: ScenarioCell;
  rooms: ScenarioRoom[];
  objectives: ScenarioObjective[];
  spawns: ScenarioSpawn[];
  doorColors?: ScenarioDoorColor[];
}

type ScenarioDetails = Omit<
  MissionScenarioPreset,
  'zones' | 'startingZoneId' | 'initialSurvivorPositions'
>;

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

  getScenarioPreset(presetId: string): MissionScenarioPreset | null {
    switch (presetId) {
      case 'TAPE_HOUSE_6X6':
        return this.createTapeHouseScenario();
      case 'HALLOWEEN_NIGHT_9X9':
        return this.createHalloweenScenario();
      default:
        return null;
    }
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

  hydrateMapMarkers(
    zones: Zone[],
    options?: { resetBuildingDiscovery?: boolean },
  ): Zone[] {
    const voidZoneIds = new Set(
      zones.filter((zone) => zone.type === 'VOID').map((zone) => zone.id),
    );
    const invalidRoomGroupIds = new Set(
      zones.flatMap((zone) =>
        zone.type === 'VOID' && zone.roomGroupId ? [zone.roomGroupId] : [],
      ),
    );
    const spawnZones = zones
      .filter((zone) => zone.isSpawnZone && zone.type !== 'VOID')
      .sort((first, second) => first.y - second.y || first.x - second.x);
    const usedSpawnOrders = new Set(
      spawnZones.flatMap((zone) => {
        const order = zone.spawnOrder;
        return typeof order === 'number' && Number.isInteger(order) && order > 0
          ? [order]
          : [];
      }),
    );
    const assignedSpawnOrders = new Map<string, number>();
    let nextSpawnOrder = 1;
    for (const zone of spawnZones) {
      const order = zone.spawnOrder;
      if (typeof order === 'number' && Number.isInteger(order) && order > 0) {
        assignedSpawnOrders.set(zone.id, order);
        continue;
      }
      while (usedSpawnOrders.has(nextSpawnOrder)) nextSpawnOrder += 1;
      assignedSpawnOrders.set(zone.id, nextSpawnOrder);
      usedSpawnOrders.add(nextSpawnOrder);
      nextSpawnOrder += 1;
    }
    const spawnOrders = new Map(
      [...assignedSpawnOrders.entries()]
        .sort(([firstId, firstOrder], [secondId, secondOrder]) => {
          if (firstOrder !== secondOrder) return firstOrder - secondOrder;
          const first = spawnZones.find((zone) => zone.id === firstId);
          const second = spawnZones.find((zone) => zone.id === secondId);
          return first && second
            ? first.y - second.y || first.x - second.x
            : firstId.localeCompare(secondId);
        })
        .map(([zoneId], index) => [zoneId, index + 1]),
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
        ...(options?.resetBuildingDiscovery && zone.type === 'BUILDING'
          ? { isRevealed: false, hasSpawned: false }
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

  private createTapeHouseScenario(): MissionScenarioPreset {
    const victoryRules: MissionVictoryRules = {
      collectAllObjectives: true,
      activateAllSwitches: false,
      requireAllSurvivorsAtExit: true,
      allowPartialExitVictory: true,
      evaluateExitAtEndOfPlayerPhase: true,
      randomizeBlueAndGreenObjectives: false,
    };
    const realTape: ZoneObjectiveConfig = {
      label: 'La Cinta Real (#09)',
      icon: '📼',
      color: 'RED',
      xpReward: 5,
      countsTowardVictory: true,
      grantsKeyItemId: 'cursed_tape',
      grantsKeyItemName: 'Cinta VHS Real',
    };
    const fakeTape: ZoneObjectiveConfig = {
      label: 'Cinta Falsa (#07)',
      icon: '📼',
      color: 'RED',
      xpReward: 5,
      countsTowardVictory: true,
    };
    const television: ZoneObjectiveConfig = {
      label: 'El Televisor (#06)',
      icon: '📺',
      color: 'RED',
      xpReward: 5,
      countsTowardVictory: true,
      isFixedStation: true,
      requiredKeyItemIdToActivate: 'cursed_tape',
      triggersNoteNumberOnZombie: 2,
    };
    const details: ScenarioDetails = {
      id: 'scenario-tape-house-6x6',
      name: 'La Casa de la Cinta',
      description: 'Explora la mansión, encuentra la cinta real y escapa antes de que termine la cuenta atrás.',
      story: 'Una cinta maldita aguarda en la mansión.',
      objective: 'Recupera la Cinta Real, identifica la falsa y llega a la salida.',
      difficulty: 'ORANGE',
      survivorCount: 4,
      gridSize: 6,
      victoryRules,
      exitStartsLocked: true,
      notes: [
        {
          id: 'tape-house-note-1',
          noteNumber: 1,
          title: 'La salida se desbloquea',
          storyText: 'Al reunir los objetivos, el cierre de emergencia de la entrada se libera.',
          triggerType: 'ON_ALL_OBJECTIVES_COLLECTED',
          effects: ['UNLOCK_EXIT'],
        },
        {
          id: 'tape-house-note-2',
          noteNumber: 2,
          title: 'La cinta despierta la cuenta atrás',
          storyText: 'Un zombi alcanza el televisor. La cinta empieza a girar: quedan siete turnos.',
          triggerType: 'ON_STATION_WITH_ZOMBIE',
          effects: ['START_COUNTDOWN_DIE'],
        },
      ],
    };
    return this.buildScenario(details, {
      gridSize: 6,
      startingCell: [0, 0],
      exitCell: [5, 5],
      rooms: [
        { id: 'tape-house-living-room', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
        { id: 'tape-house-screening-room', cells: [[3, 1], [4, 1], [3, 2], [4, 2]] },
        { id: 'tape-house-bedroom', cells: [[1, 3], [2, 3], [1, 4], [2, 4]] },
        { id: 'tape-house-storage-room', cells: [[3, 3], [4, 3], [3, 4], [4, 4]] },
      ],
      objectives: [
        { cell: [2, 2], config: realTape },
        { cell: [3, 2], config: fakeTape },
        { cell: [3, 3], config: television },
      ],
      spawns: [
        { cell: [0, 2], color: 'RED' },
        { cell: [5, 2], color: 'RED' },
      ],
    });
  }

  private createHalloweenScenario(): MissionScenarioPreset {
    const objective = (
      config: ZoneObjectiveConfig,
      cell: ScenarioCell,
    ): ScenarioObjective => ({ cell, config, randomizeColor: true });
    const objectiveConfig = (
      label: string,
      icon: string,
      extra: Partial<ZoneObjectiveConfig> = {},
    ): ZoneObjectiveConfig => ({
      label,
      icon,
      color: 'RED',
      xpReward: 5,
      countsTowardVictory: true,
      ...extra,
    });
    const victoryRules: MissionVictoryRules = {
      collectAllObjectives: true,
      activateAllSwitches: false,
      requireAllSurvivorsAtExit: true,
      allowPartialExitVictory: false,
      evaluateExitAtEndOfPlayerPhase: true,
      randomizeBlueAndGreenObjectives: true,
    };
    const details: ScenarioDetails = {
      id: 'scenario-halloween-night-9x9',
      name: 'Noche de Halloween',
      description: 'Busca las llamadas en el barrio, sobrevive a las apariciones y abre la salida.',
      story: 'El barrio pide ayuda en plena noche de Halloween.',
      objective: 'Recoge todas las llamadas y alcanza la salida.',
      difficulty: 'ORANGE',
      survivorCount: 4,
      gridSize: 9,
      victoryRules,
      exitStartsLocked: true,
      notes: [
        {
          id: 'halloween-note-1',
          noteNumber: 1,
          title: 'Las llamadas han sido atendidas',
          storyText: 'Todas las llamadas del barrio están localizadas. La salida de emergencia queda abierta.',
          triggerType: 'ON_ALL_OBJECTIVES_COLLECTED',
          effects: ['UNLOCK_EXIT'],
        },
      ],
    };
    return this.buildScenario(details, {
      gridSize: 9,
      startingCell: [4, 0],
      exitCell: [8, 8],
      rooms: [
        { id: 'halloween-haunted-house', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
        { id: 'halloween-church', cells: [[6, 1], [7, 1], [6, 2], [7, 2]] },
        { id: 'halloween-market', cells: [[1, 6], [2, 6], [1, 7], [2, 7]] },
        { id: 'halloween-funeral-home', cells: [[6, 6], [7, 6], [6, 7], [7, 7]] },
      ],
      objectives: [
        objective(objectiveConfig('Llamada de auxilio', '☎️'), [1, 1]),
        objective(objectiveConfig('Llamada de auxilio', '☎️'), [7, 1]),
        objective(objectiveConfig('Modulador de Voz (#08)', '🎙️', {
          remoteNoiseTokensToPlace: 5,
        }), [1, 6]),
        objective(objectiveConfig('Máscara Blanca (#05)', '🎭', {
          spawnsUniqueBossId: 'killer_abomination',
          spawnsUniqueBossName: 'La Abominación Asesina',
        }), [7, 6]),
      ],
      spawns: [
        { cell: [0, 4], color: 'RED' },
        { cell: [8, 4], color: 'BLUE' },
        { cell: [4, 8], color: 'GREEN' },
      ],
      doorColors: [
        { first: [0, 2], second: [1, 2], color: 'BLUE' },
        { first: [7, 2], second: [8, 2], color: 'GREEN' },
      ],
    });
  }

  private buildScenario(
    details: ScenarioDetails,
    mapOptions: ScenarioMapOptions,
  ): MissionScenarioPreset {
    const zones = this.createScenarioZones(mapOptions);
    const startingZoneId = this.zoneId(...mapOptions.startingCell);
    const initialSurvivorPositions = Array.from(
      { length: details.survivorCount },
      () => startingZoneId,
    );
    this.validateMissionMap(zones, startingZoneId, initialSurvivorPositions);
    return {
      ...details,
      zones,
      startingZoneId,
      initialSurvivorPositions,
    };
  }

  private createScenarioZones(options: ScenarioMapOptions): Zone[] {
    const roomIds = new Map(
      options.rooms.flatMap((room) =>
        room.cells.map((cell) => [this.zoneId(...cell), room.id] as const),
      ),
    );
    const objectives = new Map(
      options.objectives.map((objective) => [this.zoneId(...objective.cell), objective]),
    );
    const spawns = new Map(
      options.spawns.map((spawn) => [this.zoneId(...spawn.cell), spawn]),
    );
    const exitZoneId = this.zoneId(...options.exitCell);
    const zones: Zone[] = Array.from({ length: options.gridSize ** 2 }, (_, index) => {
      const x = index % options.gridSize;
      const y = Math.floor(index / options.gridSize);
      const id = this.zoneId(x, y);
      const roomGroupId = roomIds.get(id);
      const isBuilding = roomGroupId !== undefined;
      const objective = objectives.get(id);
      const spawn = spawns.get(id);
      return {
        id,
        x,
        y,
        type: id === exitZoneId ? 'EXIT' : isBuilding ? 'BUILDING' : 'STREET',
        noiseTokens: 0,
        hasObjective: objective !== undefined,
        ...(objective
          ? {
              objectiveConfig: structuredClone(objective.config),
              objectiveColor: objective.config.color,
              randomizeObjectiveColor: objective.randomizeColor ?? false,
            }
          : {}),
        isSpawnZone: spawn !== undefined,
        ...(spawn ? { spawnColor: spawn.color } : {}),
        ...(isBuilding
          ? {
              roomGroupId,
              hasSearchChest: true,
              isChestSearched: false,
              isRevealed: false,
              hasSpawned: false,
            }
          : {}),
        connections: [],
      };
    });
    for (const zone of zones) {
      zone.connections = zones
        .filter((neighbor) => this.areOrthogonallyAdjacent(zone, neighbor))
        .map((neighbor) => {
          const bothBuildings = zone.type === 'BUILDING' && neighbor.type === 'BUILDING';
          const onlyOneIsBuilding =
            (zone.type === 'BUILDING') !== (neighbor.type === 'BUILDING');
          const hasDoor = onlyOneIsBuilding ||
            (bothBuildings && zone.roomGroupId !== neighbor.roomGroupId);
          const doorColor = hasDoor
            ? this.scenarioDoorColor(zone, neighbor, options.doorColors ?? [])
            : undefined;
          return {
            targetZoneId: neighbor.id,
            hasDoor,
            isDoorOpen: !hasDoor,
            ...(doorColor ? { doorColor } : {}),
          };
        });
    }
    return this.hydrateMapMarkers(zones);
  }

  private scenarioDoorColor(
    first: Zone,
    second: Zone,
    doorColors: ScenarioDoorColor[],
  ): TacticalColor | undefined {
    const edgeIds = [first.id, second.id].sort();
    return doorColors.find((door) =>
      [this.zoneId(...door.first), this.zoneId(...door.second)].sort().every(
        (id, index) => id === edgeIds[index],
      ),
    )?.color;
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
