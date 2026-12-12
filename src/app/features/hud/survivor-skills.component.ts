import { Component, input, output } from '@angular/core';
import type { SkillId, Survivor } from '../../core/models/entity.models';
import { SurvivorProfileSummaryComponent } from './survivor-profile-summary.component';
import { SurvivorSkillProgressionComponent } from './survivor-skill-progression.component';
import { TIER_LABELS, type DangerTier } from './survivor-skill-tiers';

@Component({
  selector: 'app-survivor-skills',
  standalone: true,
  imports: [SurvivorProfileSummaryComponent, SurvivorSkillProgressionComponent],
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
  protected tierLabel(tier: DangerTier): string {
    return TIER_LABELS[tier];
  }

  protected canChoose(survivor: Survivor, tier: DangerTier): boolean {
    return this.required() && survivor.pendingLevelUpTier === tier;
  }
}
