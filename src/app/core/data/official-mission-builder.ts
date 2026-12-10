import type {
  TacticalColor,
  Zone,
  ZoneObjectiveConfig,
} from '../models/board.models';
import type {
  MissionNote,
  MissionVictoryRules,
  NoteEffectType,
  Vehicle,
} from '../models/game.models';
import type { MissionDefinition } from '../models/multiplayer.models';
import type { MissionGeneratorService } from '../services/mission-generator.service';

export type MissionCell = readonly [x: number, y: number];
export type OfficialGridSize = 6 | 9;
export type MissionDetails = Pick<
  MissionDefinition,
  | 'id'
  | 'missionKey'
  | 'name'
  | 'description'
  | 'story'
  | 'objective'
  | 'difficulty'
  | 'survivorCount'
  | 'gridSize'
  | 'victoryRules'
  | 'exitStartsLocked'
>;

export interface RoomGroup {
  id: string;
  cells: MissionCell[];
}

export interface ObjectivePlacement {
  cell: MissionCell;
  config: ZoneObjectiveConfig;
}

export interface SpawnPlacement {
  cell: MissionCell;
  color?: TacticalColor;
}

export interface DoorColorPlacement {
  first: MissionCell;
  second: MissionCell;
  color: TacticalColor;
}

export interface VehiclePlacement {
  cell: MissionCell;
  type: Vehicle['type'];
  name: string;
}

export interface OfficialMapPlan {
  gridSize: OfficialGridSize;
  start: MissionCell;
  exit: MissionCell;
  rooms?: RoomGroup[];
  voidCells?: MissionCell[];
  objectives?: ObjectivePlacement[];
  spawns?: SpawnPlacement[];
  switches?: Array<{ cell: MissionCell; color: Exclude<TacticalColor, 'RED'> }>;
  notes?: MissionNote[];
  searchChests?: MissionCell[];
  doorColors?: DoorColorPlacement[];
  vehicles?: VehiclePlacement[];
}

export const cellId = ([x, y]: MissionCell): string => `z-${x}-${y}`;
export const narrative = (...paragraphs: string[]): string => paragraphs.join('\n\n');

export const defaultVictoryRules = (): MissionVictoryRules => ({
  collectAllObjectives: true,
  activateAllSwitches: false,
  requireAllSurvivorsAtExit: true,
  allowPartialExitVictory: false,
  evaluateExitAtEndOfPlayerPhase: false,
  randomizeBlueAndGreenObjectives: false,
});

export const makeObjective = (
  label: string,
  icon: string,
  options: Partial<ZoneObjectiveConfig> = {},
): ZoneObjectiveConfig => ({
  label,
  icon,
  color: 'RED',
  xpReward: 5,
  countsTowardVictory: true,
  ...options,
});

export const makeNote = (
  id: string,
  noteNumber: number,
  title: string,
  storyText: string,
  triggerType: MissionNote['triggerType'],
  effects: NoteEffectType[],
  options: Pick<MissionNote, 'targetZoneId' | 'trapConfig'> = {},
): MissionNote => ({
  id,
  noteNumber,
  title,
  storyText,
  triggerType,
  effects,
  ...options,
});

export function buildOfficialMission(
  generator: MissionGeneratorService,
  details: MissionDetails,
  plan: OfficialMapPlan,
): MissionDefinition {
  const baseZones = generator.createBlankZones(plan.gridSize);
  const voidIds = new Set((plan.voidCells ?? []).map(cellId));
  const roomIds = new Map(
    (plan.rooms ?? []).flatMap((room) =>
      room.cells.map((cell) => [cellId(cell), room.id] as const),
    ),
  );
  const objectives = new Map(
    (plan.objectives ?? []).map((objective) => [cellId(objective.cell), objective.config]),
  );
  const spawns = new Map(
    (plan.spawns ?? []).map((spawn) => [cellId(spawn.cell), spawn]),
  );
  const switches = new Map(
    (plan.switches ?? []).map((entry) => [cellId(entry.cell), entry.color]),
  );
  const notes = new Map(
    (plan.notes ?? [])
      .filter((note): note is MissionNote & { targetZoneId: string } =>
        note.triggerType === 'ON_ZONE_INTERACT' && typeof note.targetZoneId === 'string',
      )
      .map((note) => [note.targetZoneId, note.noteNumber]),
  );
  const searchChests = new Set((plan.searchChests ?? []).map(cellId));
  const zones: Zone[] = baseZones.map((base) => {
    const roomGroupId = roomIds.get(base.id);
    const isBuilding = roomGroupId !== undefined;
    const objectiveConfig = objectives.get(base.id);
    const spawn = spawns.get(base.id);
    return {
      ...base,
      type: voidIds.has(base.id)
        ? 'VOID'
        : base.id === cellId(plan.exit)
          ? 'EXIT'
          : isBuilding
            ? 'BUILDING'
            : 'STREET',
      noteNumber: notes.get(base.id),
      roomGroupId: isBuilding ? roomGroupId : undefined,
      hasObjective: objectiveConfig !== undefined,
      objectiveConfig: objectiveConfig ? structuredClone(objectiveConfig) : undefined,
      objectiveColor: objectiveConfig?.color,
      isSpawnZone: spawn !== undefined,
      spawnColor: spawn?.color ?? (spawn ? 'RED' : undefined),
      spawnOrder: undefined,
      switchColor: switches.get(base.id),
      hasSearchChest: searchChests.has(base.id),
      isChestSearched: false,
      isRevealed: !isBuilding,
      hasSpawned: false,
      connections: [],
    };
  });
  const zoneById = new Map(zones.map((zone) => [zone.id, zone]));
  const baseConnections = new Map(baseZones.map((zone) => [zone.id, zone.connections]));
  for (const zone of zones) {
    if (zone.type === 'VOID') continue;
    zone.connections = (baseConnections.get(zone.id) ?? [])
      .filter((connection) => zoneById.get(connection.targetZoneId)?.type !== 'VOID')
      .map((connection) => {
        const target = zoneById.get(connection.targetZoneId);
        const bothBuildings = zone.type === 'BUILDING' && target?.type === 'BUILDING';
        const hasDoor = (zone.type === 'BUILDING') !== (target?.type === 'BUILDING') ||
          (bothBuildings && zone.roomGroupId !== target?.roomGroupId);
        const doorColor = hasDoor
          ? findDoorColor(plan.doorColors ?? [], zone.id, connection.targetZoneId)
          : undefined;
        return {
          targetZoneId: connection.targetZoneId,
          hasDoor,
          isDoorOpen: !hasDoor,
          ...(doorColor ? { doorColor } : {}),
        };
      });
  }
  const hydratedZones = generator.hydrateMapMarkers(zones);
  const startingZoneId = cellId(plan.start);
  const initialSurvivorPositions = Array.from(
    { length: details.survivorCount },
    () => startingZoneId,
  );
  generator.validateMissionMap(hydratedZones, startingZoneId, initialSurvivorPositions);
  const initialVehicles: Vehicle[] = (plan.vehicles ?? []).map((vehicle, index) => ({
    id: `${details.missionKey}-vehicle-${index + 1}`,
    type: vehicle.type,
    name: vehicle.name,
    zoneId: cellId(vehicle.cell),
    driverSurvivorId: null,
    passengerSurvivorIds: [],
  }));
  return {
    ...details,
    isPredefined: true,
    zones: hydratedZones,
    notes: structuredClone(plan.notes ?? []),
    initialSurvivors: [],
    initialVehicles,
    startingZoneId,
    initialSurvivorPositions,
  };
}

function findDoorColor(
  doorColors: DoorColorPlacement[],
  firstZoneId: string,
  secondZoneId: string,
): TacticalColor | undefined {
  const connection = [firstZoneId, secondZoneId].sort();
  return doorColors.find((door) =>
    [cellId(door.first), cellId(door.second)].sort().every(
      (zoneId, index) => zoneId === connection[index],
    ),
  )?.color;
}
