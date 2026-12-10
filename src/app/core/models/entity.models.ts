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
  weaponRange?: 'MELEE' | 'RANGED';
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
  weaponRange?: Skill['weaponRange'],
): Skill => ({ id, name, description, tier, ...(weaponRange ? { weaponRange } : {}) });

export const SURVIVOR_SKILL_TREES: Record<string, SurvivorSkillTree> = {
  'survivor-1': {
    BLUE: [
      skill(
        'SPRINT',
        'Esprintar',
        'Una vez por turno puede avanzar dos zonas por una acción si la zona intermedia está despejada.',
        'BLUE',
      ),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('FREE_MOVE_ACTION', 'Movimiento gratuito', 'Un movimiento por turno no consume acciones.', 'ORANGE'),
      skill('PLUS_ONE_TO_HIT', 'Puntería', '+1 a la precisión de sus ataques.', 'ORANGE'),
    ],
    RED: [
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'RED'),
      skill('PLUS_ONE_DICE', 'Dado adicional', '+1 dado en combate.', 'RED'),
      skill('FREE_COMBAT_ACTION', 'Combate gratuito', 'Un ataque por turno no consume acción.', 'RED'),
    ],
  },
  'survivor-2': {
    BLUE: [
      skill('PLUS_ONE_TO_HIT', 'Puntería', '+1 a la precisión de sus ataques.', 'BLUE'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('PLUS_ONE_DICE', 'Dado adicional', '+1 dado en combate.', 'ORANGE'),
      skill('FREE_RANGED_ACTION', 'Disparo gratuito', 'Un ataque a distancia por turno no consume acción.', 'ORANGE'),
    ],
    RED: [
      skill('PLUS_ONE_DAMAGE', 'Daño adicional', '+1 al daño de sus armas.', 'RED'),
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'RED'),
      skill('PLUS_ONE_TO_HIT', 'Veteranía', '+1 a la precisión de sus ataques.', 'RED'),
    ],
  },
  'survivor-3': {
    BLUE: [
      skill('START_WITH_WEAPON', 'Hacha de Bombero', 'Empieza la misión con un hacha de bombero.', 'BLUE'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('PLUS_ONE_DAMAGE', 'Daño adicional', '+1 al daño de sus armas.', 'ORANGE'),
      skill('FREE_MELEE_ACTION', 'Emboscada', 'Un ataque cuerpo a cuerpo por turno no consume acción.', 'ORANGE'),
    ],
    RED: [
      skill('PLUS_ONE_DICE', 'Dado adicional', '+1 dado en combate.', 'RED'),
      skill('FREE_COMBAT_ACTION', 'Combate gratuito', 'Un ataque por turno no consume acción.', 'RED'),
      skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'RED'),
    ],
  },
  'survivor-4': {
    BLUE: [
      skill('FREE_SEARCH', 'Ojo Clínico', 'Su primera búsqueda del turno no consume acción.', 'BLUE'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('FREE_MOVE_ACTION', 'Movimiento gratuito', 'Un movimiento por turno no consume acciones.', 'ORANGE'),
      skill('PLUS_ONE_DICE', 'Dado adicional', '+1 dado en combate.', 'ORANGE'),
    ],
    RED: [
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'RED'),
      skill('FREE_SEARCH', 'Búsqueda gratuita', 'Su primera búsqueda del turno no consume acción.', 'RED'),
      skill('PLUS_ONE_DAMAGE', 'Daño adicional', '+1 al daño de sus armas.', 'RED'),
    ],
  },
  'survivor-5': {
    BLUE: [
      skill('PLUS_ONE_DICE', 'Gatillo Fácil', '+1 dado en ataques a distancia.', 'BLUE', 'RANGED'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('FREE_RANGED_ACTION', 'Disparo gratuito', 'Un ataque a distancia por turno no consume acción.', 'ORANGE'),
      skill('PLUS_ONE_TO_HIT', 'Puntería', '+1 a la precisión de sus ataques.', 'ORANGE'),
    ],
    RED: [
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'RED'),
      skill('PLUS_ONE_DICE', 'Dado adicional', '+1 dado en combate.', 'RED'),
      skill('PLUS_ONE_DAMAGE', 'Daño adicional', '+1 al daño de sus armas.', 'RED'),
    ],
  },
  'survivor-6': {
    BLUE: [
      skill('FREE_MELEE_ACTION', 'Emboscada', 'Un ataque cuerpo a cuerpo por turno no consume acción.', 'BLUE'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('SPRINT', 'Esprintar', 'Una vez por turno puede avanzar dos zonas por una acción si la zona intermedia está despejada.', 'ORANGE'),
      skill('PLUS_ONE_DAMAGE', 'Golpe Potente', '+1 al daño de sus armas.', 'ORANGE'),
    ],
    RED: [
      skill('FREE_COMBAT_ACTION', 'Combate gratuito', 'Un ataque por turno no consume acción.', 'RED'),
      skill('PLUS_ONE_DICE', 'Dado adicional', '+1 dado en combate.', 'RED'),
      skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'RED'),
    ],
  },
  'survivor-7': {
    BLUE: [
      skill('START_WITH_WEAPON', 'Escopeta Recortada / Machete', 'Empieza equipado con una escopeta recortada y un machete.', 'BLUE'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('PLUS_ONE_TO_HIT', 'Veteranía', '+1 a la precisión de sus ataques.', 'ORANGE'),
      skill('FREE_SEARCH', 'Rastreador', 'Su primera búsqueda del turno no consume acción.', 'ORANGE'),
    ],
    RED: [
      skill('PLUS_ONE_DAMAGE', 'Brutalidad', '+1 al daño de sus armas.', 'RED'),
      skill('FREE_RANGED_ACTION', 'Fuego de Cobertura', 'Un ataque a distancia por turno no consume acción.', 'RED'),
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'RED'),
    ],
  },
  'survivor-8': {
    BLUE: [
      skill('FREE_MOVE_ACTION', 'Paso Ligero', 'Un movimiento por turno no consume acciones.', 'BLUE'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('FREE_SEARCH', 'Infiltradora', 'Su primera búsqueda del turno no consume acción.', 'ORANGE'),
      skill('FREE_MELEE_ACTION', 'Estocada Gratuita', 'Un ataque cuerpo a cuerpo por turno no consume acción.', 'ORANGE'),
    ],
    RED: [
      skill('SPRINT', 'Esprintar', 'Una vez por turno puede avanzar dos zonas por una acción si la zona intermedia está despejada.', 'RED'),
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'RED'),
      skill('PLUS_ONE_DICE', 'Dado adicional', '+1 dado en combate.', 'RED'),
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
  hasEndedTurn?: boolean;
}

export interface SurvivorCatalogEntry {
  id: string;
  name: string;
  role: string;
  maxHp: number;
}

export const SURVIVOR_CATALOG: readonly SurvivorCatalogEntry[] = [
  { id: 'survivor-1', name: 'Alex', role: 'Exploradora Ágil', maxHp: 4 },
  { id: 'survivor-2', name: 'Elena', role: 'Tiradora de Élite', maxHp: 4 },
  { id: 'survivor-3', name: 'Marcus', role: 'Brawler / Tanque', maxHp: 4 },
  { id: 'survivor-4', name: 'Sofía', role: 'Saqueadora / Táctica', maxHp: 4 },
  { id: 'survivor-5', name: 'Dante', role: 'Pistolero Implacable', maxHp: 4 },
  { id: 'survivor-6', name: 'Valeria', role: 'Vanguardia / Asalto', maxHp: 4 },
  { id: 'survivor-7', name: 'Héctor', role: 'Superviviente Veterano', maxHp: 4 },
  { id: 'survivor-8', name: 'Nadia', role: 'Corredora de Sombras', maxHp: 4 },
];

export interface Zombie {
  id: string;
  type: ZombieType;
  zoneId: string;
  hp: number;
  isGameMaster?: boolean;
  linkedTrapId?: string;
  uniqueBossId?: string;
  bossDisplayName?: string;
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
