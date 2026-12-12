import type { TacticalColor, Zone } from '../../core/models/board.models';
import { DEFAULT_MISSION_VICTORY_RULES } from '../../core/models/game.models';
import type { MissionNote } from '../../core/models/game.models';
import type { MissionDefinition } from '../../core/models/multiplayer.models';

export type MissionEditorEdge = 'TOP' | 'BOTTOM' | 'LEFT' | 'RIGHT';
export type MissionDraft = MissionDefinition & {
  initialSurvivorPositions: string[];
  notes: MissionNote[];
};

const EDGE_DELTAS: Record<MissionEditorEdge, [number, number]> = {
  TOP: [0, -1],
  RIGHT: [1, 0],
  BOTTOM: [0, 1],
  LEFT: [-1, 0],
};

export const edgeDelta = (edge: MissionEditorEdge): [number, number] => EDGE_DELTAS[edge];

export const createBlankMap = (zones: Zone[], exitZoneId: string): Zone[] =>
  zones.map(({
    objectiveColor: _objectiveColor,
    objectiveConfig: _objectiveConfig,
    randomizeObjectiveColor: _randomizeObjectiveColor,
    spawnColor: _spawnColor,
    switchColor: _switchColor,
    switchActivated: _switchActivated,
    ...zone
  }) => ({
    ...zone,
    type: zone.id === exitZoneId ? 'EXIT' : 'STREET',
    hasObjective: false,
    isSpawnZone: false,
    hasSearchChest: false,
    isChestSearched: false,
    isRevealed: false,
    hasSpawned: false,
    connections: zone.connections.map(({ doorColor: _doorColor, ...connection }) => ({
      ...connection,
      hasDoor: false,
      isDoorOpen: false,
    })),
  }));

export const makeMissionDraft = (
  source: MissionDefinition | null,
  generatedZones: Zone[],
): MissionDraft => {
  const generatedStart = generatedZones[0]?.id ?? '';
  const exitId = generatedZones.find((zone) => zone.type === 'EXIT')?.id ?? '';
  const zones = source?.zones.length
    ? source.zones
    : source
      ? generatedZones
      : createBlankMap(generatedZones, exitId);
  const configuredZones = structuredClone(zones).map((zone) =>
    zone.hasObjective && !zone.objectiveConfig
      ? {
          ...zone,
          objectiveConfig: {
            label: 'Objetivo',
            color: zone.objectiveColor ?? 'RED',
            xpReward: 5,
            countsTowardVictory: true,
          },
        }
      : zone,
  );
  const startingZoneId = source?.startingZoneId ?? generatedStart;
  const survivorCount = source?.survivorCount ?? 2;
  return {
    id: source?.id ?? '',
    missionKey: source?.missionKey ?? '',
    name: source?.name ?? '',
    description: source?.description ?? '',
    story: source?.story ?? '',
    objective: source?.objective ?? 'Objetivo + salida',
    difficulty: source?.difficulty ?? 'YELLOW',
    victoryRules: source?.victoryRules ?? structuredClone(DEFAULT_MISSION_VICTORY_RULES),
    exitStartsLocked: source?.exitStartsLocked ?? false,
    notes: structuredClone(source?.notes ?? []),
    boardBackgroundImage: source?.boardBackgroundImage,
    isPredefined: source?.isPredefined ?? false,
    survivorCount,
    gridSize: source?.gridSize ?? 6,
    zones: configuredZones,
    initialSurvivors: structuredClone(source?.initialSurvivors ?? []),
    initialVehicles: structuredClone(source?.initialVehicles ?? []),
    initialZombies: structuredClone(source?.initialZombies ?? []),
    allowedEnemyIds: source?.allowedEnemyIds?.length
      ? [...source.allowedEnemyIds]
      : undefined,
    startingZoneId,
    initialSurvivorPositions: source?.initialSurvivorPositions?.length
      ? [...source.initialSurvivorPositions]
      : Array.from({ length: survivorCount }, () => startingZoneId),
  };
};

export const cycleConnectionState = (
  zones: Zone[],
  zoneId: string,
  targetId: string,
  doorColor: TacticalColor = 'RED',
): Zone[] => {
  const firstZone = zones.find((zone) => zone.id === zoneId);
  const secondZone = zones.find((zone) => zone.id === targetId);
  if (
    !firstZone ||
    !secondZone ||
    firstZone.type === 'VOID' ||
    secondZone.type === 'VOID'
  ) return zones;
  const existing = firstZone?.connections.find(
    (connection) => connection.targetZoneId === targetId,
  ) ?? secondZone?.connections.find(
    (connection) => connection.targetZoneId === zoneId,
  );
  const nextConnection = !existing
    ? { hasDoor: false, isDoorOpen: true }
    : !existing.hasDoor || existing.isDoorOpen
      ? { hasDoor: true, isDoorOpen: false, doorColor }
      : null;

  return zones.map((zone) => {
    if (zone.id !== zoneId && zone.id !== targetId) return zone;
    const otherZoneId = zone.id === zoneId ? targetId : zoneId;
    return {
      ...zone,
      connections: [
        ...zone.connections.filter((connection) => connection.targetZoneId !== otherZoneId),
        ...(nextConnection
          ? [{ targetZoneId: otherZoneId, ...nextConnection }]
          : []),
      ],
    };
  });
};
