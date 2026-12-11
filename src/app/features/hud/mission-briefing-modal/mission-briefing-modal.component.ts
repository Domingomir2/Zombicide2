import { Component, computed, inject, input, output } from '@angular/core';
import type { Zone } from '../../../core/models/board.models';
import {
  DEFAULT_MISSION_VICTORY_RULES,
  type MissionNote,
  type MissionMeta,
} from '../../../core/models/game.models';
import type { Survivor } from '../../../core/models/entity.models';
import { WEAPON_CATALOG } from '../../../core/models/card.models';
import { BoardService } from '../../../core/services/board.service';

export interface MissionBriefingData extends MissionMeta {
  zones: Zone[];
  notes?: MissionNote[];
  activeStations?: Record<string, boolean>;
  isExitUnlocked?: boolean;
  exitStartsLocked?: boolean;
  survivors?: Pick<Survivor, 'hp' | 'zoneId'>[];
  activeSurvivorCount?: number;
  activeSurvivorLabel?: string;
}

export interface MissionProgressItem {
  id: string;
  label: string;
  detail: string;
  completed: boolean;
  isOptional: boolean;
  icon?: string;
  colorHidden?: boolean;
}

@Component({
  selector: 'app-mission-briefing-modal',
  standalone: true,
  templateUrl: './mission-briefing-modal.component.html',
  styleUrl: './mission-briefing-modal.component.css',
})
export class MissionBriefingModalComponent {
  private readonly board = inject(BoardService);
  readonly open = input(false);
  readonly mission = input<MissionBriefingData | null>(null);
  readonly preview = input(false);
  readonly closed = output<void>();
  protected readonly objectives = computed(() =>
    (this.mission()?.zones ?? [])
      .filter((zone) => zone.hasObjective || zone.objectiveConfig)
      .map((zone) => {
        const config = zone.objectiveConfig;
        const mission = this.mission();
        const collected = !this.preview() && (
          config?.isFixedStation === true
            ? mission?.activeStations?.[zone.id] === true
            : !zone.hasObjective
        );
        const reward = config?.rewardWeaponId
          ? WEAPON_CATALOG.find((weapon) => weapon.id === config.rewardWeaponId)?.name
          : undefined;
        return {
          id: zone.id,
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
  protected readonly checklist = computed<MissionProgressItem[]>(() => {
    const mission = this.mission();
    if (!mission) return [];
    const preview = this.preview();
    const objectives: MissionProgressItem[] = this.objectives().map((objective) => ({
      id: `objective-${objective.id}`,
      label: objective.label,
      detail: [
        objective.required ? 'Obligatorio' : 'Opcional',
        objective.collected ? 'Recogido' : 'Pendiente',
        `${objective.xpReward} XP`,
        objective.reward ? `Recompensa: ${objective.reward}` : undefined,
        objective.colorHidden ? undefined : this.colorLabel(objective.color),
      ].filter((detail): detail is string => detail !== undefined).join(' · '),
      completed: objective.collected,
      isOptional: !objective.required,
      icon: objective.icon,
      colorHidden: objective.colorHidden,
    }));
    const switches = mission.zones.filter((zone) => Boolean(zone.switchColor));
    const activatedSwitches = preview
      ? 0
      : switches.filter((zone) => zone.switchActivated === true).length;
    const switchItems: MissionProgressItem[] = mission.victoryRules?.activateAllSwitches
      ? [{
          id: 'switches',
          label: 'Activar todos los interruptores',
          detail: `${activatedSwitches} / ${switches.length} activados`,
          completed: !preview && switches.length > 0 && activatedSwitches === switches.length,
          isOptional: false,
          icon: '🔌',
        }]
      : [];
    const notes: MissionProgressItem[] = (mission.notes ?? []).map((note) => {
      const completed = !preview && note.isTriggered === true;
      return {
        id: `note-${note.id}`,
        label: `Nota #${note.noteNumber} · ${note.title}`,
        detail: completed ? 'Leída' : 'Pendiente',
        completed,
        isOptional: false,
        icon: '📝',
      };
    });
    const rules = this.victoryRules();
    const requiresExit = rules.requireAllSurvivorsAtExit || rules.allowPartialExitVictory === true;
    const exitItems: MissionProgressItem[] = requiresExit
      ? [this.exitProgressItem(mission, preview)]
      : [];
    return [...objectives, ...switchItems, ...notes, ...exitItems];
  });
  protected readonly completedProgressCount = computed(
    () => this.checklist().filter((item) => item.completed).length,
  );
  protected readonly randomColorsHidden = computed(
    () =>
      this.mission()?.victoryRules?.randomizeBlueAndGreenObjectives === true &&
      this.objectives().some((objective) => objective.colorHidden),
  );
  protected readonly victoryRules = computed(
    () => this.mission()?.victoryRules ?? DEFAULT_MISSION_VICTORY_RULES,
  );

  private exitProgressItem(
    mission: MissionBriefingData,
    preview: boolean,
  ): MissionProgressItem {
    const livingSurvivors = (mission.survivors ?? []).filter((survivor) => survivor.hp > 0);
    const exitZoneIds = new Set(
      mission.zones.filter((zone) => zone.type === 'EXIT').map((zone) => zone.id),
    );
    const survivorsAtExit = preview
      ? []
      : livingSurvivors.filter((survivor) => {
          const logicalZoneIds = this.board.getLogicalZoneIds(survivor.zoneId, mission.zones);
          return logicalZoneIds.some((zoneId) => exitZoneIds.has(zoneId));
        });
    const rules = mission.victoryRules ?? DEFAULT_MISSION_VICTORY_RULES;
    const allSurvivorsAtExit = livingSurvivors.length > 0 &&
      survivorsAtExit.length === livingSurvivors.length;
    const completed = !preview && (
      allSurvivorsAtExit ||
      (rules.allowPartialExitVictory === true && survivorsAtExit.length > 0)
    );
    const exitUnlocked = preview
      ? !mission.exitStartsLocked
      : mission.isExitUnlocked ?? !mission.exitStartsLocked;
    const totalSurvivors = preview ? mission.survivorCount : livingSurvivors.length;
    return {
      id: 'exit',
      label: 'Alcanzar la Zona de Salida (EXIT)',
      detail: `${exitUnlocked ? '🔓 Salida abierta' : '🔒 Salida bloqueada'} · ${survivorsAtExit.length} / ${totalSurvivors} supervivientes vivos en EXIT`,
      completed,
      isOptional: false,
      icon: '🚪',
    };
  }

  protected colorLabel(color: string): string {
    return { RED: 'Rojo', BLUE: 'Azul', GREEN: 'Verde' }[color] ?? 'Rojo';
  }

  protected close(): void {
    this.closed.emit();
  }
}
