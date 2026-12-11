import type { Weapon } from './card.models';

export type EquippedHands = [Weapon | null, Weapon | null];

export interface NormalizedHandInventory {
  equipped: EquippedHands;
  backpack: (Weapon | null)[];
}

export const weaponHandsRequired = (weapon: Weapon | null | undefined): 1 | 2 =>
  weapon?.handsRequired === 2 ? 2 : 1;

export const normalizeHandInventory = (
  equipped: readonly [Weapon | null, Weapon | null],
  backpack: readonly (Weapon | null)[],
): NormalizedHandInventory | null => {
  const twoHandIndex = equipped.findIndex((weapon) => weaponHandsRequired(weapon) === 2);
  if (twoHandIndex < 0) {
    return { equipped: [...equipped], backpack: [...backpack] };
  }

  const twoHandWeapon = equipped[twoHandIndex];
  if (!twoHandWeapon) return null;

  const normalizedBackpack = [...backpack];
  for (const [index, weapon] of equipped.entries()) {
    if (index === twoHandIndex || weapon === null) continue;
    const emptySlot = normalizedBackpack.findIndex((item) => item === null);
    if (emptySlot < 0) return null;
    normalizedBackpack[emptySlot] = weapon;
  }

  return {
    equipped: [twoHandWeapon, null],
    backpack: normalizedBackpack,
  };
};
