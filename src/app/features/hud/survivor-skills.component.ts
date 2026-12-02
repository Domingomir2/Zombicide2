import { Component, input, output } from '@angular/core';
import type { Skill, SkillId, Survivor } from '../../core/models/entity.models';

const TIER_LABELS = {
  BLUE: 'Azul',
  YELLOW: 'Amarillo',
  ORANGE: 'Naranja',
  RED: 'Rojo',
} as const;

export type DangerTier = keyof typeof TIER_LABELS;

@Component({
  selector: 'app-survivor-skills',
  standalone: true,
  templateUrl: './survivor-skills.component.html',
  styleUrl: './survivor-skills.component.css',
})
export class SurvivorSkillsComponent {
  readonly survivor = input<Survivor | null>(null);
  readonly required = input(false);
  readonly canChooseSkills = input(true);
  readonly waitingFor = input<string | null>(null);
  readonly closed = output<void>();
  readonly skillChosen = output<SkillId>();
  protected readonly tiers: DangerTier[] = ['BLUE', 'YELLOW', 'ORANGE', 'RED'];

  protected tierLabel(tier: DangerTier): string {
    return TIER_LABELS[tier];
  }

  protected tierStatus(survivor: Survivor, tier: DangerTier): string {
    if (survivor.pendingLevelUpTier === tier) return 'Elige una habilidad';
    if (survivor.unlockedSkills.some((skill) => skill.tier === tier)) return 'Desbloqueado';
    if (tier === 'ORANGE' && survivor.xp >= 19) return 'Pendiente';
    if (tier === 'RED' && survivor.xp >= 43) return 'Pendiente';
    return 'Bloqueado';
  }

  protected isUnlocked(survivor: Survivor, selectedSkill: Skill): boolean {
    return survivor.unlockedSkills.some(
      (skill) => skill.id === selectedSkill.id && skill.tier === selectedSkill.tier,
    );
  }

  protected tierIsUnlocked(survivor: Survivor, tier: DangerTier): boolean {
    return survivor.unlockedSkills.some((skill) => skill.tier === tier);
  }

  protected canChoose(survivor: Survivor, tier: DangerTier): boolean {
    return this.required() && survivor.pendingLevelUpTier === tier;
  }
}
