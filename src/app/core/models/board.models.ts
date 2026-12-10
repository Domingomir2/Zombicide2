export type ZoneType = 'STREET' | 'BUILDING' | 'EXIT' | 'VOID';
export type TacticalColor = 'RED' | 'BLUE' | 'GREEN';
export type TrapMechanismType =
  | 'DISCARD_OR_WOUND'
  | 'ALLY_ACTIONS_RESCUE'
  | 'SELF_ROLL_LOCKS'
  | 'ZONE_ACTIONS_RISK'
  | 'ZONE_ROLL_KEY_RISK'
  | 'KILL_LINKED_FATTY';

export interface NoteTrapConfig {
  mechanism: TrapMechanismType;
  targetCount: number;
  successRollMin?: number;
  woundOnRollOne?: boolean;
  blocksMovement?: boolean;
  blocksAllActions?: boolean;
}

export interface ActiveTrapChallenge {
  id: string;
  noteId: string;
  title: string;
  description: string;
  zoneId: string;
  victimSurvivorId: string;
  config: NoteTrapConfig;
  progress: number;
  linkedZombieId?: string;
  isSolved: boolean;
}

export interface ZoneObjectiveConfig {
  label: string;
  icon?: string;
  color: TacticalColor;
  xpReward: number;
  rewardWeaponId?: string;
  countsTowardVictory: boolean;
  emitsNoiseEachTurn?: boolean;
  remoteNoiseTokensToPlace?: number;
  spawnsUniqueBossId?: string;
  spawnsUniqueBossName?: string;
  grantsKeyItemId?: string;
  grantsKeyItemName?: string;
  isFixedStation?: boolean;
  requiredKeyItemIdToActivate?: string;
  triggersNoteNumberOnZombie?: number;
  choices?: [ObjectiveChoiceOption, ObjectiveChoiceOption];
}

export interface ObjectiveChoiceOption {
  label: string;
  actionType: 'KEEP_KEY_ITEM' | 'STUN_BOSS_3_TURNS' | 'UNLOCK_EXIT';
}

export interface DroppedKeyItem {
  itemId: string;
  itemName: string;
  zoneId: string;
}

export interface Zone {
  id: string;
  x: number;
  y: number;
  type: ZoneType;
  noteNumber?: number;
  roomGroupId?: string;
  noiseTokens: number;
  hasObjective: boolean;
  objectiveConfig?: ZoneObjectiveConfig;
  objectiveColor?: TacticalColor;
  randomizeObjectiveColor?: boolean;
  isSpawnZone: boolean;
  spawnColor?: TacticalColor;
  switchColor?: Exclude<TacticalColor, 'RED'>;
  switchActivated?: boolean;
  spawnOrder?: number;
  hasSearchChest?: boolean;
  isChestSearched?: boolean;
  isRevealed?: boolean;
  hasSpawned?: boolean;
  connections: {
    targetZoneId: string;
    hasDoor: boolean;
    isDoorOpen: boolean;
    doorColor?: TacticalColor;
  }[];
}
