import type { Zone } from './board.models';
import type { Weapon } from './card.models';
import type { Survivor, Zombie } from './entity.models';
import type { SurvivorMatchStats } from './entity.models';
import type { CombatLogEntry, DangerLevel, GameStatus, ZombieType } from './game.models';

export interface PlayerAssignment {
  playerId: string;
  playerName: string;
  controlledSurvivorIds: string[];
  lastSeenAt: string;
}

export interface PersistedGameState {
  survivors: Survivor[];
  zombies: Zombie[];
  zones: Zone[];
  equipmentDeck: Weapon[];
  combatLog: CombatLogEntry[];
  zombieStock: Record<ZombieType, number>;
  objectiveCollected: boolean;
  status: GameStatus;
  mission: {
    id: string;
    name: string;
    description: string;
    objective: string;
    difficulty: DangerLevel;
  } | null;
  pendingFoundItem: Weapon | null;
  currentPhase: 'PLAYER_PHASE' | 'ZOMBIE_PHASE' | 'VICTORY' | 'DEFEAT';
  turnNumber: number;
  activeSurvivorId: string;
}

export interface MatchHistorySurvivorSummary {
  survivorId: string;
  survivorName: string;
  controlledByPlayerName: string;
  survived: boolean;
  dangerLevel: DangerLevel;
  stats: SurvivorMatchStats;
}

export interface MatchHistoryRecord {
  id: string;
  game_id: string;
  room_code: string;
  mission_name: string;
  outcome: 'VICTORY' | 'DEFEAT';
  turns_played: number;
  total_zombies_killed: number;
  mvp_survivor_name: string;
  summary: MatchHistorySurvivorSummary[];
  completed_at: string;
}

export interface SupabaseGameRow {
  id?: string;
  room_code: string;
  version: number;
  players: PlayerAssignment[];
  state: PersistedGameState;
  updated_at?: string;
}

export type SyncStatus = 'IDLE' | 'SYNCING' | 'CONFLICT' | 'ERROR';
