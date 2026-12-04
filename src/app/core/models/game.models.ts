import type { Weapon } from './card.models';
import type { Zone } from './board.models';
import type { Survivor, Zombie } from './entity.models';

export type DangerLevel = 'BLUE' | 'YELLOW' | 'ORANGE' | 'RED';
export type ZombieType = 'WALKER' | 'RUNNER' | 'FATTY' | 'ABOMINATION';
export type GamePhase = 'PLAYERS' | 'ZOMBIES' | 'FINAL';
export type GameStatus = 'START' | 'PLAYING' | 'VICTORY' | 'DEFEAT';
export type UnlockedColors = { BLUE: boolean; GREEN: boolean };

export interface Mission {
  id: string;
  name: string;
  description: string;
  objective: string;
  difficulty: DangerLevel;
  boardBackgroundImage?: string;
  survivorCount?: number;
  zones?: Zone[];
  startingZoneId?: string;
  initialSurvivorPositions?: string[];
}

export interface CombatLogEntry {
  id: number;
  message: string;
  turn: number;
}

export interface TargetingMode {
  weapon: Weapon;
  stage: 'ZONE' | 'ZOMBIE' | 'RESOLVE';
  zoneId: string | null;
}

export interface PendingDamageAssignment {
  zoneId: string;
  totalDamage: number;
  sourceDescription: string;
  eligibleSurvivorIds: string[];
  allocations: Record<string, number>;
}

export interface GameSnapshot {
  survivors: Survivor[];
  zombies: Zombie[];
  zones: Zone[];
  equipmentDeck: Weapon[];
  combatLog: string[];
  combatLogEntries: CombatLogEntry[];
  actionDescription: string;
  zombieStock: Record<ZombieType, number>;
  objectiveCollected: boolean;
  unlockedColors: UnlockedColors;
  status: GameStatus;
  activeSurvivorId: string;
  pendingFoundItem: Weapon | null;
  boardBackgroundImage?: string;
}
