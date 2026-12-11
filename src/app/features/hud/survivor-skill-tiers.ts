export const TIER_LABELS = {
  BLUE: 'Azul',
  YELLOW: 'Amarillo',
  ORANGE: 'Naranja',
  RED: 'Rojo',
} as const;

export type DangerTier = keyof typeof TIER_LABELS;
