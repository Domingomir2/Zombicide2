import { Injectable, inject, signal } from '@angular/core';
import type {
  NoteTrapConfig,
  ObjectiveChoiceOption,
  TacticalColor,
  TrapMechanismType,
  Zone,
  ZoneObjectiveConfig,
  ZoneType,
} from '../models/board.models';
import { WEAPON_CATALOG } from '../models/card.models';
import type { Survivor } from '../models/entity.models';
import { DEFAULT_MISSION_VICTORY_RULES } from '../models/game.models';
import type {
  DangerLevel,
  InitialZombiePlacement,
  Mission,
  MissionNote,
  MissionVictoryRules,
  NoteEffectType,
  NoteTriggerType,
  Vehicle,
} from '../models/game.models';
import type { MissionDefinition, UserMissionRow, UserMissionWrite } from '../models/multiplayer.models';
import { MissionGeneratorService, type MissionGridSize } from './mission-generator.service';
import { SupabaseSyncService } from './supabase-sync.service';

interface PortableMission {
  name: string;
  description: string;
  story?: string;
  survivorCount: number;
  gridSize: number;
  zones: Zone[];
  initialSurvivors: Survivor[];
  initialVehicles?: Vehicle[];
  objective?: string;
  difficulty?: DangerLevel;
  startingZoneId?: string;
  initialSurvivorPositions?: string[];
  boardBackgroundImage?: string;
  victoryRules?: MissionVictoryRules;
  exitStartsLocked?: boolean;
  notes?: MissionNote[];
  allowedEnemyIds?: string[];
  initialZombies?: InitialZombiePlacement[];
}

const DANGER_LEVELS: DangerLevel[] = ['BLUE', 'YELLOW', 'ORANGE', 'RED'];
const TACTICAL_COLORS: TacticalColor[] = ['RED', 'BLUE', 'GREEN'];
const TRAP_MECHANISMS: TrapMechanismType[] = [
  'DISCARD_OR_WOUND',
  'ALLY_ACTIONS_RESCUE',
  'SELF_ROLL_LOCKS',
  'ZONE_ACTIONS_RISK',
  'ZONE_ROLL_KEY_RISK',
  'KILL_LINKED_FATTY',
];
const WEAPON_IDS = new Set(WEAPON_CATALOG.map((weapon) => weapon.id));
const isTacticalColor = (value: unknown): value is TacticalColor =>
  typeof value === 'string' && TACTICAL_COLORS.includes(value as TacticalColor);
const STAT_FIELDS = [
  'zombiesKilled', 'walkersKilled', 'runnersKilled', 'fattiesKilled',
  'abominationsKilled', 'xpEarned', 'turnsSurvived', 'damageTaken',
];
const BONUS_FIELDS = [
  'freeSearchUsed', 'freeCombatUsed', 'freeMeleeUsed', 'freeRangedUsed',
  'freeMoveUsed', 'sprintUsed',
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const parseInitialZombiePlacements = (
  value: unknown,
  zones: Zone[],
): InitialZombiePlacement[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('La lista de enemigos iniciales no es válida.');
  const zonesById = new Map(zones.map((zone) => [zone.id, zone]));
  return value.map((placement) => {
    if (!isRecord(placement)) {
      throw new Error('La lista de enemigos iniciales contiene datos no válidos.');
    }
    const zoneId = placement['zoneId'];
    const catalogId = placement['catalogId'];
    const count = placement['count'];
    if (
      typeof zoneId !== 'string' ||
      typeof catalogId !== 'string' ||
      !catalogId.trim() ||
      !isFiniteNumber(count) ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > 6
    ) {
      throw new Error('Cada enemigo inicial debe tener una variante y una cantidad de 1 a 6 en casilla jugable.');
    }
    const zone = zonesById.get(zoneId);
    if (!zone || zone.type === 'VOID') {
      throw new Error('Cada enemigo inicial debe tener una variante y una cantidad de 1 a 6 en casilla jugable.');
    }
    return { zoneId, catalogId: catalogId.trim(), count };
  });
};
const isDangerLevel = (value: unknown): value is DangerLevel =>
  typeof value === 'string' && DANGER_LEVELS.includes(value as DangerLevel);

function isWeapon(value: unknown): boolean {
  return value === null || (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['name'] === 'string' &&
    Array.isArray(value['range']) &&
    value['range'].length === 2 &&
    value['range'].every(isFiniteNumber) &&
    ['dice', 'accuracy', 'damage'].every((key) => isFiniteNumber(value[key])) &&
    typeof value['isNoisy'] === 'boolean' &&
    typeof value['canOpenDoors'] === 'boolean'
  );
}

function isSkill(value: unknown): boolean {
  return isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['name'] === 'string' &&
    typeof value['description'] === 'string' &&
    isDangerLevel(value['tier']);
}

function isSurvivor(value: unknown): value is Survivor {
  if (!isRecord(value)) return false;
  const tree = value['skillTree'];
  const stats = value['stats'];
  const bonuses = value['turnBonuses'];
  return typeof value['id'] === 'string' &&
    typeof value['name'] === 'string' &&
    typeof value['zoneId'] === 'string' &&
    ['hp', 'maxHp', 'xp', 'actionsLeft', 'maxActions'].every((key) => isFiniteNumber(value[key])) &&
    Array.isArray(value['equipped']) &&
    value['equipped'].length === 2 &&
    value['equipped'].every(isWeapon) &&
    Array.isArray(value['backpack']) &&
    value['backpack'].every(isWeapon) &&
    typeof value['hasSearchedThisTurn'] === 'boolean' &&
    isRecord(tree) &&
    DANGER_LEVELS.every((tier) =>
      Array.isArray(tree[tier]) && (tree[tier] as unknown[]).every(isSkill),
    ) &&
    Array.isArray(value['unlockedSkills']) &&
    value['unlockedSkills'].every(isSkill) &&
    (value['pendingLevelUpTier'] === null || isDangerLevel(value['pendingLevelUpTier'])) &&
    isRecord(bonuses) &&
    BONUS_FIELDS.every((field) => typeof bonuses[field] === 'boolean') &&
    isRecord(stats) &&
    STAT_FIELDS.every((field) => isFiniteNumber(stats[field]));
}

const PREDEFINED_MISSIONS: MissionDefinition[] = [
  {
    id: 'sector-4',
    missionKey: 'sector-4',
    name: 'Sector 4',
    description: 'Recupera el transmisor y lleva al equipo hasta el punto de extracción.',
    story: 'La última transmisión del Sector 4 se cortó hace seis horas. Un repetidor de emergencia sigue activo entre los edificios, y su señal puede guiar a los equipos de rescate hasta los supervivientes que quedan. Recuperad el transmisor y alcanzad la extracción antes de que la zona quede aislada.',
    objective: 'Objetivo + salida',
    difficulty: 'YELLOW',
    isPredefined: true,
    survivorCount: 2,
    gridSize: 6,
    zones: [],
    initialSurvivors: [],
  },
  {
    id: 'bloque-c',
    missionKey: 'bloque-c',
    name: 'Bloque C',
    description: 'Cruza el complejo industrial y abandona el sector por la salida oeste.',
    story: 'El Bloque C quedó sellado durante la evacuación de la planta. Las rutas principales están infestadas y los generadores siguen alimentando las puertas de seguridad. Atravesad el complejo, aseguraos de que todo el equipo llegue a la salida oeste y no os quedéis atrás.',
    objective: 'Supervivencia + salida',
    difficulty: 'ORANGE',
    isPredefined: true,
    survivorCount: 2,
    gridSize: 6,
    zones: [],
    initialSurvivors: [],
  },
];

@Injectable({ providedIn: 'root' })
export class MissionService {
  private readonly sync = inject(SupabaseSyncService);
  private readonly generator = inject(MissionGeneratorService);
  private officialMissions: MissionDefinition[] | null = null;
  readonly missionCatalog = signal<MissionDefinition[]>(structuredClone(PREDEFINED_MISSIONS));

  async loadMissions(): Promise<MissionDefinition[]> {
    const officialMissions = await this.getOfficialMissions();
    const identity = await this.sync.initializeAuth();
    const userId = identity.userId;
    if (!userId) {
      const missions = [
        ...structuredClone(officialMissions),
        ...this.readLocalMissions('local'),
      ];
      this.missionCatalog.set(structuredClone(missions));
      return missions;
    }

    const { missions } = await this.syncOfficialMissionsForUser(
      officialMissions,
      userId,
      identity.email,
      false,
    );
    return missions;
  }

  async loadPredefinedMissions(): Promise<MissionDefinition[]> {
    return structuredClone(await this.getOfficialMissions());
  }

  async syncOfficialMissions(overwriteExisting = false): Promise<number> {
    const officialMissions = await this.getOfficialMissions();
    const identity = await this.sync.initializeAuth();
    if (!identity.userId) {
      throw new Error('Inicia sesión para sincronizar las misiones oficiales.');
    }
    const { synchronizedCount } = await this.syncOfficialMissionsForUser(
      officialMissions,
      identity.userId,
      identity.email,
      overwriteExisting,
    );
    return synchronizedCount;
  }

  private async syncOfficialMissionsForUser(
    officialMissions: MissionDefinition[],
    userId: string,
    email: string | null,
    overwriteExisting: boolean,
  ): Promise<{ synchronizedCount: number; missions: MissionDefinition[] }> {
    const existingRows = await this.sync.loadUserMissions();
    const existingByKey = new Map(existingRows.map((row) => [row.mission_key, row]));
    const missingMissions = officialMissions.filter(
      (mission) => !existingByKey.has(mission.missionKey),
    );
    const officialUpdates = overwriteExisting
      ? officialMissions.flatMap((mission) => {
          const existing = existingByKey.get(mission.missionKey);
          return existing?.is_predefined
            ? [this.toWriteRow(mission, userId, existing.owner_email)]
            : [];
        })
      : [];

    let synchronizedCount = 0;
    if (missingMissions.length > 0) {
      const ownerEmail = email ?? existingRows[0]?.owner_email;
      if (!ownerEmail) {
        throw new Error('La cuenta no tiene un email para sincronizar las misiones oficiales nuevas.');
      }
      synchronizedCount += await this.sync.upsertUserMissions(
        missingMissions.map((mission) => this.toWriteRow(mission, userId, ownerEmail)),
      );
    }
    if (officialUpdates.length > 0) {
      synchronizedCount += await this.sync.upsertUserMissions(officialUpdates, true);
    }

    const missions = (await this.sync.loadUserMissions()).map((row) => this.fromRow(row));
    this.missionCatalog.set(structuredClone(missions));
    return { synchronizedCount, missions };
  }

  private async getOfficialMissions(): Promise<MissionDefinition[]> {
    if (!this.officialMissions) {
      const [
        { createAdditionalOfficialMissions },
        { createOfficialMissionsPackTwo },
        { createOfficialMissionsPackThree },
      ] = await Promise.all([
        import('./official-missions.data'),
        import('../data/official-missions-pack2.data'),
        import('../data/official-missions-pack3.data'),
      ]);
      const additionalMissions = [
        ...createAdditionalOfficialMissions(this.generator),
        ...createOfficialMissionsPackTwo(this.generator),
        ...createOfficialMissionsPackThree(this.generator),
      ];
      for (const mission of additionalMissions) {
        this.validateMissionNotes(mission.notes, mission.zones);
      }
      this.officialMissions = [...structuredClone(PREDEFINED_MISSIONS), ...additionalMissions];
    }
    return this.officialMissions;
  }

  toGameMission(definition: MissionDefinition): Mission {
    return {
      id: definition.id,
      name: definition.name,
      description: definition.description,
      story: definition.story,
      objective: definition.objective ?? 'Objetivo + salida',
      difficulty: definition.difficulty ?? 'YELLOW',
      boardBackgroundImage: definition.boardBackgroundImage,
      victoryRules: definition.victoryRules ?? structuredClone(DEFAULT_MISSION_VICTORY_RULES),
      exitStartsLocked: definition.exitStartsLocked,
      notes: structuredClone(definition.notes ?? []),
      survivorCount: definition.survivorCount,
      zones: definition.zones.length > 0 ? structuredClone(definition.zones) : undefined,
      startingZoneId: definition.startingZoneId,
      initialSurvivorPositions: definition.initialSurvivorPositions,
      initialVehicles: structuredClone(definition.initialVehicles ?? []),
      allowedEnemyIds: definition.allowedEnemyIds?.length
        ? definition.allowedEnemyIds
        : undefined,
      initialZombies: definition.initialZombies?.length
        ? structuredClone(definition.initialZombies)
        : undefined,
    };
  }

  validateMissionNotes(notes: MissionNote[] | undefined, zones: Zone[]): void {
    this.parseMissionNotes(notes, zones);
  }

  exportMissionToJson(mission: MissionDefinition): void {
    const portable: PortableMission = {
      name: mission.name,
      description: mission.description,
      story: mission.story,
      survivorCount: mission.survivorCount,
      gridSize: mission.gridSize,
      zones: mission.zones.map((zone) => this.portableZone(zone)),
      initialSurvivors: structuredClone(mission.initialSurvivors),
      objective: mission.objective,
      difficulty: mission.difficulty,
      boardBackgroundImage: mission.boardBackgroundImage,
      victoryRules: mission.victoryRules,
      exitStartsLocked: mission.exitStartsLocked,
      notes: mission.notes,
      startingZoneId: mission.startingZoneId,
      initialSurvivorPositions: mission.initialSurvivorPositions,
      initialVehicles: structuredClone(mission.initialVehicles ?? []),
      allowedEnemyIds: mission.allowedEnemyIds,
      initialZombies: structuredClone(mission.initialZombies ?? []),
    };
    const blob = new Blob([JSON.stringify(portable, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${this.filenameFor(mission.name)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  importMissionFromJson(rawJson: string): MissionDefinition {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson) as unknown;
    } catch {
      throw new Error('El archivo no contiene un JSON válido.');
    }
    if (!isRecord(parsed)) throw new Error('El JSON debe contener un objeto de misión.');
    if (typeof parsed['name'] !== 'string' || !parsed['name'].trim()) {
      throw new Error('La misión importada debe tener un nombre.');
    }
    if (typeof parsed['description'] !== 'string') {
      throw new Error('La descripción de la misión no es válida.');
    }
    if (!Number.isInteger(parsed['survivorCount']) || (parsed['survivorCount'] as number) < 2 || (parsed['survivorCount'] as number) > 6) {
      throw new Error('El número de supervivientes debe estar entre 2 y 6.');
    }
    if (
      parsed['gridSize'] !== 3 &&
      parsed['gridSize'] !== 6 &&
      parsed['gridSize'] !== 8 &&
      parsed['gridSize'] !== 9
    ) {
      throw new Error('El tamaño de cuadrícula debe ser 3, 6, 8 o 9.');
    }
    if (!Array.isArray(parsed['zones'])) throw new Error('El archivo debe incluir una lista de zonas.');
    if (!Array.isArray(parsed['initialSurvivors'])) {
      throw new Error('La lista de supervivientes iniciales no es válida.');
    }

    const survivorCount = parsed['survivorCount'] as number;
    const gridSize = parsed['gridSize'] as MissionGridSize;
    const zones = this.parsePortableZones(parsed['zones'], gridSize);
    const zoneIds = new Set(zones.map((zone) => zone.id));
    if (!parsed['initialSurvivors'].every(isSurvivor)) {
      throw new Error('El archivo contiene datos de supervivientes iniciales no válidos.');
    }
    const initialSurvivors = (parsed['initialSurvivors'] as unknown[]).map((survivor) =>
      structuredClone(survivor as Survivor),
    );
    if (initialSurvivors.length > survivorCount ||
      initialSurvivors.some((survivor) =>
        !zoneIds.has(survivor.zoneId) ||
        zones.find((zone) => zone.id === survivor.zoneId)?.type === 'VOID',
      )) {
      throw new Error('Los supervivientes iniciales deben corresponder a casillas del mapa.');
    }
    const initialVehicles = this.parseMissionVehicles(parsed['initialVehicles'], zones);
    const initialZombies = parseInitialZombiePlacements(parsed['initialZombies'], zones);

    const initialSurvivorPositions = this.parseInitialPositions(
      parsed,
      zones,
      initialSurvivors,
      survivorCount,
    );
    const startingZoneId = initialSurvivorPositions[0];
    this.generator.validateMissionMap(zones, startingZoneId, initialSurvivorPositions);
    if (parsed['objective'] !== undefined && typeof parsed['objective'] !== 'string') {
      throw new Error('El objetivo de la misión no es válido.');
    }
    if (parsed['difficulty'] !== undefined && !isDangerLevel(parsed['difficulty'])) {
      throw new Error('La dificultad de la misión no es válida.');
    }
    if (parsed['story'] !== undefined && typeof parsed['story'] !== 'string') {
      throw new Error('La historia de la misión no es válida.');
    }
    if (parsed['exitStartsLocked'] !== undefined &&
      typeof parsed['exitStartsLocked'] !== 'boolean') {
      throw new Error('La configuración de salida bloqueada no es válida.');
    }
    if (
      parsed['allowedEnemyIds'] !== undefined &&
      (!Array.isArray(parsed['allowedEnemyIds']) ||
        !parsed['allowedEnemyIds'].every(
          (id: unknown) => typeof id === 'string' && id.trim().length > 0,
        ))
    ) {
      throw new Error('La lista de variantes de enemigos no es válida.');
    }
    if (
      parsed['boardBackgroundImage'] !== undefined &&
      typeof parsed['boardBackgroundImage'] !== 'string'
    ) {
      throw new Error('La imagen de fondo de la misión no es válida.');
    }
    const victoryRules = this.parseVictoryRules(parsed['victoryRules']);
    const notes = this.parseMissionNotes(parsed['notes'], zones);
    const allowedEnemyIds = parsed['allowedEnemyIds'] as string[] | undefined;
    if (parsed['exitStartsLocked'] === true &&
      !notes.some((note) => note.effects.includes('UNLOCK_EXIT'))) {
      throw new Error('Una salida bloqueada necesita una nota que la desbloquee.');
    }
    if (
      victoryRules.activateAllSwitches &&
      !zones.some((zone) => zone.switchColor !== undefined)
    ) {
      throw new Error('La misión exige activar interruptores, pero no tiene ninguno colocado.');
    }

    return {
      id: '',
      missionKey: `import-${crypto.randomUUID()}`,
      name: parsed['name'].trim(),
      description: parsed['description'],
      story: typeof parsed['story'] === 'string' ? parsed['story'] : undefined,
      objective: typeof parsed['objective'] === 'string'
        ? parsed['objective']
        : this.objectiveForZones(zones),
      difficulty: isDangerLevel(parsed['difficulty']) ? parsed['difficulty'] : 'YELLOW',
      boardBackgroundImage: parsed['boardBackgroundImage'] as string | undefined,
      victoryRules,
      exitStartsLocked: parsed['exitStartsLocked'] === true,
      notes,
      isPredefined: false,
      survivorCount,
      gridSize,
      zones: this.generator.hydrateMapMarkers(zones, { resetBuildingDiscovery: true }),
      initialSurvivors,
      startingZoneId,
      initialSurvivorPositions,
      initialVehicles,
      allowedEnemyIds: allowedEnemyIds?.length ? allowedEnemyIds : undefined,
      initialZombies: initialZombies.length ? initialZombies : undefined,
    };
  }

  async saveMission(mission: MissionDefinition): Promise<MissionDefinition> {
    const identity = await this.sync.initializeAuth();
    if (mission.isPredefined === true) {
      if (!identity.userId || !this.sync.isSuperAdmin()) {
        throw new Error('Solo un superusuario puede editar misiones oficiales.');
      }

      const normalized = this.normalizeMission(mission);
      const savedRow = await this.sync.upsertOfficialMission(
        this.toOfficialMissionPayload(normalized),
      );
      const savedMission = this.fromRow(savedRow);
      this.upsertMissionCatalog(savedMission);
      return savedMission;
    }

    const normalized = this.normalizeMission(mission);

    if (identity.userId) {
      if (!identity.email) throw new Error('La cuenta no tiene un email verificado para guardar misiones.');
      const row = this.toWriteRow(normalized, identity.userId, identity.email);
      const saved = mission.id && !mission.id.startsWith('local-')
        ? await this.sync.updateUserMission(mission.id, row)
        : await this.sync.insertUserMission(row);
      const savedMission = this.fromRow(saved);
      this.upsertMissionCatalog(savedMission);
      return savedMission;
    }

    const localMission: MissionDefinition = {
      ...normalized,
      id: mission.id.startsWith('local-') ? mission.id : `local-${crypto.randomUUID()}`,
      updatedAt: new Date().toISOString(),
    };
    const missions = this.readLocalMissions('local');
    const existingIndex = missions.findIndex((candidate) => candidate.id === localMission.id);
    if (existingIndex < 0) missions.push(localMission);
    else missions[existingIndex] = localMission;
    this.writeLocalMissions('local', missions);
    this.upsertMissionCatalog(localMission);
    return structuredClone(localMission);
  }

  async clonePredefinedMission(mission: MissionDefinition): Promise<MissionDefinition> {
    if (!mission.isPredefined) throw new Error('Solo se pueden clonar misiones oficiales.');
    const generated = mission.zones.length > 0
      ? null
      : this.generator.generateMission({
          gridSize: 6,
          spawnCount: 4,
          objectiveCount: 3,
          survivorCount: mission.survivorCount,
        });
    const clone: MissionDefinition = {
      ...structuredClone(mission),
      id: '',
      missionKey: '',
      name: `Copia de ${mission.name}`,
      isPredefined: false,
      zones: structuredClone(mission.zones.length > 0 ? mission.zones : generated!.zones ?? []),
      startingZoneId: mission.startingZoneId ?? generated?.startingZoneId,
      initialSurvivors: [],
    };
    clone.initialSurvivorPositions = Array.from(
      { length: clone.survivorCount },
      () => clone.startingZoneId ?? '',
    );
    return this.saveMission(clone);
  }

  async deleteCustomMission(missionId: string): Promise<void> {
    const missions = await this.loadMissions();
    const mission = missions.find((candidate) => candidate.id === missionId);
    if (!mission || mission.isPredefined) {
      throw new Error('Solo puedes eliminar misiones personalizadas de tu cuenta.');
    }
    const identity = await this.sync.initializeAuth();
    if (identity.userId && !missionId.startsWith('local-')) {
      await this.sync.deleteUserMission(missionId);
    } else {
      this.writeLocalMissions(
        'local',
        this.readLocalMissions('local').filter((candidate) => candidate.id !== missionId),
      );
    }
    this.missionCatalog.update((missions) =>
      missions.filter((candidate) => candidate.id !== missionId),
    );
  }

  private normalizeMission(mission: MissionDefinition): MissionDefinition {
    const name = mission.name.trim();
    if (!name) throw new Error('Escribe un nombre para la misión.');
    if (!Number.isInteger(mission.survivorCount) || mission.survivorCount < 2 || mission.survivorCount > 6) {
      throw new Error('Elige entre 2 y 6 supervivientes.');
    }
    if (
      mission.gridSize !== 3 &&
      mission.gridSize !== 6 &&
      mission.gridSize !== 8 &&
      mission.gridSize !== 9
    ) {
      throw new Error('El tamaño del mapa debe ser 3×3, 6×6, 8×8 o 9×9.');
    }
    if (mission.initialSurvivorPositions?.length !== mission.survivorCount) {
      throw new Error('Define una posición inicial para cada superviviente.');
    }
    const zones = this.generator.hydrateMapMarkers(structuredClone(mission.zones), {
      resetBuildingDiscovery: true,
    });
    if (zones.length !== mission.gridSize ** 2) {
      throw new Error('El tamaño declarado no coincide con la cuadrícula.');
    }
    if (
      mission.initialSurvivors.some((survivor) =>
        zones.some((zone) => zone.id === survivor.zoneId && zone.type === 'VOID'),
      )
    ) {
      throw new Error('Los supervivientes no pueden iniciar en una casilla inaccesible.');
    }
    const initialVehicles = this.parseMissionVehicles(mission.initialVehicles, zones);
    const startingZoneId = mission.initialSurvivorPositions?.[0] || mission.startingZoneId || '';
    this.generator.validateMissionMap(zones, startingZoneId, mission.initialSurvivorPositions);
    const victoryRules = this.parseVictoryRules(mission.victoryRules);
    const notes = this.parseMissionNotes(mission.notes, zones);
    if (mission.exitStartsLocked === true &&
      !notes.some((note) => note.effects.includes('UNLOCK_EXIT'))) {
      throw new Error('Una salida bloqueada necesita una nota que la desbloquee.');
    }
    if (
      victoryRules.activateAllSwitches &&
      !zones.some((zone) => zone.switchColor !== undefined)
    ) {
      throw new Error('La misión exige activar interruptores, pero no tiene ninguno colocado.');
    }
    return {
      ...structuredClone(mission),
      name,
      description: mission.description.trim(),
      objective: this.objectiveForZones(zones),
      zones,
      initialVehicles,
      victoryRules,
      exitStartsLocked: mission.exitStartsLocked === true,
      notes,
      startingZoneId,
      initialSurvivorPositions: mission.initialSurvivorPositions?.slice(0, mission.survivorCount) ?? [],
      missionKey: mission.missionKey || `custom-${crypto.randomUUID()}`,
      isPredefined: mission.isPredefined,
    };
  }

  private upsertMissionCatalog(mission: MissionDefinition): void {
    this.missionCatalog.update((missions) => [
      ...missions.filter((candidate) => candidate.id !== mission.id),
      structuredClone(mission),
    ]);
  }

  private portableZone(zone: Zone): Zone {
    return {
      id: zone.id,
      x: zone.x,
      y: zone.y,
      type: zone.type,
      ...(zone.noteNumber !== undefined ? { noteNumber: zone.noteNumber } : {}),
      noiseTokens: zone.noiseTokens,
      hasObjective: zone.hasObjective,
      ...(zone.objectiveConfig ? { objectiveConfig: structuredClone(zone.objectiveConfig) } : {}),
      ...(zone.objectiveColor ? { objectiveColor: zone.objectiveColor } : {}),
      ...(zone.randomizeObjectiveColor !== undefined
        ? { randomizeObjectiveColor: zone.randomizeObjectiveColor }
        : {}),
      isSpawnZone: zone.isSpawnZone,
      ...(zone.spawnColor ? { spawnColor: zone.spawnColor } : {}),
      ...(zone.switchColor ? { switchColor: zone.switchColor } : {}),
      ...(zone.spawnOrder !== undefined ? { spawnOrder: zone.spawnOrder } : {}),
      ...(zone.hasSearchChest !== undefined ? { hasSearchChest: zone.hasSearchChest } : {}),
      ...(zone.isChestSearched !== undefined ? { isChestSearched: zone.isChestSearched } : {}),
      ...(zone.type === 'BUILDING'
        ? { isRevealed: false, hasSpawned: false }
        : {
            ...(zone.isRevealed !== undefined ? { isRevealed: zone.isRevealed } : {}),
            ...(zone.hasSpawned !== undefined ? { hasSpawned: zone.hasSpawned } : {}),
          }),
      ...(zone.roomGroupId ? { roomGroupId: zone.roomGroupId } : {}),
      connections: zone.connections.map((connection) => ({
        targetZoneId: connection.targetZoneId,
        hasDoor: connection.hasDoor,
        isDoorOpen: connection.isDoorOpen,
        ...(connection.doorColor ? { doorColor: connection.doorColor } : {}),
      })),
    };
  }

  private parsePortableZones(values: unknown[], gridSize: MissionGridSize): Zone[] {
    if (values.length !== gridSize ** 2) {
      throw new Error(`El mapa debe contener exactamente ${gridSize * gridSize} casillas.`);
    }
    const zoneTypes: ZoneType[] = ['STREET', 'BUILDING', 'EXIT', 'VOID'];
    const optionalFlags = ['hasSearchChest', 'isChestSearched', 'isRevealed', 'hasSpawned'];
    const zones = values.map((value, index): Zone => {
      if (!isRecord(value)) throw new Error(`La casilla ${index + 1} no es válida.`);
      const { id, x, y, type, noiseTokens, hasObjective, isSpawnZone, connections } = value;
      if (
        typeof id !== 'string' || !id.trim() ||
        !Number.isInteger(x) || !Number.isInteger(y) ||
        typeof type !== 'string' || !zoneTypes.includes(type as ZoneType) ||
        !Number.isInteger(noiseTokens) || (noiseTokens as number) < 0 ||
        typeof hasObjective !== 'boolean' || typeof isSpawnZone !== 'boolean' ||
        !Array.isArray(connections)
      ) {
        throw new Error(`La estructura de la casilla ${index + 1} no es válida.`);
      }
      if (value['spawnOrder'] !== undefined &&
        (!Number.isInteger(value['spawnOrder']) || (value['spawnOrder'] as number) < 1)) {
        throw new Error(`El orden de aparición de ${id} no es válido.`);
      }
      if (value['noteNumber'] !== undefined &&
        (!Number.isInteger(value['noteNumber']) || (value['noteNumber'] as number) < 1)) {
        throw new Error(`El número de nota de ${id} no es válido.`);
      }
      if (value['noteNumber'] !== undefined && type === 'VOID') {
        throw new Error(`La casilla inaccesible ${id} no puede contener una nota.`);
      }
      for (const flag of optionalFlags) {
        if (value[flag] !== undefined && typeof value[flag] !== 'boolean') {
          throw new Error(`El marcador ${flag} de ${id} no es válido.`);
        }
      }
      for (const colorField of ['objectiveColor', 'spawnColor'] as const) {
        if (value[colorField] !== undefined && !isTacticalColor(value[colorField])) {
          throw new Error(`El color ${colorField} de ${id} no es válido.`);
        }
      }
      if (
        value['switchColor'] !== undefined &&
        value['switchColor'] !== 'BLUE' &&
        value['switchColor'] !== 'GREEN'
      ) {
        throw new Error(`El color del interruptor de ${id} no es válido.`);
      }
      if (
        value['randomizeObjectiveColor'] !== undefined &&
        typeof value['randomizeObjectiveColor'] !== 'boolean'
      ) {
        throw new Error(`La opción de objetivo aleatorio de ${id} no es válida.`);
      }
      const objectiveConfig = this.parseObjectiveConfig(
        value['objectiveConfig'],
        hasObjective,
        id,
      );
      if (value['hasSearchChest'] === true && type !== 'BUILDING') {
        throw new Error(`El cofre de ${id} debe estar dentro de un edificio.`);
      }
      if (value['isChestSearched'] === true && value['hasSearchChest'] !== true) {
        throw new Error(`La casilla ${id} no puede tener un cofre buscado si no contiene cofre.`);
      }
      if (
        value['roomGroupId'] !== undefined &&
        (typeof value['roomGroupId'] !== 'string' || !value['roomGroupId'].trim())
      ) {
        throw new Error(`El grupo de sala de ${id} no es válido.`);
      }

      const parsedConnections = connections.map((connection, connectionIndex) => {
        if (!isRecord(connection) ||
          typeof connection['targetZoneId'] !== 'string' ||
          typeof connection['hasDoor'] !== 'boolean' ||
          typeof connection['isDoorOpen'] !== 'boolean') {
          throw new Error(`La conexión ${connectionIndex + 1} de ${id} no es válida.`);
        }
        if (
          connection['doorColor'] !== undefined &&
          (!isTacticalColor(connection['doorColor']) || connection['hasDoor'] !== true)
        ) {
          throw new Error(`El color de la puerta de ${id} no es válido.`);
        }
        return {
          targetZoneId: connection['targetZoneId'],
          hasDoor: connection['hasDoor'],
          isDoorOpen: connection['isDoorOpen'],
          ...(isTacticalColor(connection['doorColor'])
            ? { doorColor: connection['doorColor'] }
            : {}),
        };
      });
      if (new Set(parsedConnections.map((connection) => connection.targetZoneId)).size !== parsedConnections.length) {
        throw new Error(`La casilla ${id} contiene conexiones duplicadas.`);
      }

      return {
        id,
        x: x as number,
        y: y as number,
        type: type as ZoneType,
        ...(typeof value['noteNumber'] === 'number' ? { noteNumber: value['noteNumber'] } : {}),
        noiseTokens: noiseTokens as number,
        hasObjective,
        ...(objectiveConfig ? { objectiveConfig } : {}),
        ...(isTacticalColor(value['objectiveColor'])
          ? { objectiveColor: value['objectiveColor'] }
          : {}),
        ...(typeof value['randomizeObjectiveColor'] === 'boolean'
          ? { randomizeObjectiveColor: value['randomizeObjectiveColor'] }
          : {}),
        isSpawnZone,
        ...(isTacticalColor(value['spawnColor'])
          ? { spawnColor: value['spawnColor'] }
          : {}),
        ...(value['switchColor'] === 'BLUE' || value['switchColor'] === 'GREEN'
          ? { switchColor: value['switchColor'] }
          : {}),
        ...(typeof value['spawnOrder'] === 'number' ? { spawnOrder: value['spawnOrder'] } : {}),
        ...(typeof value['hasSearchChest'] === 'boolean' ? { hasSearchChest: value['hasSearchChest'] } : {}),
        ...(typeof value['isChestSearched'] === 'boolean' ? { isChestSearched: value['isChestSearched'] } : {}),
        ...(typeof value['isRevealed'] === 'boolean' ? { isRevealed: value['isRevealed'] } : {}),
        ...(typeof value['hasSpawned'] === 'boolean' ? { hasSpawned: value['hasSpawned'] } : {}),
        ...(typeof value['roomGroupId'] === 'string' ? { roomGroupId: value['roomGroupId'] } : {}),
        connections: parsedConnections,
      };
    });
    return zones;
  }

  private parseInitialPositions(
    parsed: Record<string, unknown>,
    zones: Zone[],
    survivors: Survivor[],
    survivorCount: number,
  ): string[] {
    const value = parsed['initialSurvivorPositions'];
    let positions: string[];
    if (value !== undefined) {
      if (!Array.isArray(value) || value.length !== survivorCount ||
        !value.every((zoneId) => typeof zoneId === 'string')) {
        throw new Error('Debe indicarse una posición válida para cada superviviente.');
      }
      positions = [...value] as string[];
    } else {
      const defaultStart = zones.find((zone) =>
        zone.type === 'STREET' && !zone.isSpawnZone,
      )?.id;
      const start = parsed['startingZoneId'] ?? survivors[0]?.zoneId ?? defaultStart;
      if (typeof start !== 'string') {
        throw new Error('No se pudo determinar una casilla de inicio para la misión.');
      }
      positions = Array.from({ length: survivorCount }, () => start);
      survivors.forEach((survivor, index) => {
        positions[index] = survivor.zoneId;
      });
    }

    const startingZoneId = parsed['startingZoneId'];
    if (startingZoneId !== undefined &&
      (typeof startingZoneId !== 'string' || startingZoneId !== positions[0])) {
      throw new Error('La zona inicial debe coincidir con la posición del primer superviviente.');
    }
    const zoneIds = new Set(zones.map((zone) => zone.id));
    if (positions.some((zoneId) => !zoneIds.has(zoneId))) {
      throw new Error('Una posición inicial apunta a una casilla inexistente.');
    }
    return positions;
  }

  private filenameFor(name: string): string {
    const slug = name.trim().toLocaleLowerCase('es-ES')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return `mision-${slug || 'personalizada'}`;
  }

  private parseObjectiveConfig(
    value: unknown,
    hasObjective: boolean,
    zoneId: string,
  ): ZoneObjectiveConfig | undefined {
    if (value === undefined) return undefined;
    if (!hasObjective || !isRecord(value)) {
      throw new Error(`La configuración del objetivo de ${zoneId} no es válida.`);
    }

    const {
      label,
      icon,
      color,
      xpReward,
      rewardWeaponId,
      countsTowardVictory,
      emitsNoiseEachTurn,
      remoteNoiseTokensToPlace,
      spawnsUniqueBossId,
      spawnsUniqueBossName,
      grantsKeyItemId,
      grantsKeyItemName,
      isFixedStation,
      requiredKeyItemIdToActivate,
      triggersNoteNumberOnZombie,
      choices,
    } = value;
    if (
      typeof label !== 'string' ||
      !label.trim() ||
      label.trim().length > 64 ||
      (icon !== undefined && (typeof icon !== 'string' || icon.length > 8)) ||
      !isTacticalColor(color) ||
      typeof xpReward !== 'number' ||
      !Number.isInteger(xpReward) ||
      xpReward < 0 ||
      xpReward > 25 ||
      (rewardWeaponId !== undefined &&
        (typeof rewardWeaponId !== 'string' || !WEAPON_IDS.has(rewardWeaponId))) ||
      typeof countsTowardVictory !== 'boolean' ||
      (emitsNoiseEachTurn !== undefined && typeof emitsNoiseEachTurn !== 'boolean') ||
      (remoteNoiseTokensToPlace !== undefined &&
        (!Number.isInteger(remoteNoiseTokensToPlace) ||
          (remoteNoiseTokensToPlace as number) < 1 ||
          (remoteNoiseTokensToPlace as number) > 50)) ||
      (spawnsUniqueBossId !== undefined &&
        (typeof spawnsUniqueBossId !== 'string' ||
          !spawnsUniqueBossId.trim() ||
          spawnsUniqueBossId.trim().length > 80)) ||
      (spawnsUniqueBossName !== undefined &&
        (typeof spawnsUniqueBossName !== 'string' ||
          !spawnsUniqueBossName.trim() ||
          spawnsUniqueBossName.trim().length > 80)) ||
      (spawnsUniqueBossName !== undefined && spawnsUniqueBossId === undefined) ||
      (grantsKeyItemId !== undefined &&
        (typeof grantsKeyItemId !== 'string' || !grantsKeyItemId.trim())) ||
      (grantsKeyItemName !== undefined &&
        (typeof grantsKeyItemName !== 'string' || !grantsKeyItemName.trim())) ||
      (isFixedStation !== undefined && typeof isFixedStation !== 'boolean') ||
      (requiredKeyItemIdToActivate !== undefined &&
        (typeof requiredKeyItemIdToActivate !== 'string' || !requiredKeyItemIdToActivate.trim())) ||
      (triggersNoteNumberOnZombie !== undefined &&
        (!Number.isInteger(triggersNoteNumberOnZombie) || (triggersNoteNumberOnZombie as number) < 1)) ||
      ((requiredKeyItemIdToActivate !== undefined || triggersNoteNumberOnZombie !== undefined) &&
        isFixedStation !== true) ||
      (choices !== undefined && !this.isValidObjectiveChoices(choices)) ||
      (Array.isArray(choices) &&
        choices.some((option) => isRecord(option) && option['actionType'] === 'KEEP_KEY_ITEM') &&
        (typeof grantsKeyItemId !== 'string' || !grantsKeyItemId.trim()))
    ) {
      throw new Error(`La configuración del objetivo de ${zoneId} no es válida.`);
    }

    return {
      label: label.trim(),
      ...(typeof icon === 'string' && icon ? { icon } : {}),
      color,
      xpReward,
      ...(typeof rewardWeaponId === 'string' ? { rewardWeaponId } : {}),
      countsTowardVictory,
      ...(typeof emitsNoiseEachTurn === 'boolean' ? { emitsNoiseEachTurn } : {}),
      ...(typeof remoteNoiseTokensToPlace === 'number' ? { remoteNoiseTokensToPlace } : {}),
      ...(typeof spawnsUniqueBossId === 'string'
        ? { spawnsUniqueBossId: spawnsUniqueBossId.trim() }
        : {}),
      ...(typeof spawnsUniqueBossName === 'string'
        ? { spawnsUniqueBossName: spawnsUniqueBossName.trim() }
        : {}),
      ...(typeof grantsKeyItemId === 'string' ? { grantsKeyItemId: grantsKeyItemId.trim() } : {}),
      ...(typeof grantsKeyItemName === 'string' ? { grantsKeyItemName: grantsKeyItemName.trim() } : {}),
      ...(typeof isFixedStation === 'boolean' ? { isFixedStation } : {}),
      ...(typeof requiredKeyItemIdToActivate === 'string'
        ? { requiredKeyItemIdToActivate: requiredKeyItemIdToActivate.trim() }
        : {}),
      ...(typeof triggersNoteNumberOnZombie === 'number' ? { triggersNoteNumberOnZombie } : {}),
      ...(Array.isArray(choices) ? { choices: structuredClone(choices) as ZoneObjectiveConfig['choices'] } : {}),
    };
  }

  private isValidObjectiveChoices(value: unknown): value is [ObjectiveChoiceOption, ObjectiveChoiceOption] {
    const actionTypes = ['KEEP_KEY_ITEM', 'STUN_BOSS_3_TURNS', 'UNLOCK_EXIT'];
    return Array.isArray(value) &&
      value.length === 2 &&
      value.every((option) =>
        isRecord(option) &&
        typeof option['label'] === 'string' &&
        option['label'].trim().length > 0 &&
        actionTypes.includes(option['actionType'] as string),
      );
  }

  private parseMissionVehicles(value: unknown, zones: Zone[]): Vehicle[] {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      throw new Error('La lista de vehículos iniciales no es válida.');
    }

    const vehicleIds = new Set<string>();
    return value.map((entry) => {
      if (
        !isRecord(entry) ||
        typeof entry['id'] !== 'string' ||
        !entry['id'] ||
        vehicleIds.has(entry['id']) ||
        (entry['type'] !== 'POLICE_CAR' && entry['type'] !== 'PIMP_MOBILE') ||
        typeof entry['name'] !== 'string' ||
        !entry['name'].trim() ||
        typeof entry['zoneId'] !== 'string'
      ) {
        throw new Error('La configuración de un vehículo inicial no es válida.');
      }
      const zone = zones.find((candidate) => candidate.id === entry['zoneId']);
      if (!zone || zone.type !== 'STREET') {
        throw new Error('Los vehículos solo pueden colocarse en casillas de calle.');
      }
      vehicleIds.add(entry['id']);
      return {
        id: entry['id'],
        type: entry['type'],
        name: entry['name'].trim(),
        zoneId: entry['zoneId'],
        driverSurvivorId: null,
        passengerSurvivorIds: [],
        hasBeenSearched: false,
      };
    });
  }

  private parseMissionNotes(value: unknown, zones: Zone[]): MissionNote[] {
    if (value === undefined) {
      if (zones.some((zone) => zone.noteNumber !== undefined)) {
        throw new Error('Hay marcadores NOTE sin una nota configurada.');
      }
      return [];
    }
    if (!Array.isArray(value)) throw new Error('La lista de notas no es válida.');

    const zoneById = new Map(zones.map((zone) => [zone.id, zone]));
    const noteIds = new Set<string>();
    const noteNumbers = new Set<number>();
    const noteZones = new Set<string>();
    const triggers: NoteTriggerType[] = [
      'ON_ZONE_INTERACT',
      'ON_ALL_OBJECTIVES_COLLECTED',
      'ON_COLOR_UNLOCKED',
      'ON_STATION_WITH_ZOMBIE',
    ];
    const effects: NoteEffectType[] = [
      'UNLOCK_EXIT',
      'UNLOCK_COLOR_BLUE',
      'UNLOCK_COLOR_GREEN',
      'SPAWN_ABOMINATION',
      'SPAWN_HORDE',
      'CLOSE_ALL_DOORS',
      'SPAWN_GAME_MASTER',
      'WIN_ON_GAME_MASTER_KILLED',
      'TRIGGER_TRAP',
      'START_COUNTDOWN_DIE',
      'SPAWN_UNIQUE_BOSS_OR_ACTIVATE',
    ];
    const notes = value.map((entry, index): MissionNote => {
      if (!isRecord(entry)) throw new Error(`La nota ${index + 1} no es válida.`);
      const {
        id,
        noteNumber,
        title,
        storyText,
        noteImage,
        triggerType,
        targetZoneId,
        triggerColor,
        remoteNoiseTokensToPlace,
        spawnsUniqueBossId,
        spawnsUniqueBossName,
      } = entry;
      const trapConfig = entry['trapConfig'];
      if (
        typeof id !== 'string' || !id.trim() ||
        !Number.isInteger(noteNumber) || (noteNumber as number) < 1 ||
        typeof title !== 'string' || !title.trim() || title.trim().length > 64 ||
        typeof storyText !== 'string' || !storyText.trim() || storyText.length > 4000 ||
        (noteImage !== undefined && !this.isValidNoteImage(noteImage)) ||
        typeof triggerType !== 'string' || !triggers.includes(triggerType as NoteTriggerType) ||
        !Array.isArray(entry['effects']) ||
        !entry['effects'].every((effect) => typeof effect === 'string' &&
          effects.includes(effect as NoteEffectType)) ||
        (triggerColor !== undefined && triggerColor !== 'BLUE' && triggerColor !== 'GREEN') ||
        (remoteNoiseTokensToPlace !== undefined &&
          (!Number.isInteger(remoteNoiseTokensToPlace) ||
            (remoteNoiseTokensToPlace as number) < 1 ||
            (remoteNoiseTokensToPlace as number) > 50)) ||
        (spawnsUniqueBossId !== undefined &&
          (typeof spawnsUniqueBossId !== 'string' ||
            !spawnsUniqueBossId.trim() ||
            spawnsUniqueBossId.trim().length > 80)) ||
        (spawnsUniqueBossName !== undefined &&
          (typeof spawnsUniqueBossName !== 'string' ||
            !spawnsUniqueBossName.trim() ||
            spawnsUniqueBossName.trim().length > 80)) ||
        (spawnsUniqueBossName !== undefined && spawnsUniqueBossId === undefined) ||
        (trapConfig !== undefined && !this.isValidNoteTrapConfig(trapConfig)) ||
        (triggerType === 'ON_ZONE_INTERACT' && typeof targetZoneId !== 'string') ||
        (targetZoneId !== undefined && typeof targetZoneId !== 'string')
      ) {
        throw new Error(`La nota ${index + 1} no es válida.`);
      }
      if (noteIds.has(id) || noteNumbers.has(noteNumber as number)) {
        throw new Error('Las notas no pueden repetir identificador ni número.');
      }
      noteIds.add(id);
      noteNumbers.add(noteNumber as number);
      if (triggerType === 'ON_COLOR_UNLOCKED' && triggerColor === undefined) {
        throw new Error(`Indica el color que activa la nota ${noteNumber}.`);
      }
      if (triggerType === 'ON_ZONE_INTERACT') {
        const zone = zoneById.get(targetZoneId as string);
        if (!zone || zone.type === 'VOID' || zone.noteNumber !== noteNumber ||
          noteZones.has(targetZoneId as string)) {
          throw new Error(`La nota ${noteNumber} debe estar vinculada a una casilla válida.`);
        }
        noteZones.add(targetZoneId as string);
      }
      const noteEffects = [...entry['effects']] as NoteEffectType[];
      if (trapConfig !== undefined && !noteEffects.includes('TRIGGER_TRAP')) {
        noteEffects.push('TRIGGER_TRAP');
      }
      return {
        id: id.trim(),
        noteNumber: noteNumber as number,
        title: title.trim(),
        storyText: storyText.trim(),
        ...(typeof noteImage === 'string' ? { noteImage } : {}),
        triggerType: triggerType as NoteTriggerType,
        ...(typeof targetZoneId === 'string' ? { targetZoneId } : {}),
        ...(triggerColor === 'BLUE' || triggerColor === 'GREEN' ? { triggerColor } : {}),
        ...(typeof remoteNoiseTokensToPlace === 'number' ? { remoteNoiseTokensToPlace } : {}),
        ...(typeof spawnsUniqueBossId === 'string'
          ? { spawnsUniqueBossId: spawnsUniqueBossId.trim() }
          : {}),
        ...(typeof spawnsUniqueBossName === 'string'
          ? { spawnsUniqueBossName: spawnsUniqueBossName.trim() }
          : {}),
        effects: noteEffects,
        ...(trapConfig !== undefined ? { trapConfig: structuredClone(trapConfig) } : {}),
        isTriggered: false,
      };
    });
    if (zones.some((zone) =>
      zone.noteNumber !== undefined &&
      !notes.some((note) => note.noteNumber === zone.noteNumber &&
        note.triggerType === 'ON_ZONE_INTERACT' && note.targetZoneId === zone.id),
    )) {
      throw new Error('Todos los marcadores NOTE deben corresponder a una nota interactiva.');
    }
    for (const zone of zones) {
      const noteNumber = zone.objectiveConfig?.triggersNoteNumberOnZombie;
      if (noteNumber !== undefined && !notes.some((note) =>
        note.noteNumber === noteNumber && note.triggerType === 'ON_STATION_WITH_ZOMBIE',
      )) {
        throw new Error(`La estación ${zone.id} referencia una nota de zombis inexistente.`);
      }
    }
    if (notes.some((note) => note.triggerType === 'ON_STATION_WITH_ZOMBIE') &&
      !zones.some((zone) =>
        zone.objectiveConfig?.isFixedStation === true &&
        zone.objectiveConfig.triggersNoteNumberOnZombie !== undefined,
      )) {
      throw new Error('Vincula la nota de estación con zombis a una estación fija.');
    }
    return notes.sort((first, second) => first.noteNumber - second.noteNumber);
  }

  private isValidNoteTrapConfig(value: unknown): value is NoteTrapConfig {
    if (!isRecord(value)) return false;
    const { mechanism, targetCount, successRollMin, woundOnRollOne, blocksMovement, blocksAllActions } = value;
    return typeof mechanism === 'string' &&
      TRAP_MECHANISMS.includes(mechanism as TrapMechanismType) &&
      Number.isInteger(targetCount) &&
      (targetCount as number) >= 1 &&
      (targetCount as number) <= 20 &&
      (successRollMin === undefined ||
        (Number.isInteger(successRollMin) && (successRollMin as number) >= 2 && (successRollMin as number) <= 6)) &&
      (woundOnRollOne === undefined || typeof woundOnRollOne === 'boolean') &&
      (blocksMovement === undefined || typeof blocksMovement === 'boolean') &&
      (blocksAllActions === undefined || typeof blocksAllActions === 'boolean');
  }

  private isValidNoteImage(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const match = /^data:image\/(?:webp|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!match) return false;
    const base64 = match[1];
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    return base64.length * 3 / 4 - padding < 150 * 1024;
  }

  private parseVictoryRules(value: unknown): MissionVictoryRules {
    if (value === undefined) return structuredClone(DEFAULT_MISSION_VICTORY_RULES);
    if (!isRecord(value)) throw new Error('Las condiciones de victoria no son válidas.');

    const {
      collectAllObjectives,
      activateAllSwitches,
      requireAllSurvivorsAtExit,
      allowPartialExitVictory,
      evaluateExitAtEndOfPlayerPhase,
      randomizeBlueAndGreenObjectives,
    } = value;
    if (
      typeof collectAllObjectives !== 'boolean' ||
      typeof requireAllSurvivorsAtExit !== 'boolean' ||
      (allowPartialExitVictory !== undefined && typeof allowPartialExitVictory !== 'boolean') ||
      (evaluateExitAtEndOfPlayerPhase !== undefined &&
        typeof evaluateExitAtEndOfPlayerPhase !== 'boolean') ||
      (activateAllSwitches !== undefined && typeof activateAllSwitches !== 'boolean') ||
      (randomizeBlueAndGreenObjectives !== undefined &&
        typeof randomizeBlueAndGreenObjectives !== 'boolean')
    ) {
      throw new Error('Las condiciones de victoria no son válidas.');
    }

    return {
      collectAllObjectives,
      activateAllSwitches: activateAllSwitches === true,
      requireAllSurvivorsAtExit,
      allowPartialExitVictory: allowPartialExitVictory === true,
      evaluateExitAtEndOfPlayerPhase: evaluateExitAtEndOfPlayerPhase === true,
      randomizeBlueAndGreenObjectives: randomizeBlueAndGreenObjectives === true,
    };
  }

  private objectiveForZones(zones: MissionDefinition['zones']): string {
    const count = zones.filter((zone) => zone.hasObjective).length;
    return count > 0
      ? `${count} ${count === 1 ? 'objetivo' : 'objetivos'} + salida`
      : 'Supervivencia + salida';
  }

  private toWriteRow(
    mission: MissionDefinition,
    userId: string,
    email: string,
  ): UserMissionWrite {
    return {
      user_id: userId,
      owner_email: email,
      is_predefined: mission.isPredefined,
      ...this.toOfficialMissionPayload(mission),
    };
  }

  private toOfficialMissionPayload(
    mission: MissionDefinition,
  ): Pick<
    UserMissionWrite,
    'mission_key' | 'name' | 'description' | 'survivor_count' | 'grid_size' | 'mission_data'
  > {
    return {
      mission_key: mission.missionKey,
      name: mission.name,
      description: mission.description,
      survivor_count: mission.survivorCount,
      grid_size: mission.gridSize,
      mission_data: {
        objective: mission.objective,
        difficulty: mission.difficulty,
        story: mission.story,
        zones: mission.zones,
        initialSurvivors: mission.initialSurvivors,
        startingZoneId: mission.startingZoneId,
        initialSurvivorPositions: mission.initialSurvivorPositions,
        initialVehicles: mission.initialVehicles,
        boardBackgroundImage: mission.boardBackgroundImage,
        victoryRules: mission.victoryRules,
        exitStartsLocked: mission.exitStartsLocked,
        notes: mission.notes,
        allowedEnemyIds: mission.allowedEnemyIds,
        initialZombies: mission.initialZombies,
      },
    };
  }

  private fromRow(row: UserMissionRow): MissionDefinition {
    return {
      id: row.id,
      missionKey: row.mission_key,
      name: row.name,
      description: row.description,
      story: row.mission_data.story,
      objective: row.mission_data.objective,
      difficulty: row.mission_data.difficulty,
      isPredefined: row.is_predefined,
      ownerEmail: row.owner_email,
      survivorCount: row.survivor_count,
      gridSize: row.grid_size,
      zones: row.mission_data.zones ?? [],
      initialSurvivors: row.mission_data.initialSurvivors ?? [],
      startingZoneId: row.mission_data.startingZoneId,
      initialSurvivorPositions: row.mission_data.initialSurvivorPositions,
      initialVehicles: row.mission_data.initialVehicles ?? [],
      boardBackgroundImage: row.mission_data.boardBackgroundImage,
      victoryRules: row.mission_data.victoryRules,
      exitStartsLocked: row.mission_data.exitStartsLocked,
      notes: row.mission_data.notes ?? [],
      allowedEnemyIds: row.mission_data.allowedEnemyIds,
      initialZombies: row.mission_data.initialZombies ?? [],
      updatedAt: row.updated_at,
    };
  }

  private localStorageKey(userId: string): string {
    return `dead_sector_missions_${userId}`;
  }

  private readLocalMissions(userId: string): MissionDefinition[] {
    const raw = localStorage.getItem(this.localStorageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('El catálogo local de misiones está dañado.');
    return parsed as MissionDefinition[];
  }

  private writeLocalMissions(userId: string, missions: MissionDefinition[]): void {
    localStorage.setItem(this.localStorageKey(userId), JSON.stringify(missions));
  }
}
