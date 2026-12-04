export interface Weapon {
  id: string;
  name: string;
  range: [number, number];
  dice: number;
  accuracy: number;
  damage: number;
  isNoisy: boolean;
  canOpenDoors: boolean;
  specialRule?: string;
}

export const PAN: Weapon = {
  id: 'pan',
  name: 'Sartén',
  range: [0, 0],
  dice: 1,
  accuracy: 4,
  damage: 1,
  isNoisy: false,
  canOpenDoors: false,
};

export const PISTOL: Weapon = {
  id: 'pistol',
  name: 'Pistola',
  range: [1, 2],
  dice: 1,
  accuracy: 4,
  damage: 1,
  isNoisy: true,
  canOpenDoors: false,
};

export const CROWBAR: Weapon = {
  id: 'crowbar',
  name: 'Palanca',
  range: [0, 0],
  dice: 1,
  accuracy: 3,
  damage: 1,
  isNoisy: false,
  canOpenDoors: true,
};

export const AXE: Weapon = {
  id: 'axe',
  name: 'Hacha',
  range: [0, 0],
  dice: 1,
  accuracy: 4,
  damage: 2,
  isNoisy: false,
  canOpenDoors: false,
};

export const FIRE_AXE: Weapon = {
  id: 'fire-axe',
  name: 'Hacha de Bombero',
  range: [0, 0],
  dice: 1,
  accuracy: 4,
  damage: 2,
  isNoisy: false,
  canOpenDoors: false,
};

export const MACHETE: Weapon = {
  id: 'machete',
  name: 'Machete',
  range: [0, 0],
  dice: 1,
  accuracy: 3,
  damage: 1,
  isNoisy: false,
  canOpenDoors: false,
};

export const SHOTGUN: Weapon = {
  id: 'shotgun',
  name: 'Escopeta',
  range: [1, 3],
  dice: 2,
  accuracy: 4,
  damage: 2,
  isNoisy: true,
  canOpenDoors: false,
};

export const SHORT_SHOTGUN: Weapon = {
  id: 'short-shotgun',
  name: 'Escopeta Recortada',
  range: [1, 2],
  dice: 2,
  accuracy: 4,
  damage: 2,
  isNoisy: true,
  canOpenDoors: false,
};

export const SPECIAL_REWARD_WEAPONS: readonly Weapon[] = [
  {
    id: 'molotov',
    name: 'Cóctel Molotov',
    range: [0, 1],
    dice: 0,
    accuracy: 6,
    damage: 0,
    isNoisy: true,
    canOpenDoors: false,
    specialRule: 'Elimina todos los zombis de la zona objetivo.',
  },
  {
    id: 'dragon_bile',
    name: 'Bilis de Dragón',
    range: [0, 0],
    dice: 0,
    accuracy: 6,
    damage: 0,
    isNoisy: false,
    canOpenDoors: false,
    specialRule: 'Se combina con una antorcha para iniciar un incendio.',
  },
  {
    id: 'ultrared_shotgun',
    name: 'Escopeta Ultrarroja',
    range: [0, 1],
    dice: 3,
    accuracy: 4,
    damage: 2,
    isNoisy: true,
    canOpenDoors: false,
  },
  {
    id: 'ultrared_sniper',
    name: 'Rifle de Francotirador Ultrarrojo',
    range: [1, 3],
    dice: 1,
    accuracy: 2,
    damage: 2,
    isNoisy: true,
    canOpenDoors: false,
  },
  {
    id: 'ultrared_melee',
    name: 'Motosierra / Katana Doble',
    range: [0, 0],
    dice: 5,
    accuracy: 4,
    damage: 2,
    isNoisy: true,
    canOpenDoors: false,
  },
];

export const WEAPON_CATALOG: readonly Weapon[] = [
  PAN,
  PISTOL,
  CROWBAR,
  AXE,
  FIRE_AXE,
  MACHETE,
  SHOTGUN,
  SHORT_SHOTGUN,
  ...SPECIAL_REWARD_WEAPONS,
];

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
