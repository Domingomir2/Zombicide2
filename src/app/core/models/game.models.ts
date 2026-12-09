import type { Weapon } from './card.models';
import type { Zone } from './board.models';
import type { Survivor, Zombie } from './entity.models';

export type DangerLevel = 'BLUE' | 'YELLOW' | 'ORANGE' | 'RED';
export type ZombieType = 'WALKER' | 'RUNNER' | 'FATTY' | 'ABOMINATION';
export type GamePhase = 'PLAYERS' | 'ZOMBIES' | 'FINAL';
export type GameStatus = 'START' | 'PLAYING' | 'VICTORY' | 'DEFEAT';
export type UnlockedColors = { BLUE: boolean; GREEN: boolean };

export interface MissionVictoryRules {
  collectAllObjectives: boolean;
  activateAllSwitches?: boolean;
  requireAllSurvivorsAtExit: boolean;
  randomizeBlueAndGreenObjectives?: boolean;
}

export const DEFAULT_MISSION_VICTORY_RULES: MissionVictoryRules = {
  collectAllObjectives: true,
  activateAllSwitches: false,
  requireAllSurvivorsAtExit: true,
  randomizeBlueAndGreenObjectives: false,
};

export interface Mission {
  id: string;
  name: string;
  description: string;
  story?: string;
  objective: string;
  difficulty: DangerLevel;
  boardBackgroundImage?: string;
  survivorCount?: number;
  zones?: Zone[];
  startingZoneId?: string;
  initialSurvivorPositions?: string[];
  victoryRules?: MissionVictoryRules;
}

export interface MissionMeta {
  id: string;
  name: string;
  description: string;
  story?: string;
  survivorCount: number;
  victoryRules?: MissionVictoryRules;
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
  discardPile?: Weapon[];
  combatLog: string[];
  combatLogEntries: CombatLogEntry[];
  actionDescription: string;
  zombieStock: Record<ZombieType, number>;
  objectiveCollected: boolean;
  unlockedColors: UnlockedColors;
  missionMeta: MissionMeta | null;
  defeatReason?: string;
  status: GameStatus;
  activeSurvivorId: string;
  turnOrder?: string[];
  pendingFoundItem: Weapon | null;
  pendingFoundChoices?: Weapon[];
  boardBackgroundImage?: string;
}
