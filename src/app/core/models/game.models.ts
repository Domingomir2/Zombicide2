import type { Weapon } from './card.models';

export type DangerLevel = 'BLUE' | 'YELLOW' | 'ORANGE' | 'RED';
export type ZombieType = 'WALKER' | 'RUNNER' | 'FATTY' | 'ABOMINATION';
export type GamePhase = 'PLAYERS' | 'ZOMBIES' | 'FINAL';
export type GameStatus = 'START' | 'PLAYING' | 'VICTORY' | 'DEFEAT';

export interface Mission {
  id: string;
  name: string;
  description: string;
  objective: string;
  difficulty: DangerLevel;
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
