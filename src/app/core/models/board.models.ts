export type ZoneType = 'STREET' | 'BUILDING' | 'EXIT' | 'VOID';

export interface Zone {
  id: string;
  x: number;
  y: number;
  type: ZoneType;
  roomGroupId?: string;
  noiseTokens: number;
  hasObjective: boolean;
  isSpawnZone: boolean;
  spawnOrder?: number;
  hasSearchChest?: boolean;
  isChestSearched?: boolean;
  isRevealed?: boolean;
  hasSpawned?: boolean;
  connections: {
    targetZoneId: string;
    hasDoor: boolean;
    isDoorOpen: boolean;
  }[];
}
