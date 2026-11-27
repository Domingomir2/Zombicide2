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
