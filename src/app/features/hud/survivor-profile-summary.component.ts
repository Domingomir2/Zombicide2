import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { DangerLevel } from '../../core/models/game.models';
import type { Survivor } from '../../core/models/entity.models';
import { TIER_LABELS } from './survivor-skill-tiers';

@Component({
  selector: 'app-survivor-profile-summary',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './survivor-profile-summary.component.html',
  styleUrl: './survivor-profile-summary.component.css',
})
export class SurvivorProfileSummaryComponent {
  readonly survivor = input.required<Survivor>();

  protected dangerLevel(survivor: Survivor): DangerLevel {
    if (survivor.xp >= 43) return 'RED';
    if (survivor.xp >= 19) return 'ORANGE';
    if (survivor.xp >= 7) return 'YELLOW';
    return 'BLUE';
  }

  protected dangerLabel(survivor: Survivor): string {
    return TIER_LABELS[this.dangerLevel(survivor)];
  }
}
