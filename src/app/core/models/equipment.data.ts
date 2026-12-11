import type { Weapon } from './card.models';

const createWeapon = (
  id: string,
  name: string,
  range: [number, number],
  dice: number,
  accuracy: number,
  damage: number,
  options: Partial<Weapon> = {},
): Weapon => ({
  id,
  name,
  range,
  dice,
  accuracy,
  damage,
  isNoisy: false,
  canOpenDoors: false,
  handsRequired: options.handsRequired ?? 1,
  ...options,
});

export const PAN = createWeapon('pan', 'Sartén', [0, 0], 1, 4, 1, {
  category: 'MELEE',
  handsRequired: 1,
  dualWieldable: true,
});
export const PISTOL = createWeapon('pistol', 'Pistola', [1, 2], 1, 4, 1, {
  category: 'RANGED',
  isNoisy: true,
  handsRequired: 1,
  dualWieldable: true,
  ammoType: 'BULLETS',
});
export const CROWBAR = createWeapon('crowbar', 'Palanca', [0, 0], 1, 3, 1, {
  category: 'MELEE',
  handsRequired: 1,
  canOpenDoors: true,
});
export const AXE = createWeapon('axe', 'Hacha', [0, 0], 1, 4, 2, {
  category: 'MELEE',
  handsRequired: 1,
});
export const FIRE_AXE = createWeapon('fire-axe', 'Hacha de Bombero', [0, 0], 1, 4, 2, {
  category: 'MELEE',
  handsRequired: 2,
  dualWieldable: false,
  canOpenDoors: true,
});
export const BASEBALL_BAT = createWeapon('baseball-bat', 'Bate de Béisbol', [0, 0], 2, 4, 1, {
  category: 'MELEE',
  handsRequired: 1,
  dualWieldable: true,
});
export const MACHETE = createWeapon('machete', 'Machete', [0, 0], 1, 3, 1, {
  category: 'MELEE',
  handsRequired: 1,
  dualWieldable: true,
});
export const KATANA = createWeapon('katana', 'Katana', [0, 0], 2, 4, 1, {
  category: 'MELEE',
  handsRequired: 1,
  dualWieldable: true,
});
export const KUKRI = createWeapon('kukri', 'Kukri', [0, 0], 2, 4, 1, {
  category: 'MELEE',
  handsRequired: 1,
  dualWieldable: true,
});
export const CHAINSAW = createWeapon('chainsaw', 'Motosierra', [0, 0], 4, 5, 2, {
  category: 'MELEE',
  handsRequired: 2,
  isNoisy: true,
  dualWieldable: false,
  canOpenDoors: true,
});
export const SILENCED_PISTOL = createWeapon('silenced-pistol', 'Pistola Silenciada', [1, 2], 1, 4, 1, {
  category: 'RANGED',
  handsRequired: 1,
  dualWieldable: true,
  ammoType: 'BULLETS',
});
export const REVOLVER = createWeapon('revolver', 'Revólver', [1, 2], 2, 4, 1, {
  category: 'RANGED',
  isNoisy: true,
  handsRequired: 1,
  dualWieldable: true,
  ammoType: 'BULLETS',
});
export const SUBMACHINE_GUN = createWeapon('submachine-gun', 'Subfusil', [1, 2], 3, 5, 1, {
  category: 'RANGED',
  isNoisy: true,
  handsRequired: 1,
  dualWieldable: true,
  ammoType: 'BULLETS',
});
export const SHOTGUN = createWeapon('shotgun', 'Escopeta', [1, 3], 2, 4, 2, {
  category: 'RANGED',
  isNoisy: true,
  handsRequired: 2,
  dualWieldable: false,
  ammoType: 'SHELLS',
});
export const SHORT_SHOTGUN = createWeapon('short-shotgun', 'Escopeta Recortada', [1, 2], 2, 4, 2, {
  category: 'RANGED',
  isNoisy: true,
  handsRequired: 1,
  dualWieldable: true,
  ammoType: 'SHELLS',
});
export const RIFLE = createWeapon('rifle', 'Rifle', [1, 3], 2, 4, 1, {
  category: 'RANGED',
  isNoisy: true,
  handsRequired: 2,
  dualWieldable: false,
  ammoType: 'BULLETS',
});
export const SNIPER_RIFLE = createWeapon('sniper-rifle', 'Rifle de Francotirador', [1, 3], 1, 3, 2, {
  category: 'RANGED',
  isNoisy: true,
  handsRequired: 2,
  dualWieldable: false,
  ignoreTargetPriority: true,
  ammoType: 'BULLETS',
});
export const CROSSBOW = createWeapon('crossbow', 'Ballesta', [1, 2], 1, 3, 2, {
  category: 'RANGED',
  handsRequired: 2,
  dualWieldable: false,
});

export const MOLOTOV = createWeapon('molotov', 'Cóctel Molotov', [0, 1], 0, 6, 0, {
  category: 'THROWN',
  isNoisy: true,
  isConsumable: true,
  isMolotov: true,
  specialRule: 'Elimina a los zombis de la zona y hiere a los supervivientes.',
});
export const GLASS_BOTTLE = createWeapon('glass-bottle', 'Botella de Cristal', [0, 0], 0, 6, 0, {
  category: 'UTILITY',
  utilityEffect: 'COMBINE_BOTTLE',
});
export const GASOLINE = createWeapon('gasoline', 'Gasolina', [0, 0], 0, 6, 0, {
  category: 'UTILITY',
  utilityEffect: 'COMBINE_GASOLINE',
});
export const WATER = createWeapon('water', 'Agua', [0, 0], 0, 6, 0, {
  category: 'UTILITY',
  isConsumable: true,
  xpOnConsume: 3,
});
export const CANNED_FOOD = createWeapon('canned-food', 'Comida Enlatada', [0, 0], 0, 6, 0, {
  category: 'UTILITY',
  isConsumable: true,
  xpOnConsume: 3,
});
export const RICE_BAG = createWeapon('rice-bag', 'Bolsa de Arroz', [0, 0], 0, 6, 0, {
  category: 'UTILITY',
  isConsumable: true,
  xpOnConsume: 3,
});
export const FLASHLIGHT = createWeapon('flashlight', 'Linterna', [0, 0], 0, 6, 0, {
  category: 'UTILITY',
  utilityEffect: 'EXTRA_SEARCH_CARD',
  specialRule: 'Roba dos cartas al buscar.',
});
export const PLENTY_OF_AMMO = createWeapon('plenty-of-ammo', 'Munición Abundante', [0, 0], 0, 6, 0, {
  category: 'UTILITY',
  ammoType: 'BULLETS',
  utilityEffect: 'REROLL_BULLETS',
  specialRule: 'Permite repetir una vez los fallos con armas de balas.',
});
export const SHELLS = createWeapon('shells', 'Cartuchos', [0, 0], 0, 6, 0, {
  category: 'UTILITY',
  ammoType: 'SHELLS',
  utilityEffect: 'REROLL_SHELLS',
  specialRule: 'Permite repetir una vez los fallos con armas de cartuchos.',
});

export const ULTRARED_SHOTGUN = createWeapon(
  'ultrared_shotgun',
  'Escopeta Ultrarroja',
  [0, 1],
  3,
  4,
  2,
  { category: 'RANGED', handsRequired: 2, dualWieldable: false, isNoisy: true, ammoType: 'SHELLS' },
);
export const ULTRARED_RIFLE = createWeapon(
  'ultrared_sniper',
  'Rifle de Francotirador Ultrarrojo',
  [1, 3],
  1,
  2,
  2,
  { category: 'RANGED', handsRequired: 2, dualWieldable: false, isNoisy: true, ignoreTargetPriority: true, ammoType: 'BULLETS' },
);
export const ULTRARED_MELEE = createWeapon(
  'ultrared_melee',
  'Motosierra / Katana Doble',
  [0, 0],
  5,
  4,
  2,
  { category: 'MELEE', handsRequired: 2, dualWieldable: false, isNoisy: true },
);

export const SPECIAL_REWARD_WEAPONS: readonly Weapon[] = [
  MOLOTOV,
  createWeapon('dragon_bile', 'Bilis de Dragón', [0, 0], 0, 6, 0, {
    category: 'UTILITY',
    isConsumable: true,
    specialRule: 'Recompensa especial de misión.',
  }),
  ULTRARED_SHOTGUN,
  ULTRARED_RIFLE,
  ULTRARED_MELEE,
];

export const PIMP_WEAPONS: readonly Weapon[] = [
  createWeapon('pimp_golden_ak47', 'AK-47 Dorado', [1, 3], 4, 4, 1, {
    category: 'RANGED',
    isNoisy: true,
    handsRequired: 2,
    dualWieldable: false,
    isPimpWeapon: true,
    ammoType: 'BULLETS',
  }),
  createWeapon('pimp_pas_gun', 'Pistola de Pa', [1, 3], 2, 3, 2, {
    category: 'RANGED',
    isNoisy: true,
    handsRequired: 2,
    dualWieldable: false,
    isPimpWeapon: true,
    ignoreTargetPriority: true,
    ammoType: 'BULLETS',
  }),
  createWeapon('pimp_mas_shotgun', 'Escopeta de Ma', [1, 2], 3, 4, 2, {
    category: 'RANGED',
    isNoisy: true,
    handsRequired: 2,
    dualWieldable: false,
    isPimpWeapon: true,
    ammoType: 'SHELLS',
  }),
  createWeapon('pimp_evil_twins', 'Gemelas Malvadas', [1, 2], 2, 4, 1, {
    category: 'RANGED',
    isNoisy: true,
    handsRequired: 1,
    isPimpWeapon: true,
    dualWieldable: true,
    ammoType: 'BULLETS',
  }),
  createWeapon('pimp_nicos_special', 'Especial de Nico', [1, 3], 2, 3, 2, {
    category: 'RANGED',
    isNoisy: true,
    handsRequired: 1,
    isPimpWeapon: true,
    ammoType: 'BULLETS',
  }),
  createWeapon('pimp_zantetsuken', 'Zantetsuken', [0, 0], 3, 3, 2, {
    category: 'MELEE',
    handsRequired: 1,
    isPimpWeapon: true,
    dualWieldable: true,
  }),
  createWeapon('pimp_nailbat', 'Bate con Clavos', [0, 0], 3, 4, 2, {
    category: 'MELEE',
    handsRequired: 1,
    isPimpWeapon: true,
    dualWieldable: true,
  }),
  createWeapon('pimp_concrete_saw', 'Sierra de Hormigón', [0, 0], 4, 4, 2, {
    category: 'MELEE',
    isNoisy: true,
    handsRequired: 2,
    dualWieldable: false,
    isPimpWeapon: true,
  }),
];

export const STANDARD_EQUIPMENT_CARDS: readonly { weapon: Weapon; quantity: number }[] = [
  { weapon: PAN, quantity: 2 },
  { weapon: CROWBAR, quantity: 2 },
  { weapon: BASEBALL_BAT, quantity: 2 },
  { weapon: MACHETE, quantity: 2 },
  { weapon: FIRE_AXE, quantity: 1 },
  { weapon: KATANA, quantity: 1 },
  { weapon: KUKRI, quantity: 1 },
  { weapon: CHAINSAW, quantity: 1 },
  { weapon: PISTOL, quantity: 2 },
  { weapon: SILENCED_PISTOL, quantity: 2 },
  { weapon: REVOLVER, quantity: 2 },
  { weapon: SUBMACHINE_GUN, quantity: 2 },
  { weapon: SHOTGUN, quantity: 2 },
  { weapon: SHORT_SHOTGUN, quantity: 2 },
  { weapon: RIFLE, quantity: 1 },
  { weapon: SNIPER_RIFLE, quantity: 1 },
  { weapon: CROSSBOW, quantity: 1 },
  { weapon: MOLOTOV, quantity: 2 },
  { weapon: GLASS_BOTTLE, quantity: 2 },
  { weapon: GASOLINE, quantity: 2 },
  { weapon: WATER, quantity: 3 },
  { weapon: CANNED_FOOD, quantity: 3 },
  { weapon: RICE_BAG, quantity: 2 },
  { weapon: FLASHLIGHT, quantity: 2 },
  { weapon: PLENTY_OF_AMMO, quantity: 2 },
  { weapon: SHELLS, quantity: 2 },
];

export const STANDARD_EQUIPMENT_DECK: readonly Weapon[] =
  STANDARD_EQUIPMENT_CARDS.flatMap(({ weapon, quantity }) =>
    Array.from({ length: quantity }, () => weapon),
  );

export const WEAPON_CATALOG: readonly Weapon[] = [
  ...new Map(
    [
      ...STANDARD_EQUIPMENT_CARDS.map(({ weapon }) => weapon),
      AXE,
      ...SPECIAL_REWARD_WEAPONS,
      ...PIMP_WEAPONS,
    ].map((weapon) => [weapon.id, weapon]),
  ).values(),
];
