import { Component, computed, input, output } from '@angular/core';
import type { Zone } from '../../../core/models/board.models';
import {
  DEFAULT_MISSION_VICTORY_RULES,
  type MissionMeta,
} from '../../../core/models/game.models';
import { WEAPON_CATALOG } from '../../../core/models/card.models';

export interface MissionBriefingData extends MissionMeta {
  zones: Zone[];
  activeSurvivorCount?: number;
  activeSurvivorLabel?: string;
}

@Component({
  selector: 'app-mission-briefing-modal',
  standalone: true,
  templateUrl: './mission-briefing-modal.component.html',
  styleUrl: './mission-briefing-modal.component.css',
})
export class MissionBriefingModalComponent {
  readonly open = input(false);
  readonly mission = input<MissionBriefingData | null>(null);
  readonly preview = input(false);
  readonly closed = output<void>();
  protected readonly objectives = computed(() =>
    (this.mission()?.zones ?? [])
      .filter((zone) => zone.hasObjective || zone.objectiveConfig)
      .map((zone) => {
        const config = zone.objectiveConfig;
        const collected = !this.preview() && !zone.hasObjective;
        const reward = config?.rewardWeaponId
          ? WEAPON_CATALOG.find((weapon) => weapon.id === config.rewardWeaponId)?.name
          : undefined;
        return {
          label: config?.label || 'Objetivo',
          icon: config?.icon || '📍',
          xpReward: config?.xpReward ?? 0,
          reward,
          required: config?.countsTowardVictory !== false,
          collected,
          color: zone.objectiveColor ?? config?.color ?? 'RED',
          colorHidden:
            this.mission()?.victoryRules?.randomizeBlueAndGreenObjectives === true &&
            !collected,
        };
      }),
  );
  protected readonly randomColorsHidden = computed(
    () =>
      this.mission()?.victoryRules?.randomizeBlueAndGreenObjectives === true &&
      this.objectives().some((objective) => objective.colorHidden),
  );
  protected readonly victoryRules = computed(
    () => this.mission()?.victoryRules ?? DEFAULT_MISSION_VICTORY_RULES,
  );

  protected colorLabel(color: string): string {
    return { RED: 'Rojo', BLUE: 'Azul', GREEN: 'Verde' }[color] ?? 'Rojo';
  }

  protected close(): void {
    this.closed.emit();
  }
}
