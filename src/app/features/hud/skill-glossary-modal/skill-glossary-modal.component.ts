import { ChangeDetectionStrategy, Component, computed, output, signal } from '@angular/core';
import type { Skill, SkillId } from '../../../core/models/entity.models';
import { SKILL_CATALOG } from '../../../core/models/entity.models';

type SkillCategory = 'COMBAT' | 'MOVEMENT' | 'FREE_ACTIONS' | 'HALLOWEEN';
type SkillFilter = 'ALL' | SkillCategory;
type GlossarySkill = Skill & { categories: SkillCategory[] };

const SKILL_FILTERS: readonly { id: SkillFilter; label: string }[] = [
  { id: 'ALL', label: 'Todas' },
  { id: 'COMBAT', label: 'Combate' },
  { id: 'MOVEMENT', label: 'Movimiento' },
  { id: 'FREE_ACTIONS', label: 'Acciones Gratuitas' },
  { id: 'HALLOWEEN', label: 'Halloween' },
];

const COMBAT_SKILLS = new Set<SkillId>([
  'START_WITH_WEAPON',
  'PLUS_ONE_DICE',
  'PLUS_ONE_TO_HIT',
  'PLUS_ONE_DAMAGE',
  'LUCKY_REROLL',
  'FREE_COMBAT_ACTION',
  'FREE_MELEE_ACTION',
  'FREE_RANGED_ACTION',
  'SLAYER_MELEE_ABOM',
  'SUPER_STRENGTH',
  'IS_THAT_ALL_YOU_VE_GOT',
  'POINT_BLANK',
  'PLUS_ONE_DICE_MELEE',
  'PLUS_ONE_DICE_RANGED',
  'PLUS_ONE_TO_HIT_MELEE',
  'SMELL_MY_FINGER',
  'SNIPER',
  'TOUGH',
]);

const MOVEMENT_SKILLS = new Set<SkillId>([
  'FREE_MOVE_ACTION',
  'SPRINT',
  'CHARGE',
  'SHOVE',
  'BAT_FORM',
  'LOW_PROFILE',
  'SLIPPERY',
  'BLOODLUST_MELEE',
  'NOT_UP_THE_STAIRS',
  'HIT_AND_RUN',
  'HIDE_AND_SEEK',
  'LIFESAVER',
]);

const FREE_ACTION_SKILLS = new Set<SkillId>([
  'FREE_SEARCH',
  'PLUS_ONE_ACTION',
  'FREE_COMBAT_ACTION',
  'FREE_MELEE_ACTION',
  'FREE_RANGED_ACTION',
  'FREE_MOVE_ACTION',
  'CHARGE',
  'NOISE_MASTER',
  'NOT_UP_THE_STAIRS',
  'HIT_AND_RUN',
  'BLOODLUST_MELEE',
  'MEDIC',
  'BORN_LEADER',
  'LIFESAVER',
]);

const HALLOWEEN_SKILLS = new Set<SkillId>([
  'HALLOWEEN_HUNTER',
  'SLAYER_MELEE_ABOM',
  'FINAL_TWIST',
  'SHOVE',
  'SUPER_STRENGTH',
  'CHARGE',
  'IS_THAT_ALL_YOU_VE_GOT',
  'BAT_FORM',
  'REGENERATION',
  'LOW_PROFILE',
  'TAUNT',
  'NOISE_MASTER',
  'SLIPPERY',
  'BLOODLUST_MELEE',
  'TOTALLY_BAKED',
  'HOARD',
  'POINT_BLANK',
  'PLUS_ONE_DICE_MELEE',
  'PLUS_ONE_DICE_RANGED',
  'PLUS_ONE_TO_HIT_MELEE',
  'NOT_UP_THE_STAIRS',
  'SMELL_MY_FINGER',
  'SNIPER',
  'HIT_AND_RUN',
  'HIDE_AND_SEEK',
  'TOUGH',
  'INTO_THE_BEYOND',
  'MEDIC',
  'BORN_LEADER',
  'LIFESAVER',
]);

const categoriesFor = (id: SkillId): SkillCategory[] => {
  const categories: SkillCategory[] = [];
  if (COMBAT_SKILLS.has(id)) categories.push('COMBAT');
  if (MOVEMENT_SKILLS.has(id)) categories.push('MOVEMENT');
  if (FREE_ACTION_SKILLS.has(id)) categories.push('FREE_ACTIONS');
  if (HALLOWEEN_SKILLS.has(id)) categories.push('HALLOWEEN');
  if (!categories.length) categories.push('COMBAT');
  return categories;
};

const CATEGORY_LABELS: Record<SkillCategory, string> = {
  COMBAT: 'Combate',
  MOVEMENT: 'Movimiento',
  FREE_ACTIONS: 'Acciones Gratuitas',
  HALLOWEEN: 'Halloween',
};

@Component({
  selector: 'app-skill-glossary-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './skill-glossary-modal.component.html',
  styleUrl: './skill-glossary-modal.component.css',
})
export class SkillGlossaryModalComponent {
  readonly closed = output<void>();
  protected readonly filters = SKILL_FILTERS;
  protected readonly searchQuery = signal('');
  protected readonly activeFilter = signal<SkillFilter>('ALL');
  protected readonly skills: GlossarySkill[] = SKILL_CATALOG.map((skill) => ({
    ...skill,
    categories: categoriesFor(skill.id),
  }));
  protected readonly filteredSkills = computed(() => {
    const query = this.normalize(this.searchQuery());
    const filter = this.activeFilter();
    return this.skills.filter((skill) =>
      (filter === 'ALL' || skill.categories.includes(filter)) &&
      (!query || this.normalize(
        `${skill.id} ${skill.name} ${skill.description} ${skill.categories.map((category) => CATEGORY_LABELS[category]).join(' ')}`,
      ).includes(query)),
    );
  });

  protected updateSearch(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.searchQuery.set(event.target.value);
  }

  protected categoryLabel(category: SkillCategory): string {
    return CATEGORY_LABELS[category];
  }

  private normalize(value: string): string {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
  }
}
