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
  | 'LUCKY_REROLL'
  | 'HALLOWEEN_HUNTER'
  | 'SLAYER_MELEE_ABOM'
  | 'FINAL_TWIST'
  | 'SHOVE'
  | 'SUPER_STRENGTH'
  | 'CHARGE'
  | 'IS_THAT_ALL_YOU_VE_GOT'
  | 'BAT_FORM'
  | 'REGENERATION'
  | 'LOW_PROFILE'
  | 'TAUNT'
  | 'NOISE_MASTER'
  | 'SLIPPERY'
  | 'BLOODLUST_MELEE'
  | 'TOTALLY_BAKED'
  | 'HOARD'
  | 'POINT_BLANK'
  | 'PLUS_ONE_DICE_MELEE'
  | 'PLUS_ONE_DICE_RANGED'
  | 'PLUS_ONE_TO_HIT_MELEE'
  | 'NOT_UP_THE_STAIRS'
  | 'SMELL_MY_FINGER'
  | 'SNIPER'
  | 'HIT_AND_RUN'
  | 'HIDE_AND_SEEK'
  | 'TOUGH'
  | 'INTO_THE_BEYOND'
  | 'MEDIC'
  | 'BORN_LEADER'
  | 'LIFESAVER';

export type SurvivorPackId = 'STANDARD' | 'HALLOWEEN' | (string & {});

export type FreeAttackBonus =
  | 'freeCombatUsed'
  | 'freeMeleeUsed'
  | 'freeRangedUsed'
  | 'bloodlustAttackUsed';

export interface SurvivorTurnBonuses {
  freeSearchUsed: boolean;
  freeCombatUsed: boolean;
  freeMeleeUsed: boolean;
  freeRangedUsed: boolean;
  freeMoveUsed: boolean;
  sprintUsed: boolean;
  batFormUsed: boolean;
  chargeUsed: boolean;
  bloodlustUsed: boolean;
  bloodlustAttackUsed: boolean;
  freeNoiseShiftUsed: boolean;
  slayerMeleeAbomUsed: boolean;
  totallyBakedRolled: boolean;
  totallyBakedFreeActionAvailable: boolean;
  totallyBakedFreeActionUsed: boolean;
  notUpTheStairsMoveUsed: boolean;
  hitAndRunMoveAvailable: boolean;
  medicUsed: boolean;
  bornLeaderUsed: boolean;
  ghostActionUsed: boolean;
  lifesaverUsed: boolean;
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

const halloweenHunter = skill(
  'HALLOWEEN_HUNTER',
  'Cazador de Halloween',
  '+1 dado en ataques dirigidos a una zona con una Abominación.',
  'BLUE',
);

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
  'halloween-1': {
    BLUE: [skill('SLAYER_MELEE_ABOM', 'Cazavampiros', '+1 daño cuerpo a cuerpo una vez por turno contra una Abominación.', 'BLUE')],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('PLUS_ONE_DICE_MELEE', 'Dado cuerpo a cuerpo', '+1 dado en combate cuerpo a cuerpo.', 'ORANGE', 'MELEE'),
      skill('FREE_MELEE_ACTION', 'Emboscada', 'Un ataque cuerpo a cuerpo por turno no consume acción.', 'ORANGE'),
    ],
    RED: [
      skill('PLUS_ONE_DAMAGE', 'Daño adicional', '+1 al daño de sus armas.', 'RED'),
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'RED'),
      skill('PLUS_ONE_TO_HIT_MELEE', 'Puntería cuerpo a cuerpo', '+1 a la precisión en ataques cuerpo a cuerpo.', 'RED', 'MELEE'),
    ],
  },
  'halloween-2': {
    BLUE: [skill('FINAL_TWIST', 'Giro final', 'Una vez por partida, protege su zona durante la siguiente Fase de Zombis.', 'BLUE')],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('SHOVE', 'Empujón', 'Empuja los zombis de su zona a una zona adyacente abierta.', 'ORANGE'),
      skill('PLUS_ONE_DICE_MELEE', 'Dado cuerpo a cuerpo', '+1 dado en combate cuerpo a cuerpo.', 'ORANGE', 'MELEE'),
    ],
    RED: [
      skill('SUPER_STRENGTH', 'Superfuerza', 'El daño de sus armas cuerpo a cuerpo es como mínimo 2.', 'RED'),
      skill('CHARGE', 'Acometida', 'Una vez por turno puede moverse gratis a una zona con zombis.', 'RED'),
      skill('IS_THAT_ALL_YOU_VE_GOT', '¿Eso es todo?', 'Descarta una carta para cancelar una herida recibida.', 'RED'),
    ],
  },
  'halloween-3': {
    BLUE: [skill('SHOVE', 'Empujón', 'Empuja los zombis de su zona a una zona adyacente abierta.', 'BLUE')],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('CHARGE', 'Acometida', 'Una vez por turno puede moverse gratis a una zona con zombis.', 'ORANGE'),
      skill('REGENERATION', 'Regeneración', 'Recupera 1 PV al final de cada ronda si sigue vivo.', 'ORANGE'),
    ],
    RED: [
      skill('PLUS_ONE_TO_HIT_MELEE', 'Puntería cuerpo a cuerpo', '+1 a la precisión en ataques cuerpo a cuerpo.', 'RED', 'MELEE'),
      skill('LOW_PROFILE', 'Pasar desapercibido', 'Ignora el fuego amigo.', 'RED'),
      skill('TAUNT', 'Provocación', 'Atrae zombis de zonas adyacentes con línea de visión.', 'RED'),
    ],
  },
  'halloween-4': {
    BLUE: [skill('NOISE_MASTER', 'Maestro del ruido', 'Tres acciones gratuitas de ruido y desplaza una ficha de ruido una zona por turno.', 'BLUE')],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('TAUNT', 'Provocación', 'Atrae zombis de zonas adyacentes con línea de visión.', 'ORANGE'),
      skill('SLIPPERY', 'Escurridizo', 'No paga el coste extra de escape por zombis.', 'ORANGE'),
    ],
    RED: [
      skill('CHARGE', 'Acometida', 'Una vez por turno puede moverse gratis a una zona con zombis.', 'RED'),
      skill('PLUS_ONE_DICE_MELEE', 'Dado cuerpo a cuerpo', '+1 dado en combate cuerpo a cuerpo.', 'RED', 'MELEE'),
      skill('BLOODLUST_MELEE', 'Sed de sangre', 'Una vez por turno, muévete hasta dos zonas hacia zombis y ataca gratis cuerpo a cuerpo.', 'RED'),
    ],
  },
  'halloween-5': {
    BLUE: [skill('TOTALLY_BAKED', 'Fumado perdido', 'Al iniciar el turno tira 1d6: con 1 debe buscar primero si puede; con 5+ gana una acción gratuita.', 'BLUE')],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'ORANGE'),
      skill('SLIPPERY', 'Escurridizo', 'No paga el coste extra de escape por zombis.', 'ORANGE'),
    ],
    RED: [
      skill('HOARD', 'Horda', '+1 hueco de mochila.', 'RED'),
      skill('PLUS_ONE_DICE_RANGED', 'Dado a distancia', '+1 dado en combate a distancia.', 'RED', 'RANGED'),
      skill('POINT_BLANK', 'A quemarropa', 'Puede disparar a rango 0 e ignorar la prioridad de blancos.', 'RED'),
    ],
  },
  'halloween-6': {
    BLUE: [
      skill('NOT_UP_THE_STAIRS', '¡Por las escaleras no!', 'Un movimiento gratuito por turno sin entrar en edificios; una vez por partida sobrevive a daño letal y se desplaza.', 'BLUE'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('SLIPPERY', 'Escurridiza', 'No paga el coste extra de escape por zombis.', 'ORANGE'),
      skill('PLUS_ONE_DICE_MELEE', 'Dado cuerpo a cuerpo', '+1 dado en combate cuerpo a cuerpo.', 'ORANGE', 'MELEE'),
    ],
    RED: [
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'RED'),
      skill('BLOODLUST_MELEE', 'Sed de sangre', 'Una vez por turno, muévete hasta dos zonas hacia zombis y ataca gratis cuerpo a cuerpo.', 'RED'),
      skill('FREE_MOVE_ACTION', 'Movimiento gratuito', 'Un movimiento por turno no consume acciones.', 'RED'),
    ],
  },
  'halloween-7': {
    BLUE: [
      skill('SMELL_MY_FINGER', '¡Huele mi dedo!', 'Una vez por partida, gasta una acción para aturdir una Abominación de su zona lógica durante una Fase de Zombis.', 'BLUE'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('POINT_BLANK', 'A quemarropa', 'Puede disparar a rango 0 e ignorar la prioridad de blancos.', 'ORANGE'),
      skill('LOW_PROFILE', 'Pasar desapercibido', 'Ignora el fuego amigo.', 'ORANGE'),
    ],
    RED: [
      skill('SNIPER', 'Francotirador', 'Elige libremente el zombi objetivo de ataques a distancia.', 'RED'),
      skill('PLUS_ONE_DICE_RANGED', 'Dado a distancia', '+1 dado en combate a distancia.', 'RED', 'RANGED'),
      skill('HIT_AND_RUN', 'Ataque y retirada', 'Obtiene un movimiento gratuito tras eliminar zombis con un ataque.', 'RED'),
    ],
  },
  'halloween-8': {
    BLUE: [
      skill('HIDE_AND_SEEK', 'Al escondite', 'Al terminar su turno puede esconderse en un edificio sin zombis ni ruido.', 'BLUE'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('LOW_PROFILE', 'Pasar desapercibida', 'Ignora el fuego amigo.', 'ORANGE'),
      skill('PLUS_ONE_DICE_RANGED', 'Dado a distancia', '+1 dado en combate a distancia.', 'ORANGE', 'RANGED'),
    ],
    RED: [
      skill('TOUGH', 'Dura', 'Ignora la primera herida recibida en cada Fase de Zombis.', 'RED'),
      skill('POINT_BLANK', 'A quemarropa', 'Puede disparar a rango 0 e ignorar la prioridad de blancos.', 'RED'),
      skill('IS_THAT_ALL_YOU_VE_GOT', '¿Eso es todo?', 'Descarta una carta para cancelar una herida recibida.', 'RED'),
    ],
  },
  'halloween-9': {
    BLUE: [
      skill('INTO_THE_BEYOND', 'Hacia el más allá', 'Al caer a 0 PV se convierte en Fantasma: 3 acciones, inmune a zombis y puede otorgar una acción gratuita por turno.', 'BLUE'),
    ],
    YELLOW: [skill('PLUS_ONE_ACTION', 'Acción adicional', '+1 acción por turno.', 'YELLOW')],
    ORANGE: [
      skill('MEDIC', 'Médico', 'Una vez por turno cura 1 PV a un superviviente en su zona.', 'ORANGE'),
      skill('LOW_PROFILE', 'Pasar desapercibida', 'Ignora el fuego amigo.', 'ORANGE'),
    ],
    RED: [
      skill('BORN_LEADER', 'Líder nata', 'Una vez por turno otorga una acción gratuita a otro superviviente.', 'RED'),
      skill('LIFESAVER', 'Socorrista', 'Movimiento gratuito hacia una zona con zombis, llevando aliados cercanos.', 'RED'),
      skill('LUCKY_REROLL', 'Suerte', 'Puede repetir los dados fallidos en cada ataque.', 'RED'),
    ],
  },
};

export interface Survivor {
  id: string;
  name: string;
  roleTitle?: string;
  story?: string;
  avatarImage?: string;
  startingWeaponId?: string;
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
  packId?: SurvivorPackId;
  passiveTraits?: Skill[];
  finalTwistUsedThisMatch?: boolean;
  finalTwistShieldActive?: boolean;
  forcedFirstActionSearch?: boolean;
  freeNoiseActionsLeft?: number;
  bloodlustAttackPending?: boolean;
  notUpTheStairsSaveUsed?: boolean;
  smellMyFingerUsedThisMatch?: boolean;
  isHidden?: boolean;
  isGhost?: boolean;
  toughWoundPreventedThisPhase?: boolean;
}

export interface SurvivorCatalogEntry {
  id: string;
  name: string;
  role: string;
  roleTitle?: string;
  story?: string;
  avatarImage?: string;
  startingWeaponId?: string;
  maxHp: number;
  packId: SurvivorPackId;
  passiveTraits?: Skill[];
  skillTree?: SurvivorSkillTree;
  isCustom?: boolean;
}

export const SURVIVOR_CATALOG: readonly SurvivorCatalogEntry[] = [
  { id: 'survivor-1', name: 'Alex', role: 'Exploradora Ágil', maxHp: 4, packId: 'STANDARD' },
  { id: 'survivor-2', name: 'Elena', role: 'Tiradora de Élite', maxHp: 4, packId: 'STANDARD' },
  { id: 'survivor-3', name: 'Marcus', role: 'Brawler / Tanque', maxHp: 4, packId: 'STANDARD' },
  { id: 'survivor-4', name: 'Sofía', role: 'Saqueadora / Táctica', maxHp: 4, packId: 'STANDARD' },
  { id: 'survivor-5', name: 'Dante', role: 'Pistolero Implacable', maxHp: 4, packId: 'STANDARD' },
  { id: 'survivor-6', name: 'Valeria', role: 'Vanguardia / Asalto', maxHp: 4, packId: 'STANDARD' },
  { id: 'survivor-7', name: 'Héctor', role: 'Superviviente Veterano', maxHp: 4, packId: 'STANDARD' },
  { id: 'survivor-8', name: 'Nadia', role: 'Corredora de Sombras', maxHp: 4, packId: 'STANDARD' },
  { id: 'halloween-1', name: 'Cazavampiros', role: 'Cazadora de Abominaciones', maxHp: 3, packId: 'HALLOWEEN', passiveTraits: [halloweenHunter] },
  { id: 'halloween-2', name: 'Crop-Top Ray', role: 'Superviviente Resiliente', maxHp: 3, packId: 'HALLOWEEN', passiveTraits: [halloweenHunter] },
  { id: 'halloween-3', name: 'Dueño del Hotel', role: 'Depredador Nocturno', maxHp: 3, packId: 'HALLOWEEN', passiveTraits: [halloweenHunter, skill('BAT_FORM', 'Forma de murciélago', 'Una vez por turno, movimiento gratuito de hasta dos zonas ignorando zombis.', 'BLUE')] },
  { id: 'halloween-4', name: 'Charlatán del Cine', role: 'Señuelo Táctico', maxHp: 3, packId: 'HALLOWEEN', passiveTraits: [halloweenHunter] },
  { id: 'halloween-5', name: 'El Zampabollos', role: 'Saqueador Imparable', maxHp: 3, packId: 'HALLOWEEN', passiveTraits: [halloweenHunter] },
  { id: 'halloween-6', name: 'Reina del Grito', role: 'Escapista Implacable', maxHp: 3, packId: 'HALLOWEEN', passiveTraits: [halloweenHunter] },
  { id: 'halloween-7', name: 'Agente «Especial»', role: 'Tirador de Élite', maxHp: 3, packId: 'HALLOWEEN', passiveTraits: [halloweenHunter] },
  { id: 'halloween-8', name: 'La Novia', role: 'Infiltrada Resistente', maxHp: 3, packId: 'HALLOWEEN', passiveTraits: [halloweenHunter] },
  { id: 'halloween-9', name: 'La Médium', role: 'Guía del Más Allá', maxHp: 3, packId: 'HALLOWEEN', passiveTraits: [halloweenHunter] },
];

const allTreeSkills = Object.values(SURVIVOR_SKILL_TREES).flatMap((tree) => [
  ...tree.BLUE,
  ...tree.YELLOW,
  ...tree.ORANGE,
  ...tree.RED,
]);

export const SKILL_CATALOG: readonly Skill[] = [
  ...new Map(
    [
      ...allTreeSkills,
      ...SURVIVOR_CATALOG.flatMap((survivor) => survivor.passiveTraits ?? []),
    ].map((candidate) => [candidate.id, candidate]),
  ).values(),
].sort((a, b) => a.tier.localeCompare(b.tier) || a.name.localeCompare(b.name));

export const SKILL_TIER_CATALOG: readonly Skill[] = [
  ...new Map(
    allTreeSkills.map((candidate) => [`${candidate.id}:${candidate.tier}`, candidate]),
  ).values(),
].sort((a, b) => a.tier.localeCompare(b.tier) || a.name.localeCompare(b.name));

export interface Zombie {
  id: string;
  type: ZombieType;
  catalogId?: string;
  zoneId: string;
  hp: number;
  isGameMaster?: boolean;
  linkedTrapId?: string;
  uniqueBossId?: string;
  bossDisplayName?: string;
  stunnedTurnsRemaining?: number;
}

export type ZombieAbilityId =
  | 'TOXIC_SPLASH'
  | 'RANGED_IMMUNE'
  | 'ARMORED_RANGED'
  | 'IGNORE_WALLS_MOVEMENT'
  | 'LOW_TARGET_PRIORITY'
  | 'REGENERATE_ROUND_END'
  | 'MOLOTOV_RESISTANT';

export interface ZombieStats {
  id: string;
  type: ZombieType;
  name: string;
  maxHp: number;
  actionsPerTurn: number;
  minDamageRequired: number;
  xpReward: number;
  description: string;
  spawnWeight?: number;
  specialAbilities?: ZombieAbilityId[];
  avatarImage?: string;
  badgeColor?: string;
  isBuiltIn?: boolean;
}

export const ZOMBIE_CATALOG: Record<ZombieType, ZombieStats> = {
  WALKER: {
    id: 'WALKER',
    type: 'WALKER',
    name: 'Caminante',
    maxHp: 1,
    actionsPerTurn: 1,
    minDamageRequired: 1,
    xpReward: 1,
    description: 'Zombi estándar lento.',
    spawnWeight: 10,
    specialAbilities: [],
    badgeColor: '#d16a4e',
    isBuiltIn: true,
  },
  RUNNER: {
    id: 'RUNNER',
    type: 'RUNNER',
    name: 'Corredor',
    maxHp: 1,
    actionsPerTurn: 2,
    minDamageRequired: 1,
    xpReward: 1,
    description: 'Se activa dos veces por turno.',
    spawnWeight: 8,
    specialAbilities: [],
    badgeColor: '#d18d3e',
    isBuiltIn: true,
  },
  FATTY: {
    id: 'FATTY',
    type: 'FATTY',
    name: 'Gordo',
    maxHp: 2,
    actionsPerTurn: 1,
    minDamageRequired: 2,
    xpReward: 1,
    description: 'Requiere armas de daño 2 o superior.',
    spawnWeight: 6,
    specialAbilities: [],
    badgeColor: '#8c694d',
    isBuiltIn: true,
  },
  ABOMINATION: {
    id: 'ABOMINATION',
    type: 'ABOMINATION',
    name: 'Abominación',
    maxHp: 3,
    actionsPerTurn: 1,
    minDamageRequired: 3,
    xpReward: 5,
    description: 'Monstruo imparable. Requiere daño 3 o Molotov.',
    spawnWeight: 2,
    specialAbilities: [],
    badgeColor: '#873e3d',
    isBuiltIn: true,
  },
};
