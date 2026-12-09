export type ZoneType = 'STREET' | 'BUILDING' | 'EXIT' | 'VOID';
export type TacticalColor = 'RED' | 'BLUE' | 'GREEN';

export interface ZoneObjectiveConfig {
  label: string;
  icon?: string;
  color: TacticalColor;
  xpReward: number;
  rewardWeaponId?: string;
  countsTowardVictory: boolean;
  emitsNoiseEachTurn?: boolean;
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
