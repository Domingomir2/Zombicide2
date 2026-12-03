export type ZoneType = 'STREET' | 'BUILDING' | 'EXIT';

export interface Zone {
  id: string;
  x: number;
  y: number;
  type: ZoneType;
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
