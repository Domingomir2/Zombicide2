import { Injectable, inject } from '@angular/core';
import type { MissionDefinition, UserMissionRow, UserMissionWrite } from '../models/multiplayer.models';
import type { Mission } from '../models/game.models';
import { MissionGeneratorService } from './mission-generator.service';
import { SupabaseSyncService } from './supabase-sync.service';

const PREDEFINED_MISSIONS: MissionDefinition[] = [
  {
    id: 'sector-4',
    missionKey: 'sector-4',
    name: 'Sector 4',
    description: 'Recupera el transmisor y lleva al equipo hasta el punto de extracción.',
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

  readonly predefinedMissions = structuredClone(PREDEFINED_MISSIONS);

  async loadMissions(): Promise<MissionDefinition[]> {
    const identity = await this.sync.initializeAuth();
    const userId = identity.userId;
    if (!userId) {
      return [...structuredClone(PREDEFINED_MISSIONS), ...this.readLocalMissions('local')];
    }

    let rows = await this.sync.loadUserMissions();
    if (rows.length === 0) {
      const email = identity.email;
      if (!email) throw new Error('La cuenta no tiene un email para inicializar sus misiones.');
      await this.sync.seedUserMissions(PREDEFINED_MISSIONS.map((mission) =>
        this.toWriteRow(mission, userId, email),
      ));
      rows = await this.sync.loadUserMissions();
    }
    return rows.map((row) => this.fromRow(row));
  }

  toGameMission(definition: MissionDefinition): Mission {
    return {
      id: definition.id,
      name: definition.name,
      description: definition.description,
      objective: definition.objective ?? 'Objetivo + salida',
      difficulty: definition.difficulty ?? 'YELLOW',
      survivorCount: definition.survivorCount,
      zones: definition.zones.length > 0 ? structuredClone(definition.zones) : undefined,
      startingZoneId: definition.startingZoneId,
      initialSurvivorPositions: definition.initialSurvivorPositions,
    };
  }

  async saveCustomMission(mission: MissionDefinition): Promise<MissionDefinition> {
    if (mission.isPredefined) {
      throw new Error('Las misiones oficiales no se pueden editar; clónala primero.');
    }
    const normalized = this.normalizeMission(mission);
    const identity = await this.sync.initializeAuth();

    if (identity.userId) {
      if (!identity.email) throw new Error('La cuenta no tiene un email verificado para guardar misiones.');
      const row = this.toWriteRow(normalized, identity.userId, identity.email);
      const saved = mission.id && !mission.id.startsWith('local-')
        ? await this.sync.updateUserMission(mission.id, row)
        : await this.sync.insertUserMission(row);
      return this.fromRow(saved);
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
    return this.saveCustomMission(clone);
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
      return;
    }
    this.writeLocalMissions(
      'local',
      this.readLocalMissions('local').filter((candidate) => candidate.id !== missionId),
    );
  }

  private normalizeMission(mission: MissionDefinition): MissionDefinition {
    const name = mission.name.trim();
    if (!name) throw new Error('Escribe un nombre para la misión.');
    if (!Number.isInteger(mission.survivorCount) || mission.survivorCount < 2 || mission.survivorCount > 6) {
      throw new Error('Elige entre 2 y 6 supervivientes.');
    }
    if (mission.gridSize !== 6 && mission.gridSize !== 8) {
      throw new Error('El tamaño del mapa debe ser 6×6 u 8×8.');
    }
    if (mission.initialSurvivorPositions?.length !== mission.survivorCount) {
      throw new Error('Define una posición inicial para cada superviviente.');
    }
    const zones = this.generator.hydrateMapMarkers(structuredClone(mission.zones));
    if (zones.length !== mission.gridSize ** 2) {
      throw new Error('El tamaño declarado no coincide con la cuadrícula.');
    }
    const startingZoneId = mission.initialSurvivorPositions?.[0] || mission.startingZoneId || '';
    this.generator.validateMissionMap(zones, startingZoneId, mission.initialSurvivorPositions);
    return {
      ...structuredClone(mission),
      name,
      description: mission.description.trim(),
      objective: this.objectiveForZones(zones),
      zones,
      startingZoneId,
      initialSurvivorPositions: mission.initialSurvivorPositions?.slice(0, mission.survivorCount) ?? [],
      missionKey: mission.missionKey || `custom-${crypto.randomUUID()}`,
      isPredefined: false,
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
      mission_key: mission.missionKey,
      name: mission.name,
      description: mission.description,
      is_predefined: mission.isPredefined,
      survivor_count: mission.survivorCount,
      grid_size: mission.gridSize,
      mission_data: {
        objective: mission.objective,
        difficulty: mission.difficulty,
        zones: mission.zones,
        initialSurvivors: mission.initialSurvivors,
        startingZoneId: mission.startingZoneId,
        initialSurvivorPositions: mission.initialSurvivorPositions,
      },
    };
  }

  private fromRow(row: UserMissionRow): MissionDefinition {
    return {
      id: row.id,
      missionKey: row.mission_key,
      name: row.name,
      description: row.description,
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
