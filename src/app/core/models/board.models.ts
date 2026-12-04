export type ZoneType = 'STREET' | 'BUILDING' | 'EXIT' | 'VOID';
export type TacticalColor = 'RED' | 'BLUE' | 'GREEN';

export interface Zone {
  id: string;
  x: number;
  y: number;
  type: ZoneType;
  roomGroupId?: string;
  noiseTokens: number;
  hasObjective: boolean;
  objectiveColor?: TacticalColor;
  randomizeObjectiveColor?: boolean;
  isSpawnZone: boolean;
  spawnColor?: TacticalColor;
  switchColor?: Exclude<TacticalColor, 'RED'>;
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
