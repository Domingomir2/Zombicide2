import type { SurvivorCatalogEntry, SurvivorSkillTree } from '../../core/models/entity.models';

export const createEmptySkillTree = (): SurvivorSkillTree => ({
  BLUE: [],
  YELLOW: [],
  ORANGE: [],
  RED: [],
});

export const createBlankSurvivorProfile = (): SurvivorCatalogEntry => ({
  id: `custom-${crypto.randomUUID()}`,
  name: '',
  role: '',
  roleTitle: '',
  maxHp: 4,
  packId: 'STANDARD',
  passiveTraits: [],
  skillTree: createEmptySkillTree(),
  isCustom: true,
});
