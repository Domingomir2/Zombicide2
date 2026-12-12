import { Component, input } from '@angular/core';
import type { Skill, Survivor } from '../../core/models/entity.models';
import { TIER_LABELS, type DangerTier } from './survivor-skill-tiers';

@Component({
  selector: 'app-survivor-skill-progression',
  standalone: true,
  templateUrl: './survivor-skill-progression.component.html',
  styleUrl: './survivor-skill-progression.component.css',
})
export class SurvivorSkillProgressionComponent {
  readonly survivor = input.required<Survivor>();
  protected readonly tiers: DangerTier[] = ['BLUE', 'YELLOW', 'ORANGE', 'RED'];

  protected tierLabel(tier: DangerTier): string {
    return TIER_LABELS[tier];
  }

  protected tierStatus(survivor: Survivor, tier: DangerTier): string {
    if (survivor.pendingLevelUpTier === tier) return 'Elige una habilidad';
    if (survivor.unlockedSkills.some((skill) => skill.tier === tier)) return 'Desbloqueado';
    if (tier === 'BLUE') return 'Opciones iniciales';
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
}
