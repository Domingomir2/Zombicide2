export type WeaponCategory = 'MELEE' | 'RANGED' | 'THROWN' | 'UTILITY';
export type AmmoType = 'BULLETS' | 'SHELLS';
export type WeaponUtilityEffect =
  | 'EXTRA_SEARCH_CARD'
  | 'REROLL_BULLETS'
  | 'REROLL_SHELLS'
  | 'COMBINE_BOTTLE'
  | 'COMBINE_GASOLINE';

export interface Weapon {
  id: string;
  name: string;
  range: [number, number];
  dice: number;
  accuracy: number;
  damage: number;
  handsRequired: 1 | 2;
  isNoisy: boolean;
  canOpenDoors: boolean;
  category?: WeaponCategory;
  isPimpWeapon?: boolean;
  dualWieldable?: boolean;
  ignoreTargetPriority?: boolean;
  isConsumable?: boolean;
  isMolotov?: boolean;
  xpOnConsume?: number;
  ammoType?: AmmoType;
  utilityEffect?: WeaponUtilityEffect;
  specialRule?: string;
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

export {
  AXE,
  BASEBALL_BAT,
  CANNED_FOOD,
  CHAINSAW,
  CROWBAR,
  CROSSBOW,
  FIRE_AXE,
  FLASHLIGHT,
  GASOLINE,
  GLASS_BOTTLE,
  KATANA,
  KUKRI,
  MACHETE,
  MOLOTOV,
  PAN,
  PIMP_WEAPONS,
  PISTOL,
  PLENTY_OF_AMMO,
  RICE_BAG,
  RIFLE,
  REVOLVER,
  SHELLS,
  SHOTGUN,
  SHORT_SHOTGUN,
  SILENCED_PISTOL,
  SNIPER_RIFLE,
  SPECIAL_REWARD_WEAPONS,
  STANDARD_EQUIPMENT_CARDS,
  STANDARD_EQUIPMENT_DECK,
  SUBMACHINE_GUN,
  ULTRARED_MELEE,
  ULTRARED_RIFLE,
  ULTRARED_SHOTGUN,
  WATER,
  WEAPON_CATALOG,
} from './equipment.data';
