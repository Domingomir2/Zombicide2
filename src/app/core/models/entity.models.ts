import type { Weapon } from './card.models';
import type { ZombieType } from './game.models';

export interface Survivor {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  xp: number;
  actionsLeft: number;
  zoneId: string;
  equipped: [Weapon | null, Weapon | null];
  backpack: (Weapon | null)[];
  hasSearchedThisTurn: boolean;
}

export interface Zombie {
  id: string;
  type: ZombieType;
  zoneId: string;
  hp: number;
}

export interface ZombieStats {
  type: ZombieType;
  name: string;
  maxHp: number;
  actionsPerTurn: number;
  minDamageRequired: number;
  xpReward: number;
  description: string;
}

export const ZOMBIE_CATALOG: Record<ZombieType, ZombieStats> = {
  WALKER: {
    type: 'WALKER',
    name: 'Caminante',
    maxHp: 1,
    actionsPerTurn: 1,
    minDamageRequired: 1,
    xpReward: 1,
    description: 'Zombi estándar lento.',
  },
  RUNNER: {
    type: 'RUNNER',
    name: 'Corredor',
    maxHp: 1,
    actionsPerTurn: 2,
    minDamageRequired: 1,
    xpReward: 1,
    description: 'Se activa dos veces por turno.',
  },
  FATTY: {
    type: 'FATTY',
    name: 'Gordo',
    maxHp: 2,
    actionsPerTurn: 1,
    minDamageRequired: 2,
    xpReward: 1,
    description: 'Requiere armas de daño 2 o superior.',
  },
  ABOMINATION: {
    type: 'ABOMINATION',
    name: 'Abominación',
    maxHp: 3,
    actionsPerTurn: 1,
    minDamageRequired: 3,
    xpReward: 5,
    description: 'Monstruo imparable. Requiere daño 3 o Molotov.',
  },
};
