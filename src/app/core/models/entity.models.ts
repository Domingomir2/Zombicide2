import type { Weapon } from './card.models';
import type { DangerLevel, ZombieType } from './game.models';

export type SkillId =
  | 'START_WITH_WEAPON'
  | 'FREE_SEARCH'
  | 'PLUS_ONE_ACTION'
  | 'PLUS_ONE_DICE'
  | 'PLUS_ONE_TO_HIT'
  | 'PLUS_ONE_DAMAGE'
  | 'FREE_COMBAT_ACTION'
  | 'FREE_MELEE_ACTION'
  | 'FREE_RANGED_ACTION'
  | 'FREE_MOVE_ACTION'
  | 'SPRINT'
  | 'LUCKY_REROLL';

export type FreeAttackBonus = 'freeCombatUsed' | 'freeMeleeUsed' | 'freeRangedUsed';

export interface SurvivorTurnBonuses {
  freeSearchUsed: boolean;
  freeCombatUsed: boolean;
  freeMeleeUsed: boolean;
  freeRangedUsed: boolean;
  freeMoveUsed: boolean;
  sprintUsed: boolean;
}

export interface SurvivorMatchStats {
  zombiesKilled: number;
  walkersKilled: number;
  runnersKilled: number;
  fattiesKilled: number;
  abominationsKilled: number;
  xpEarned: number;
  turnsSurvived: number;
  damageTaken: number;
}

export interface Skill {
  id: SkillId;
  name: string;
  description: string;
  tier: DangerLevel;
}

export interface SurvivorSkillTree {
  BLUE: Skill[];
  YELLOW: Skill[];
  ORANGE: Skill[];
  RED: Skill[];
}

const skill = (
  id: SkillId,
  name: string,
  description: string,
  tier: DangerLevel,
): Skill => ({ id, name, description, tier });

export const SURVIVOR_SKILL_TREES: Record<string, SurvivorSkillTree> = {
  'survivor-1': {
    BLUE: [skill('PLUS_ONE_TO_HIT', 'Tiradora', '+1 a la precisión de sus ataques.', 'BLUE')],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('PLUS_ONE_DICE', 'Dado adicional', '+1 dado en combate.', 'ORANGE'),
      skill('FREE_MELEE_ACTION', 'Combate cuerpo a cuerpo gratuito', 'Un ataque cuerpo a cuerpo por turno no consume acción.', 'ORANGE'),
    ],
    RED: [
      skill('PLUS_ONE_DAMAGE', 'Daño adicional', '+1 al daño de sus armas.', 'RED'),
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'RED'),
      skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'RED'),
    ],
  },
  'survivor-2': {
    BLUE: [skill('FREE_SEARCH', 'Ojo clínico', 'Su búsqueda de cada turno no consume acción.', 'BLUE')],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('SPRINT', 'Esprintar', 'Una vez por turno puede avanzar dos zonas por una acción si la zona intermedia está despejada.', 'ORANGE'),
      skill('FREE_RANGED_ACTION', 'Ataque a distancia gratuito', 'Un ataque a distancia por turno no consume acción.', 'ORANGE'),
    ],
    RED: [
      skill('PLUS_ONE_DICE', 'Dado adicional', '+1 dado en combate.', 'RED'),
      skill('FREE_COMBAT_ACTION', 'Combate gratuito', 'Un ataque por turno no consume acción.', 'RED'),
      skill('FREE_MOVE_ACTION', 'Movimiento gratuito', 'Un movimiento por turno no consume acciones.', 'RED'),
    ],
  },
};

export interface Survivor {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  xp: number;
  actionsLeft: number;
  maxActions: number;
  zoneId: string;
  equipped: [Weapon | null, Weapon | null];
  backpack: (Weapon | null)[];
  hasSearchedThisTurn: boolean;
  skillTree: SurvivorSkillTree;
  unlockedSkills: Skill[];
  pendingLevelUpTier: DangerLevel | null;
  turnBonuses: SurvivorTurnBonuses;
  stats: SurvivorMatchStats;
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
