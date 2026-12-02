export interface Weapon {
  id: string;
  name: string;
  range: [number, number];
  dice: number;
  accuracy: number;
  damage: number;
  isNoisy: boolean;
  canOpenDoors: boolean;
}

export interface CombatResult {
  roll: number[];
  initialRoll: number[];
  reroll: { failed: number[]; results: number[] } | null;
  hits: number;
  targetId: string | null;
  targetName: string;
  targetNames: string[];
  killedTargets: string[];
  damageDealt: number;
  killed: boolean;
}
