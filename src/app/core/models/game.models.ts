import type { Weapon } from './card.models';
import type { TacticalColor, Zone } from './board.models';
import type { Survivor, Zombie } from './entity.models';

export type VehicleType = 'POLICE_CAR' | 'PIMP_MOBILE';

export interface Vehicle {
  id: string;
  type: VehicleType;
  name: string;
  zoneId: string;
  driverSurvivorId: string | null;
  passengerSurvivorIds: string[];
  hasBeenSearched?: boolean;
}

export type DangerLevel = 'BLUE' | 'YELLOW' | 'ORANGE' | 'RED';
export type ZombieType = 'WALKER' | 'RUNNER' | 'FATTY' | 'ABOMINATION';
export type GamePhase = 'PLAYERS' | 'ZOMBIES' | 'FINAL';
export type GameStatus = 'START' | 'PLAYING' | 'VICTORY' | 'DEFEAT';
export type UnlockedColors = { BLUE: boolean; GREEN: boolean };
export type NoteTriggerType =
  | 'ON_ZONE_INTERACT'
  | 'ON_ALL_OBJECTIVES_COLLECTED'
  | 'ON_COLOR_UNLOCKED';
export type NoteEffectType =
  | 'UNLOCK_EXIT'
  | 'UNLOCK_COLOR_BLUE'
  | 'UNLOCK_COLOR_GREEN'
  | 'SPAWN_ABOMINATION'
  | 'SPAWN_HORDE';

export interface MissionNote {
  id: string;
  noteNumber: number;
  title: string;
  storyText: string;
  noteImage?: string;
  triggerType: NoteTriggerType;
  targetZoneId?: string;
  triggerColor?: Exclude<TacticalColor, 'RED'>;
  effects: NoteEffectType[];
  isTriggered?: boolean;
}

export interface ActiveMissionNote extends MissionNote {
  activatedEffectMessages?: string[];
}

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
  exitStartsLocked?: boolean;
  notes?: MissionNote[];
  initialVehicles?: Vehicle[];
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
  isExitUnlocked: boolean;
  notes: MissionNote[];
  activeNoteModal: ActiveMissionNote | null;
  pendingNoteModals?: ActiveMissionNote[];
  pendingFoundItem: Weapon | null;
  pendingFoundChoices?: Weapon[];
  boardBackgroundImage?: string;
  vehicles: Vehicle[];
}
