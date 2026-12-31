import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  NoteTrapConfig,
  ObjectiveChoiceOption,
  TacticalColor,
  TrapMechanismType,
  Zone,
  ZoneObjectiveConfig,
  ZoneType,
} from '../../core/models/board.models';
import { PIMP_WEAPONS, WEAPON_CATALOG } from '../../core/models/card.models';
import type {
  InitialZombiePlacement,
  MissionNote,
  MissionVictoryRules,
  NoteEffectType,
  NoteTriggerType,
  Vehicle,
  VehicleType,
} from '../../core/models/game.models';
import { DEFAULT_MISSION_VICTORY_RULES } from '../../core/models/game.models';
import type { MissionDefinition } from '../../core/models/multiplayer.models';
import {
  MISSION_SCENARIO_PRESETS,
  MissionGeneratorService,
  type MissionGridSize,
} from '../../core/services/mission-generator.service';
import { MissionService } from '../../core/services/mission.service';
import { ZombieCatalogService } from '../../core/services/zombie-catalog.service';
import {
  MissionStoryAiService,
  type MissionStoryTone,
} from '../../core/services/mission-story-ai.service';
import { ZoneMarkerComponent } from '../board/zone-marker/zone-marker.component';
import { cycleConnectionState, edgeDelta, makeMissionDraft, type MissionDraft, type MissionEditorEdge } from './mission-editor-map';
import {
  compressBoardBackgroundImage,
  compressMissionNoteImage,
} from './mission-editor-image.util';
import { MissionEditorJsonControlsComponent } from './mission-editor-json-controls.component';
import { MissionBriefingModalComponent } from '../hud/mission-briefing-modal/mission-briefing-modal.component';

type EditorTool = ZoneType | VehicleType | 'SPAWN' | 'CHEST' | 'OBJECTIVE' | 'SWITCH' | 'START' | 'GROUP' | 'UNGROUP';
type EditorDraggableKind = 'OBJECTIVE' | 'SPAWN' | 'CHEST' | 'NOTE' | 'SWITCH' | 'VEHICLE' | 'SURVIVOR' | 'ZOMBIE';
type EditorDraggableItem = {
  kind: EditorDraggableKind;
  sourceZoneId: string;
  payloadId?: string;
};
type ObjectiveColorMode = TacticalColor | 'RANDOM';
type SwitchColorMode = Exclude<TacticalColor, 'RED'> | 'NONE';
type Edge = MissionEditorEdge;
type ConnectionState = 'open' | 'door' | 'wall';
type ObjectivePreset = { id: string; label: string; config: ZoneObjectiveConfig };
type NotePreset = {
  id: string;
  label: string;
  title: string;
  effects: NoteEffectType[];
  trapConfig?: NoteTrapConfig;
  victoryRules?: Partial<MissionVictoryRules>;
};
const isTacticalColor = (value: string): value is TacticalColor =>
  value === 'RED' || value === 'BLUE' || value === 'GREEN';
const CLASSIC_ENEMY_IDS = new Set(['WALKER', 'RUNNER', 'FATTY', 'ABOMINATION']);
const CLEAN_MAP_TEMPLATES: ReadonlyArray<{
  id: string;
  label: string;
  gridSize: MissionGridSize;
}> = [
  { id: 'CLEAN_3X3', label: 'Cuadrícula limpia 3×3', gridSize: 3 },
  { id: 'CLEAN_6X6', label: 'Cuadrícula limpia 6×6', gridSize: 6 },
  { id: 'CLEAN_8X8', label: 'Cuadrícula limpia 8×8', gridSize: 8 },
  { id: 'CLEAN_9X9', label: 'Cuadrícula limpia 9×9', gridSize: 9 },
];

export const OBJECTIVE_PRESETS: readonly ObjectivePreset[] = [
  {
    id: 'standard',
    label: 'Estándar +5 XP',
    config: { label: 'Objetivo estándar', icon: '🎯', color: 'RED', xpReward: 5, countsTowardVictory: true },
  },
  {
    id: 'remote-noise',
    label: 'Modulador de Voz — Ruido Remoto',
    config: {
      label: 'Modulador de Voz', icon: '🎙️', color: 'RED', xpReward: 5,
      countsTowardVictory: true, remoteNoiseTokensToPlace: 5,
    },
  },
  {
    id: 'unique-boss',
    label: 'Máscara Blanca — Jefe Único en Spawn #1',
    config: {
      label: 'Máscara Blanca', icon: '🎭', color: 'RED', xpReward: 5,
      countsTowardVictory: true, spawnsUniqueBossId: 'killer_abomination',
      spawnsUniqueBossName: 'La Abominación Asesina',
    },
  },
  {
    id: 'cursed-tape',
    label: 'Cinta VHS — Elección Conservar/Aturdir',
    config: {
      label: 'Cinta VHS Maldita', icon: '📼', color: 'RED', xpReward: 5,
      countsTowardVictory: true, grantsKeyItemId: 'cursed_tape',
      grantsKeyItemName: 'Cinta VHS Maldita',
      choices: [
        { label: 'Conservar la Cinta VHS', actionType: 'KEEP_KEY_ITEM' },
        { label: 'Destruirla y aturdir al jefe', actionType: 'STUN_BOSS_3_TURNS' },
      ],
    },
  },
  {
    id: 'fixed-station',
    label: 'Televisor — Estación Fija',
    config: {
      label: 'Televisor', icon: '📺', color: 'RED', xpReward: 5,
      countsTowardVictory: true, isFixedStation: true,
      requiredKeyItemIdToActivate: 'cursed_tape', triggersNoteNumberOnZombie: 2,
    },
  },
  {
    id: 'pimp-weapon',
    label: 'Alijo de Arma Macarra',
    config: {
      label: 'Alijo de Arma Macarra', icon: '🔫', color: 'RED', xpReward: 5,
      countsTowardVictory: true, rewardWeaponId: PIMP_WEAPONS[0].id,
    },
  },
];

export const NOTE_PRESETS: readonly NotePreset[] = [
  {
    id: 'classic-exit',
    label: 'Apertura de Salida Clásica',
    title: 'Apertura de Salida Clásica',
    effects: ['UNLOCK_EXIT'],
    victoryRules: { evaluateExitAtEndOfPlayerPhase: true, allowPartialExitVictory: false },
  },
  {
    id: 'cursed-countdown',
    label: 'Cuenta Atrás Maldita 7 Turnos',
    title: 'Cuenta Atrás Maldita',
    effects: ['UNLOCK_EXIT', 'START_COUNTDOWN_DIE'],
    victoryRules: { evaluateExitAtEndOfPlayerPhase: true, allowPartialExitVictory: true },
  },
  {
    id: 'game-master',
    label: 'Protocolo Game Master',
    title: 'Protocolo Game Master',
    effects: ['CLOSE_ALL_DOORS', 'SPAWN_GAME_MASTER', 'WIN_ON_GAME_MASTER_KILLED'],
  },
  {
    id: 'la-balanza',
    label: 'Trampa La Balanza',
    title: 'La Balanza',
    effects: ['TRIGGER_TRAP'],
    trapConfig: { mechanism: 'DISCARD_OR_WOUND', targetCount: 4 },
  },
  {
    id: 'casco-cerrojos',
    label: 'Trampa Casco de Cerrojos',
    title: 'Casco de Cerrojos',
    effects: ['TRIGGER_TRAP'],
    trapConfig: {
      mechanism: 'SELF_ROLL_LOCKS', targetCount: 3, successRollMin: 4, blocksMovement: true,
    },
  },
  {
    id: 'caja-cristal',
    label: 'Trampa Caja de Cristal',
    title: 'Caja de Cristal',
    effects: ['TRIGGER_TRAP'],
    trapConfig: {
      mechanism: 'ALLY_ACTIONS_RESCUE', targetCount: 4,
      blocksMovement: true, blocksAllActions: true,
    },
  },
];

@Component({
  selector: 'app-mission-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ZoneMarkerComponent, MissionEditorJsonControlsComponent, MissionBriefingModalComponent],
  templateUrl: './mission-editor.component.html',
  styleUrl: './mission-editor.component.css',
})
export class MissionEditorComponent implements OnInit {
  readonly mission = input<MissionDefinition | null>(null);
  readonly saved = output<MissionDefinition>();
  readonly deleted = output<void>();
  readonly cancelled = output<void>();
  protected readonly tools: EditorTool[] = ['STREET', 'BUILDING', 'EXIT', 'VOID', 'POLICE_CAR', 'PIMP_MOBILE', 'SPAWN', 'CHEST', 'OBJECTIVE', 'SWITCH', 'START', 'GROUP', 'UNGROUP'];
  protected readonly edges: Edge[] = ['RIGHT', 'BOTTOM'];
  protected readonly draft = signal<MissionDraft | null>(null);
  protected readonly activeTool = signal<EditorTool>('STREET');
  protected readonly activeSurvivor = signal(0);
  protected readonly draggedEditorItem = signal<EditorDraggableItem | null>(null);
  protected readonly dragOverEditorZoneId = signal<string | null>(null);
  protected readonly selectedEditorZoneId = signal<string | null>(null);
  protected readonly selectedGroupZoneIds = signal<string[]>([]);
  protected readonly busy = signal(false);
  protected readonly backgroundBusy = signal(false);
  protected readonly isGeneratingStory = signal(false);
  protected readonly generatingNoteId = signal<string | null>(null);
  protected readonly noteGenerationFeedback = signal<Record<string, string>>({});
  protected readonly noteImageBusyId = signal<string | null>(null);
  protected readonly briefingPreviewOpen = signal(false);
  protected readonly storyTone = signal<MissionStoryTone>('TENSE');
  protected readonly storyGenerationNotice = signal('');
  protected readonly storyGenerationSource = signal<'GEMINI' | 'LOCAL' | null>(null);
  protected readonly apiKeySettingsOpen = signal(false);
  protected readonly geminiApiKeyInput = signal('');
  protected readonly gridOverlayOpacity = signal(0.7);
  protected readonly doorColor = signal<TacticalColor>('RED');
  protected readonly spawnColor = signal<TacticalColor>('RED');
  protected readonly objectiveColorMode = signal<ObjectiveColorMode>('RED');
  protected readonly switchColorMode = signal<SwitchColorMode>('BLUE');
  protected readonly selectedObjectiveZoneId = signal('');
  protected readonly selectedSpawnZoneId = signal('');
  protected readonly rewardWeapons = WEAPON_CATALOG;
  protected readonly cleanMapTemplates = CLEAN_MAP_TEMPLATES;
  protected readonly scenarioPresets = MISSION_SCENARIO_PRESETS;
  protected readonly objectivePresets = OBJECTIVE_PRESETS;
  protected readonly notePresets = NOTE_PRESETS;
  protected readonly noteTriggers: NoteTriggerType[] = [
    'ON_ZONE_INTERACT',
    'ON_ALL_OBJECTIVES_COLLECTED',
    'ON_COLOR_UNLOCKED',
    'ON_STATION_WITH_ZOMBIE',
  ];
  protected readonly noteEffects: NoteEffectType[] = [
    'UNLOCK_EXIT',
    'UNLOCK_COLOR_BLUE',
    'UNLOCK_COLOR_GREEN',
    'SPAWN_ABOMINATION',
    'SPAWN_HORDE',
    'CLOSE_ALL_DOORS',
    'SPAWN_GAME_MASTER',
    'WIN_ON_GAME_MASTER_KILLED',
    'TRIGGER_TRAP',
    'START_COUNTDOWN_DIE',
    'SPAWN_UNIQUE_BOSS_OR_ACTIVATE',
  ];
  protected readonly trapMechanisms: TrapMechanismType[] = [
    'DISCARD_OR_WOUND',
    'ALLY_ACTIONS_RESCUE',
    'SELF_ROLL_LOCKS',
    'ZONE_ACTIONS_RISK',
    'ZONE_ROLL_KEY_RISK',
    'KILL_LINKED_FATTY',
  ];
  protected readonly trapTemplates = [1, 2, 3, 4, 5, 6, 7, 8];
  protected readonly objectiveZones = computed(() =>
    this.draft()?.zones.filter((zone) => zone.hasObjective) ?? [],
  );
  protected readonly spawnZones = computed(() =>
    [...(this.draft()?.zones.filter((zone) => zone.isSpawnZone && zone.type !== 'VOID') ?? [])]
      .sort((first, second) =>
        (first.spawnOrder ?? 999) - (second.spawnOrder ?? 999) ||
        first.y - second.y ||
        first.x - second.x,
      ),
  );
  protected readonly spawnOrderOptions = computed(() =>
    this.spawnZones().map((_, index) => index + 1),
  );
  protected readonly selectedSpawnZone = computed(() => {
    const zones = this.spawnZones();
    return zones.find((zone) => zone.id === this.selectedSpawnZoneId()) ?? zones[0];
  });
  protected readonly selectedObjectiveZone = computed(() => {
    const zones = this.objectiveZones();
    return zones.find((zone) => zone.id === this.selectedObjectiveZoneId()) ?? zones[0];
  });
  protected readonly selectedObjectiveConfig = computed(() => {
    const zone = this.selectedObjectiveZone();
    return zone ? this.objectiveConfigFor(zone) : null;
  });
  protected readonly selectedPlayableZone = computed(() => {
    const zoneId = this.selectedEditorZoneId();
    return this.draft()?.zones.find((zone) =>
      zone.id === zoneId && zone.type !== 'VOID',
    ) ?? null;
  });
  protected readonly selectedInitialZombies = computed<
    Array<{ placement: InitialZombiePlacement; index: number }>
  >(() => {
    const zoneId = this.selectedPlayableZone()?.id;
    return (this.draft()?.initialZombies ?? []).flatMap((placement, index) =>
      placement.zoneId === zoneId ? [{ placement, index }] : [],
    );
  });
  protected readonly initialZombiesByZone = computed(() => {
    const groups = new Map<string, InitialZombiePlacement[]>();
    for (const placement of this.draft()?.initialZombies ?? []) {
      const placements = groups.get(placement.zoneId) ?? [];
      placements.push(placement);
      groups.set(placement.zoneId, placements);
    }
    return groups;
  });
  protected readonly briefingPreview = computed<MissionDefinition | null>(() => {
    const mission = this.draft();
    return mission
      ? {
          ...structuredClone(mission),
          zones: structuredClone(mission.zones),
          initialVehicles: structuredClone(mission.initialVehicles ?? []),
          story: mission.story,
          survivorCount: mission.survivorCount,
          victoryRules: structuredClone(mission.victoryRules),
        }
      : null;
  });
  protected readonly error = signal('');
  protected readonly statusMessage = signal('');
  private readonly generator = inject(MissionGeneratorService);
  private readonly missions = inject(MissionService);
  private readonly zombieCatalog = inject(ZombieCatalogService);
  private readonly storyAi = inject(MissionStoryAiService);
  protected readonly enemyVariants = computed(() => this.zombieCatalog.catalog());
  protected readonly validationMessage = computed(() => {
    const draft = this.draft();
    if (!draft) return 'Prepara el mapa antes de guardar.';
    try {
      this.generator.validateMissionMap(draft.zones, draft.initialSurvivorPositions[0] ?? '', draft.initialSurvivorPositions);
      this.missions.validateMissionNotes(draft.notes, draft.zones);
      if (draft.exitStartsLocked &&
        !draft.notes.some((note) => note.effects.includes('UNLOCK_EXIT'))) {
        return 'Añade una nota con el efecto «Desbloquear la salida».';
      }
      if (
        draft.victoryRules?.activateAllSwitches &&
        !draft.zones.some((zone) => zone.switchColor !== undefined)
      ) {
        return 'Coloca al menos un interruptor para exigir su activación.';
      }
      return '';
    } catch (error) {
      return error instanceof Error ? error.message : 'El mapa no es válido.';
    }
  });

  ngOnInit(): void {
    const source = this.mission();
    const generated = source?.zones.length ? null : this.randomMission(6, source?.survivorCount ?? 2);
    const draft = makeMissionDraft(source, generated?.zones ?? []);
    this.draft.set({
      ...draft,
      zones: this.generator.hydrateMapMarkers(draft.zones, {
        resetBuildingDiscovery: true,
      }),
    });
    this.selectedSpawnZoneId.set(this.spawnZones()[0]?.id ?? '');
  }

  protected startEditorItemDrag(
    event: DragEvent,
    kind: EditorDraggableKind,
    sourceZoneId: string,
    payloadId?: string,
  ): void {
    const item = { kind, sourceZoneId, ...(payloadId ? { payloadId } : {}) };
    this.draggedEditorItem.set(item);
    this.dragOverEditorZoneId.set(null);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', JSON.stringify(item));
    }
  }

  protected editorDragEnded(): void {
    this.draggedEditorItem.set(null);
    this.dragOverEditorZoneId.set(null);
  }

  protected editorDragOver(event: DragEvent, zone: Zone): void {
    if (!this.draggedEditorItem()) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = this.canDropEditorItem(zone) ? 'move' : 'none';
    }
    this.dragOverEditorZoneId.set(zone.id);
  }

  protected editorDragLeave(zoneId: string): void {
    if (this.dragOverEditorZoneId() === zoneId) this.dragOverEditorZoneId.set(null);
  }

  protected canDropEditorItem(zone: Zone): boolean {
    const draft = this.draft();
    const item = this.draggedEditorItem();
    const source = draft?.zones.find((candidate) => candidate.id === item?.sourceZoneId);
    if (!draft || !item || !source || zone.id === source.id || zone.type === 'VOID') return false;
    if (item.kind === 'VEHICLE' && zone.type !== 'STREET') return false;
    return this.editorItemExistsAtSource(draft, item, source);
  }

  protected dropEditorItem(event: DragEvent, target: Zone): void {
    event.preventDefault();
    const draft = this.draft();
    const item = this.draggedEditorItem();
    const source = draft?.zones.find((zone) => zone.id === item?.sourceZoneId);
    const destination = draft?.zones.find((zone) => zone.id === target.id);
    if (
      !draft ||
      !item ||
      !source ||
      !destination ||
      !this.canDropEditorItem(destination)
    ) {
      this.editorDragEnded();
      return;
    }

    const changes = this.moveEditorItem(draft, item, source, destination);
    this.updateDraft(changes);
    this.selectedEditorZoneId.set(destination.id);
    if (item.kind === 'OBJECTIVE') this.selectedObjectiveZoneId.set(destination.id);
    if (item.kind === 'SPAWN') this.selectedSpawnZoneId.set(destination.id);
    this.error.set('');
    this.validationMessage();
    this.editorDragEnded();
  }

  protected notePayloadId(zone: Zone): string | undefined {
    return this.draft()?.notes.find((note) =>
      note.noteNumber === zone.noteNumber && note.targetZoneId === zone.id,
    )?.id ?? this.draft()?.notes.find((note) => note.noteNumber === zone.noteNumber)?.id;
  }

  protected selectInitialZombieZone(event: Event): void {
    const zoneId = (event.target as HTMLSelectElement).value;
    this.selectedEditorZoneId.set(zoneId || null);
  }

  protected selectEditorZone(zoneId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.selectedEditorZoneId.set(zoneId);
  }

  protected addInitialZombie(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const catalogId = select.value;
    select.value = '';
    const draft = this.draft();
    const zone = this.selectedPlayableZone();
    const enemy = this.zombieCatalog.find(catalogId);
    if (!draft || !zone || !enemy) {
      this.error.set('Selecciona una casilla accesible y una variante de enemigo válida.');
      return;
    }
    const initialZombies = [...(draft.initialZombies ?? [])];
    const existingIndex = initialZombies.findIndex((placement) =>
      placement.zoneId === zone.id &&
      placement.catalogId === catalogId &&
      placement.count < 6,
    );
    if (existingIndex >= 0) {
      initialZombies[existingIndex] = {
        ...initialZombies[existingIndex],
        count: initialZombies[existingIndex].count + 1,
      };
    } else {
      initialZombies.push({ zoneId: zone.id, catalogId, count: 1 });
    }
    this.updateDraft({ initialZombies });
    this.error.set('');
  }

  protected adjustInitialZombie(index: number, amount: -1 | 1): void {
    const placements = [...(this.draft()?.initialZombies ?? [])];
    const placement = placements[index];
    if (!placement || placement.count + amount < 1 || placement.count + amount > 6) return;
    placements[index] = { ...placement, count: placement.count + amount };
    this.updateDraft({ initialZombies: placements });
  }

  protected removeInitialZombie(index: number): void {
    const placements = [...(this.draft()?.initialZombies ?? [])];
    placements.splice(index, 1);
    this.updateDraft({ initialZombies: placements });
  }

  protected zombieNameFor(catalogId: string): string {
    return this.zombieCatalog.find(catalogId)?.name ?? catalogId;
  }

  protected initialZombiesForZone(zoneId: string): InitialZombiePlacement[] {
    return this.initialZombiesByZone().get(zoneId) ?? [];
  }

  protected zombieBadgeColor(catalogId: string): string {
    return this.zombieCatalog.find(catalogId)?.badgeColor ?? '#58614f';
  }

  private editorItemExistsAtSource(
    draft: MissionDraft,
    item: EditorDraggableItem,
    source: Zone,
  ): boolean {
    switch (item.kind) {
      case 'OBJECTIVE': return source.hasObjective;
      case 'SPAWN': return source.isSpawnZone;
      case 'CHEST': return source.hasSearchChest === true;
      case 'NOTE': return source.noteNumber !== undefined;
      case 'SWITCH': return source.switchColor !== undefined;
      case 'VEHICLE': return draft.initialVehicles?.some((vehicle) =>
        vehicle.id === item.payloadId && vehicle.zoneId === source.id,
      ) ?? false;
      case 'ZOMBIE': return draft.initialZombies?.some((placement) =>
        placement.catalogId === item.payloadId && placement.zoneId === source.id,
      ) ?? false;
      case 'SURVIVOR': {
        const index = Number(item.payloadId);
        return Number.isInteger(index) && draft.initialSurvivorPositions[index] === source.id;
      }
    }
  }

  private moveEditorItem(
    draft: MissionDraft,
    item: EditorDraggableItem,
    source: Zone,
    destination: Zone,
  ): Partial<MissionDraft> {
    const zones = draft.zones.map((zone) => {
      if (item.kind === 'OBJECTIVE' && (zone.id === source.id || zone.id === destination.id)) {
        const from = zone.id === source.id ? destination : source;
        const hasObjective = zone.id === source.id ? destination.hasObjective : true;
        return {
          ...zone,
          hasObjective,
          objectiveConfig: hasObjective && from.objectiveConfig
            ? structuredClone(from.objectiveConfig)
            : undefined,
          objectiveColor: hasObjective ? from.objectiveColor : undefined,
          randomizeObjectiveColor: hasObjective ? from.randomizeObjectiveColor : false,
        };
      }
      if (item.kind === 'SPAWN' && (zone.id === source.id || zone.id === destination.id)) {
        const other = zone.id === source.id ? destination : source;
        const hasSpawn = zone.id === source.id
          ? destination.isSpawnZone
          : source.isSpawnZone;
        return {
          ...zone,
          isSpawnZone: hasSpawn,
          spawnOrder: hasSpawn ? other.spawnOrder : undefined,
          spawnColor: hasSpawn ? other.spawnColor : undefined,
        };
      }
      if (item.kind === 'CHEST' && (zone.id === source.id || zone.id === destination.id)) {
        const other = zone.id === source.id ? destination : source;
        const hasChest = zone.id === source.id
          ? destination.hasSearchChest === true
          : source.hasSearchChest === true;
        return {
          ...zone,
          hasSearchChest: hasChest,
          isChestSearched: hasChest ? other.isChestSearched : undefined,
        };
      }
      if (item.kind === 'SWITCH' && (zone.id === source.id || zone.id === destination.id)) {
        const other = zone.id === source.id ? destination : source;
        const hasSwitch = zone.id === source.id
          ? destination.switchColor !== undefined
          : source.switchColor !== undefined;
        return {
          ...zone,
          switchColor: hasSwitch ? other.switchColor : undefined,
          switchActivated: hasSwitch ? other.switchActivated : undefined,
        };
      }
      if (item.kind === 'NOTE' && (zone.id === source.id || zone.id === destination.id)) {
        const other = zone.id === source.id ? destination : source;
        return { ...zone, noteNumber: other.noteNumber };
      }
      return zone;
    });

    if (item.kind === 'OBJECTIVE') {
      return { zones };
    }
    if (item.kind === 'SPAWN' || item.kind === 'CHEST' || item.kind === 'SWITCH') {
      return { zones };
    }
    if (item.kind === 'NOTE') {
      const sourceNote = draft.notes.find((note) => note.id === item.payloadId) ??
        draft.notes.find((note) => note.noteNumber === source.noteNumber);
      const destinationNote = draft.notes.find((note) =>
        note.noteNumber === destination.noteNumber && note.id !== sourceNote?.id,
      );
      return {
        zones,
        notes: draft.notes.map((note) => {
          if (note.id === sourceNote?.id) return { ...note, targetZoneId: destination.id };
          if (note.id === destinationNote?.id) return { ...note, targetZoneId: source.id };
          return note;
        }),
      };
    }
    if (item.kind === 'VEHICLE') {
      const vehicles = draft.initialVehicles ?? [];
      const movedVehicle = vehicles.find((vehicle) => vehicle.id === item.payloadId);
      const swappedVehicle = vehicles.find((vehicle) => vehicle.zoneId === destination.id);
      return {
        initialVehicles: vehicles.map((vehicle) =>
          vehicle.id === movedVehicle?.id
            ? { ...vehicle, zoneId: destination.id }
            : vehicle.id === swappedVehicle?.id
              ? { ...vehicle, zoneId: source.id }
              : vehicle,
        ),
      };
    }
    if (item.kind === 'ZOMBIE') {
      const placements = draft.initialZombies ?? [];
      const movingIndex = placements.findIndex((placement) =>
        placement.zoneId === source.id && placement.catalogId === item.payloadId,
      );
      const movingPlacement = placements[movingIndex];
      if (!movingPlacement) return {};
      const nextPlacements = placements.filter((_, index) => index !== movingIndex);
      const destinationIndex = nextPlacements.findIndex((placement) =>
        placement.zoneId === destination.id &&
        placement.catalogId === movingPlacement.catalogId &&
        placement.count + movingPlacement.count <= 6,
      );
      if (destinationIndex >= 0) {
        nextPlacements[destinationIndex] = {
          ...nextPlacements[destinationIndex],
          count: nextPlacements[destinationIndex].count + movingPlacement.count,
        };
      } else {
        nextPlacements.push({ ...movingPlacement, zoneId: destination.id });
      }
      return { initialZombies: nextPlacements };
    }

    const survivorIndex = Number(item.payloadId);
    const positions = [...draft.initialSurvivorPositions];
    const swappedIndex = positions.findIndex((zoneId, index) =>
      index !== survivorIndex && zoneId === destination.id,
    );
    positions[survivorIndex] = destination.id;
    if (swappedIndex >= 0) positions[swappedIndex] = source.id;
    return {
      startingZoneId: positions[0] ?? draft.startingZoneId,
      initialSurvivorPositions: positions,
      initialSurvivors: draft.initialSurvivors.map((survivor, index) =>
        index === survivorIndex
          ? { ...survivor, zoneId: destination.id }
          : index === swappedIndex
            ? { ...survivor, zoneId: source.id }
            : survivor,
      ),
    };
  }

  protected updateGridOverlayOpacity(event: Event): void {
    const opacity = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(opacity)) {
      this.gridOverlayOpacity.set(Math.min(0.85, Math.max(0.15, opacity)));
    }
  }

  protected updateDoorColor(event: Event): void {
    const color = (event.target as HTMLSelectElement).value;
    if (isTacticalColor(color)) this.doorColor.set(color);
  }

  protected updateSpawnColor(event: Event): void {
    const color = (event.target as HTMLSelectElement).value;
    if (isTacticalColor(color)) this.spawnColor.set(color);
  }

  protected updateObjectiveColor(event: Event): void {
    const color = (event.target as HTMLSelectElement).value;
    if (color === 'RANDOM' || isTacticalColor(color)) this.objectiveColorMode.set(color);
  }

  protected updateSwitchColor(event: Event): void {
    const color = (event.target as HTMLSelectElement).value;
    if (color === 'NONE' || color === 'BLUE' || color === 'GREEN') {
      this.switchColorMode.set(color);
    }
  }

  protected selectObjective(event: Event): void {
    this.selectedObjectiveZoneId.set((event.target as HTMLSelectElement).value);
  }

  protected selectSpawnZone(event: Event): void {
    this.selectedSpawnZoneId.set((event.target as HTMLSelectElement).value);
  }

  protected updateSpawnOrder(event: Event): void {
    const targetOrder = Number((event.target as HTMLSelectElement).value);
    this.reorderSpawnZone(targetOrder);
  }

  protected moveSpawnOrder(offset: -1 | 1): void {
    const selectedOrder = this.selectedSpawnZone()?.spawnOrder;
    if (selectedOrder !== undefined) this.reorderSpawnZone(selectedOrder + offset);
  }

  private reorderSpawnZone(targetOrder: number): void {
    const draft = this.draft();
    const selected = this.selectedSpawnZone();
    const zones = this.spawnZones();
    if (!draft || !selected || !Number.isInteger(targetOrder)) return;

    const boundedOrder = Math.max(1, Math.min(zones.length, targetOrder));
    const reorderedZones = [...zones];
    const selectedIndex = reorderedZones.findIndex((zone) => zone.id === selected.id);
    const [movedZone] = reorderedZones.splice(selectedIndex, 1);
    if (!movedZone) return;
    reorderedZones.splice(boundedOrder - 1, 0, movedZone);
    const ordersById = new Map(
      reorderedZones.map((zone, index) => [zone.id, index + 1]),
    );
    this.updateDraft({
      zones: draft.zones.map((zone) => {
        const spawnOrder = ordersById.get(zone.id);
        return spawnOrder === undefined ? zone : { ...zone, spawnOrder };
      }),
    });
  }

  protected applyObjectivePreset(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const preset = OBJECTIVE_PRESETS.find((candidate) => candidate.id === select.value);
    select.value = '';
    const zone = this.selectedObjectiveZone();
    const draft = this.draft();
    if (!preset || !zone || !draft) return;
    this.updateDraft({
      zones: draft.zones.map((candidate) =>
        candidate.id === zone.id
          ? {
              ...candidate,
              objectiveColor: preset.config.color,
              randomizeObjectiveColor: false,
              objectiveConfig: structuredClone(preset.config),
            }
          : candidate,
      ),
    });
  }

  protected updateObjectiveLabel(event: Event): void {
    const label = (event.target as HTMLInputElement).value;
    this.updateSelectedObjective({ label });
  }

  protected updateObjectiveIcon(event: Event): void {
    const icon = (event.target as HTMLInputElement).value.trim() || undefined;
    this.updateSelectedObjective({ icon });
  }

  protected updateObjectiveXp(event: Event): void {
    const xpReward = Number((event.target as HTMLInputElement).value);
    if (Number.isInteger(xpReward) && xpReward >= 0 && xpReward <= 25) {
      this.updateSelectedObjective({ xpReward });
    }
  }

  protected updateObjectiveReward(event: Event): void {
    const rewardWeaponId = (event.target as HTMLSelectElement).value || undefined;
    this.updateSelectedObjective({ rewardWeaponId });
  }

  protected updateObjectiveConfigColor(event: Event): void {
    const color = (event.target as HTMLSelectElement).value;
    if (!isTacticalColor(color)) return;
    const zone = this.selectedObjectiveZone();
    const draft = this.draft();
    if (!zone || !draft) return;
    this.updateDraft({
      zones: draft.zones.map((candidate) =>
        candidate.id === zone.id
          ? {
              ...candidate,
              objectiveColor: color,
              randomizeObjectiveColor: false,
              objectiveConfig: { ...this.objectiveConfigFor(candidate), color },
            }
          : candidate,
      ),
    });
  }

  protected updateObjectiveVictory(event: Event): void {
    this.updateSelectedObjective({
      countsTowardVictory: (event.target as HTMLInputElement).checked,
    });
  }

  protected updateObjectiveNoise(event: Event): void {
    this.updateSelectedObjective({
      emitsNoiseEachTurn: (event.target as HTMLInputElement).checked,
    });
  }

  protected updateObjectiveRemoteNoise(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.updateSelectedObjective({
      remoteNoiseTokensToPlace:
        Number.isInteger(value) && value > 0 && value <= 50 ? value : undefined,
    });
  }

  protected updateObjectiveUniqueBoss(
    field: 'spawnsUniqueBossId' | 'spawnsUniqueBossName',
    event: Event,
  ): void {
    const value = (event.target as HTMLInputElement).value.trim() || undefined;
    this.updateSelectedObjective({ [field]: value });
  }

  protected updateObjectiveKeyItem(field: 'grantsKeyItemId' | 'grantsKeyItemName' | 'requiredKeyItemIdToActivate', event: Event): void {
    const value = (event.target as HTMLInputElement).value.trim() || undefined;
    this.updateSelectedObjective({ [field]: value });
  }

  protected updateObjectiveStation(event: Event): void {
    const isFixedStation = (event.target as HTMLInputElement).checked;
    this.updateSelectedObjective({
      isFixedStation,
      ...(isFixedStation ? {} : {
        requiredKeyItemIdToActivate: undefined,
        triggersNoteNumberOnZombie: undefined,
      }),
    });
  }

  protected updateObjectiveStationNote(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.updateSelectedObjective({
      triggersNoteNumberOnZombie: Number.isInteger(value) && value > 0 ? value : undefined,
    });
  }

  protected updateObjectiveChoices(event: Event): void {
    this.updateSelectedObjective({
      choices: (event.target as HTMLInputElement).checked
        ? [
            { label: 'Conservar el objeto clave', actionType: 'KEEP_KEY_ITEM' },
            { label: 'Aturdir al jefe', actionType: 'STUN_BOSS_3_TURNS' },
          ]
        : undefined,
    });
  }

  protected updateObjectiveChoice(
    index: 0 | 1,
    field: 'label' | 'actionType',
    event: Event,
  ): void {
    const config = this.selectedObjectiveConfig();
    if (!config?.choices) return;
    const value = field === 'label'
      ? (event.target as HTMLInputElement).value
      : (event.target as HTMLSelectElement).value as ObjectiveChoiceOption['actionType'];
    const choices: [ObjectiveChoiceOption, ObjectiveChoiceOption] = structuredClone(config.choices);
    choices[index] = { ...choices[index], [field]: value };
    this.updateSelectedObjective({ choices });
  }

  protected updateExitStartsLocked(event: Event): void {
    this.updateDraft({ exitStartsLocked: (event.target as HTMLInputElement).checked });
  }

  protected addNote(): void {
    const draft = this.draft();
    const targetZone = draft?.zones.find((zone) =>
      zone.type !== 'VOID' && zone.noteNumber === undefined,
    );
    if (!draft || !targetZone) {
      this.error.set('No hay casillas accesibles libres para colocar una nota.');
      return;
    }
    const noteNumber = Math.max(0, ...draft.notes.map((note) => note.noteNumber)) + 1;
    const note: MissionNote = {
      id: crypto.randomUUID(),
      noteNumber,
      title: `Nota #${noteNumber}`,
      storyText: 'Texto narrativo de la nota.',
      triggerType: 'ON_ZONE_INTERACT',
      targetZoneId: targetZone.id,
      effects: [],
    };
    this.updateDraft({
      notes: [...draft.notes, note],
      zones: draft.zones.map((zone) =>
        zone.id === targetZone.id ? { ...zone, noteNumber } : zone,
      ),
    });
    this.error.set('');
  }

  protected removeNote(noteId: string): void {
    const draft = this.draft();
    if (!draft) return;
    const notes = draft.notes
      .filter((note) => note.id !== noteId)
      .sort((first, second) => first.noteNumber - second.noteNumber)
      .map((note, index) => ({ ...note, noteNumber: index + 1 }));
    this.updateDraft({
      notes,
      zones: draft.zones.map((zone) => {
        const note = notes.find((candidate) =>
          candidate.triggerType === 'ON_ZONE_INTERACT' &&
          candidate.targetZoneId === zone.id,
        );
        return zone.noteNumber !== undefined || note
          ? { ...zone, noteNumber: note?.noteNumber }
          : zone;
      }),
    });
  }

  protected updateNoteText(
    noteId: string,
    field: 'title' | 'storyText',
    event: Event,
  ): void {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.updateNote(noteId, { [field]: value });
  }

  protected applyNotePreset(noteId: string, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const preset = NOTE_PRESETS.find((candidate) => candidate.id === select.value);
    select.value = '';
    const draft = this.draft();
    if (!preset || !draft?.notes.some((note) => note.id === noteId)) return;
    this.updateDraft({
      notes: draft.notes.map((note) => note.id === noteId
        ? {
            ...note,
            title: preset.title,
            effects: [...preset.effects],
            trapConfig: preset.trapConfig ? { ...preset.trapConfig } : undefined,
            remoteNoiseTokensToPlace: undefined,
            spawnsUniqueBossId: undefined,
            spawnsUniqueBossName: undefined,
          }
        : note),
      ...(preset.victoryRules
        ? {
            victoryRules: {
              ...(draft.victoryRules ?? DEFAULT_MISSION_VICTORY_RULES),
              ...preset.victoryRules,
            },
          }
        : {}),
    });
  }

  protected updateNoteTrigger(noteId: string, event: Event): void {
    const triggerType = (event.target as HTMLSelectElement).value as NoteTriggerType;
    const draft = this.draft();
    const note = draft?.notes.find((candidate) => candidate.id === noteId);
    if (!draft || !note || !this.noteTriggers.includes(triggerType)) return;
    const targetZone = triggerType === 'ON_ZONE_INTERACT'
      ? draft.zones.find((zone) =>
          zone.type !== 'VOID' &&
          (zone.id === note.targetZoneId || zone.noteNumber === undefined),
        )
      : undefined;
    if (triggerType === 'ON_ZONE_INTERACT' && !targetZone) {
      this.error.set('No hay casillas accesibles libres para colocar una nota.');
      return;
    }
    const notes = draft.notes.map((candidate) => candidate.id === noteId
      ? {
          ...candidate,
          triggerType,
          ...(triggerType === 'ON_ZONE_INTERACT'
            ? { targetZoneId: targetZone?.id }
            : { targetZoneId: undefined }),
          ...(triggerType === 'ON_COLOR_UNLOCKED'
            ? { triggerColor: candidate.triggerColor ?? 'BLUE' }
            : { triggerColor: undefined }),
        }
      : candidate);
    const selected = notes.find((candidate) => candidate.id === noteId)!;
    this.updateDraft({
      notes,
      zones: draft.zones.map((zone) => {
        if (zone.id === note.targetZoneId || zone.id === selected.targetZoneId) {
          return {
            ...zone,
            noteNumber: zone.id === selected.targetZoneId ? selected.noteNumber : undefined,
          };
        }
        return zone;
      }),
    });
    this.error.set('');
  }

  protected noteZoneOptions(note: MissionNote): Zone[] {
    const draft = this.draft();
    if (!draft) return [];
    return draft.zones.filter((zone) =>
      (zone.type !== 'VOID' || zone.id === note.targetZoneId) &&
      (zone.id === note.targetZoneId || !draft.notes.some((candidate) =>
        candidate.id !== note.id &&
        candidate.triggerType === 'ON_ZONE_INTERACT' &&
        candidate.targetZoneId === zone.id,
      )),
    );
  }

  protected updateNoteTarget(noteId: string, event: Event): void {
    const targetZoneId = (event.target as HTMLSelectElement).value;
    const draft = this.draft();
    const note = draft?.notes.find((candidate) => candidate.id === noteId);
    const target = draft?.zones.find((zone) => zone.id === targetZoneId);
    if (!draft || !note || !target || target.type === 'VOID') return;
    if (draft.notes.some((candidate) =>
      candidate.id !== noteId && candidate.targetZoneId === targetZoneId &&
      candidate.triggerType === 'ON_ZONE_INTERACT',
    )) return;
    this.updateDraft({
      notes: draft.notes.map((candidate) =>
        candidate.id === noteId ? { ...candidate, targetZoneId } : candidate,
      ),
      zones: draft.zones.map((zone) => ({
        ...zone,
        ...(zone.id === note.targetZoneId ? { noteNumber: undefined } : {}),
        ...(zone.id === targetZoneId ? { noteNumber: note.noteNumber } : {}),
      })),
    });
  }

  protected updateNoteColor(noteId: string, event: Event): void {
    const triggerColor = (event.target as HTMLSelectElement).value;
    if (triggerColor !== 'BLUE' && triggerColor !== 'GREEN') return;
    this.updateNote(noteId, { triggerColor });
  }

  protected updateNoteEffect(noteId: string, effect: NoteEffectType, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const note = this.draft()?.notes.find((candidate) => candidate.id === noteId);
    if (!note) return;
    const effects = checked
      ? [...new Set([...note.effects, effect])]
      : note.effects.filter((candidate) => candidate !== effect);
    this.updateNote(noteId, {
      effects,
      ...(checked && effect === 'SPAWN_UNIQUE_BOSS_OR_ACTIVATE'
        ? {
            spawnsUniqueBossId: note.spawnsUniqueBossId ?? 'killer_abomination',
            spawnsUniqueBossName: note.spawnsUniqueBossName ?? 'La Abominación Asesina',
          }
        : {}),
    });
  }

  protected updateNoteRemoteNoise(noteId: string, event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.updateNote(noteId, {
      remoteNoiseTokensToPlace:
        Number.isInteger(value) && value > 0 && value <= 50 ? value : undefined,
    });
  }

  protected updateNoteUniqueBoss(
    noteId: string,
    field: 'spawnsUniqueBossId' | 'spawnsUniqueBossName',
    event: Event,
  ): void {
    const value = (event.target as HTMLInputElement).value.trim() || undefined;
    this.updateNote(noteId, { [field]: value });
  }

  protected noteEffectLabel(effect: NoteEffectType): string {
    const labels: Record<NoteEffectType, string> = {
      UNLOCK_EXIT: 'Desbloquear la salida',
      UNLOCK_COLOR_BLUE: 'Desbloquear el color azul',
      UNLOCK_COLOR_GREEN: 'Desbloquear el color verde',
      SPAWN_ABOMINATION: 'Aparece una Abominación',
      SPAWN_HORDE: 'Aparece una horda',
      CLOSE_ALL_DOORS: 'Cerrar todas las puertas',
      SPAWN_GAME_MASTER: 'Invocar al Game Master',
      WIN_ON_GAME_MASTER_KILLED: 'Victoria al derrotar al Game Master',
      TRIGGER_TRAP: 'Activar el reto configurado',
      START_COUNTDOWN_DIE: 'Iniciar cuenta atrás de 7 turnos',
      SPAWN_UNIQUE_BOSS_OR_ACTIVATE: 'Invocar o reactivar al jefe único',
    };
    return labels[effect];
  }

  protected trapMechanismLabel(mechanism: TrapMechanismType): string {
    const labels: Record<TrapMechanismType, string> = {
      DISCARD_OR_WOUND: 'Descartar equipo o recibir heridas',
      ALLY_ACTIONS_RESCUE: 'Rescate por compañeros',
      SELF_ROLL_LOCKS: 'Forzar cerrojos',
      ZONE_ACTIONS_RISK: 'Trampa de zona acumulativa',
      ZONE_ROLL_KEY_RISK: 'Buscar llave con tirada',
      KILL_LINKED_FATTY: 'Eliminar al Gordo vinculado',
    };
    return labels[mechanism];
  }

  protected updateTrapMechanism(noteId: string, event: Event): void {
    const mechanism = (event.target as HTMLSelectElement).value;
    if (!this.trapMechanisms.includes(mechanism as TrapMechanismType)) return;
    const config = this.defaultTrapConfig(mechanism as TrapMechanismType);
    this.saveTrapConfig(noteId, config);
  }

  protected updateTrapNumber(
    noteId: string,
    field: 'targetCount' | 'successRollMin',
    event: Event,
  ): void {
    const note = this.draft()?.notes.find((candidate) => candidate.id === noteId);
    const value = Number((event.target as HTMLInputElement).value);
    if (!note?.trapConfig || !Number.isInteger(value)) return;
    const config = {
      ...note.trapConfig,
      [field]: Math.max(1, Math.min(field === 'successRollMin' ? 6 : 20, value)),
    };
    this.saveTrapConfig(noteId, config);
  }

  protected updateTrapRisk(noteId: string, event: Event): void {
    const note = this.draft()?.notes.find((candidate) => candidate.id === noteId);
    if (!note?.trapConfig) return;
    this.saveTrapConfig(noteId, {
      ...note.trapConfig,
      woundOnRollOne: (event.target as HTMLInputElement).checked,
    });
  }

  protected setTrapTemplate(noteId: string, number: number): void {
    const templates: Record<number, NoteTrapConfig> = {
      1: { mechanism: 'ALLY_ACTIONS_RESCUE', targetCount: 4, blocksMovement: true, blocksAllActions: true },
      2: { mechanism: 'ZONE_ACTIONS_RISK', targetCount: 2, woundOnRollOne: true },
      3: { mechanism: 'DISCARD_OR_WOUND', targetCount: 2 },
      4: { mechanism: 'SELF_ROLL_LOCKS', targetCount: 3, successRollMin: 4, blocksMovement: true },
      5: { mechanism: 'KILL_LINKED_FATTY', targetCount: 1 },
      6: { mechanism: 'ZONE_ACTIONS_RISK', targetCount: 3, woundOnRollOne: true },
      7: { mechanism: 'ZONE_ROLL_KEY_RISK', targetCount: 1, successRollMin: 5, woundOnRollOne: true },
      8: { mechanism: 'DISCARD_OR_WOUND', targetCount: 4 },
    };
    const config = templates[number];
    if (config) this.saveTrapConfig(noteId, config);
  }

  protected removeTrapConfig(noteId: string): void {
    const note = this.draft()?.notes.find((candidate) => candidate.id === noteId);
    if (!note) return;
    this.updateNote(noteId, {
      trapConfig: undefined,
      effects: note.effects.filter((effect) => effect !== 'TRIGGER_TRAP'),
    });
  }

  private defaultTrapConfig(mechanism: TrapMechanismType): NoteTrapConfig {
    return {
      mechanism,
      targetCount: 1,
      ...(mechanism === 'SELF_ROLL_LOCKS'
        ? { successRollMin: 4, blocksMovement: true }
        : mechanism === 'ZONE_ROLL_KEY_RISK'
          ? { successRollMin: 5, woundOnRollOne: true }
          : mechanism === 'ZONE_ACTIONS_RISK'
            ? { successRollMin: 4, woundOnRollOne: true }
            : mechanism === 'ALLY_ACTIONS_RESCUE'
              ? { blocksMovement: true, blocksAllActions: true }
              : {}),
    };
  }

  private saveTrapConfig(noteId: string, config: NoteTrapConfig): void {
    const note = this.draft()?.notes.find((candidate) => candidate.id === noteId);
    if (!note) return;
    this.updateNote(noteId, {
      trapConfig: config,
      effects: [...new Set([...note.effects, 'TRIGGER_TRAP' as const])],
    });
  }

  protected updateVictoryRule(
    event: Event,
    field: keyof MissionVictoryRules,
  ): void {
    const draft = this.draft();
    if (!draft) return;
    this.updateDraft({
      victoryRules: {
        ...(draft.victoryRules ?? DEFAULT_MISSION_VICTORY_RULES),
        [field]: (event.target as HTMLInputElement).checked,
      },
    });
  }

  protected applyMapTemplate(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const presetId = select.value;
    select.value = '';
    const cleanTemplate = this.cleanMapTemplates.find((template) => template.id === presetId);
    if (cleanTemplate) {
      this.loadCleanMapTemplate(cleanTemplate.gridSize);
      return;
    }
    const scenario = this.generator.getScenarioPreset(presetId);
    if (!scenario) {
      this.error.set('La plantilla de mapa seleccionada no está disponible.');
      return;
    }
    if (!this.draft()) return;
    this.activeTool.set('STREET');
    this.selectedGroupZoneIds.set([]);
    this.activeSurvivor.set(0);
    this.updateDraft({
      name: scenario.name,
      description: scenario.description,
      story: scenario.story ?? '',
      objective: scenario.objective,
      difficulty: scenario.difficulty,
      survivorCount: scenario.survivorCount,
      gridSize: scenario.gridSize,
      zones: structuredClone(scenario.zones),
      initialSurvivors: [],
      initialVehicles: [],
      initialZombies: [],
      startingZoneId: scenario.startingZoneId,
      initialSurvivorPositions: [...scenario.initialSurvivorPositions],
      notes: structuredClone(scenario.notes),
      victoryRules: structuredClone(scenario.victoryRules),
      exitStartsLocked: scenario.exitStartsLocked,
      boardBackgroundImage: undefined,
    });
    this.error.set('');
    this.statusMessage.set(`Plantilla «${scenario.name}» cargada. Puedes editarla antes de guardar.`);
  }

  private loadCleanMapTemplate(gridSize: MissionGridSize): void {
    const draft = this.draft();
    if (!draft) return;
    const zones = this.generator.createBlankZones(gridSize);
    const startingZoneId = zones[0]?.id ?? '';
    this.activeTool.set('STREET');
    this.selectedGroupZoneIds.set([]);
    this.activeSurvivor.set(0);
    this.updateDraft({
      gridSize,
      zones,
      initialSurvivors: [],
      initialVehicles: [],
      initialZombies: [],
      startingZoneId,
      initialSurvivorPositions: Array.from(
        { length: draft.survivorCount },
        () => startingZoneId,
      ),
      notes: [],
      victoryRules: structuredClone(DEFAULT_MISSION_VICTORY_RULES),
      exitStartsLocked: false,
    });
    this.error.set('');
    this.statusMessage.set(`Cuadrícula limpia ${gridSize}×${gridSize} lista para calcar.`);
  }

  protected updateText(event: Event, field: 'name' | 'description' | 'story'): void {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.updateDraft(
      field === 'name'
        ? { name: value }
        : field === 'description'
          ? { description: value }
          : { story: value },
    );
  }

  protected isEnemyAllowed(enemyId: string): boolean {
    const selectedIds = this.draft()?.allowedEnemyIds;
    return !selectedIds?.length || selectedIds.includes(enemyId);
  }

  protected updateAllowedEnemy(event: Event, enemyId: string): void {
    const catalogIds = this.enemyVariants().map((enemy) => enemy.id);
    if (!catalogIds.includes(enemyId)) return;
    const selectedIds = this.draft()?.allowedEnemyIds;
    const nextSelection = new Set(selectedIds?.length ? selectedIds : catalogIds);
    if ((event.target as HTMLInputElement).checked) {
      nextSelection.add(enemyId);
    } else {
      nextSelection.delete(enemyId);
    }
    const allowedEnemyIds = catalogIds.filter((id) => nextSelection.has(id));
    this.updateDraft({
      allowedEnemyIds: allowedEnemyIds.length > 0 && allowedEnemyIds.length < catalogIds.length
        ? allowedEnemyIds
        : undefined,
    });
  }

  protected allowAllEnemies(): void {
    this.updateDraft({ allowedEnemyIds: undefined });
  }

  protected allowClassicEnemies(): void {
    const allowedEnemyIds = this.enemyVariants()
      .filter((enemy) => CLASSIC_ENEMY_IDS.has(enemy.id))
      .map((enemy) => enemy.id);
    this.updateDraft({
      allowedEnemyIds: allowedEnemyIds.length ? allowedEnemyIds : undefined,
    });
  }

  protected updateStoryTone(event: Event): void {
    const tone = (event.target as HTMLSelectElement).value;
    if (tone === 'TENSE' || tone === 'MILITARY' || tone === 'HORROR') {
      this.storyTone.set(tone);
    }
  }

  protected async generateStory(): Promise<void> {
    const mission = this.draft();
    if (!mission || this.isGeneratingStory() || this.generatingNoteId()) return;

    this.isGeneratingStory.set(true);
    this.error.set('');
    this.statusMessage.set('');
    this.storyGenerationNotice.set('');
    this.storyGenerationSource.set(null);
    try {
      const story = await firstValueFrom(
        this.storyAi.generateMissionStory(structuredClone(mission), this.storyTone()),
      );
      this.updateDraft({ story });
      const generationStatus = this.storyAi.lastGenerationStatus();
      this.storyGenerationNotice.set(
        generationStatus?.message ?? 'Historia generada con el Generador Local.',
      );
      this.storyGenerationSource.set(generationStatus?.provider ?? 'LOCAL');
    } catch (error) {
      this.error.set(
        error instanceof Error ? error.message : 'No se pudo generar la historia de la misión.',
      );
    } finally {
      this.isGeneratingStory.set(false);
    }
  }

  protected async generateNoteStory(noteId: string): Promise<void> {
    const mission = this.draft();
    const note = mission?.notes.find((candidate) => candidate.id === noteId);
    if (!mission || !note || this.isGeneratingStory() || this.generatingNoteId()) return;
    this.generatingNoteId.set(noteId);
    this.error.set('');
    this.noteGenerationFeedback.update((feedback) => ({
      ...feedback,
      [noteId]: '',
    }));
    try {
      const result = await firstValueFrom(
        this.storyAi.generateNoteStory(
          structuredClone(mission),
          structuredClone(note),
          this.storyTone(),
        ),
      );
      this.updateNote(noteId, { storyText: result.story });
      this.noteGenerationFeedback.update((feedback) => ({
        ...feedback,
        [noteId]: result.message,
      }));
    } catch (error) {
      this.error.set(
        error instanceof Error ? error.message : 'No se pudo generar el texto de la nota.',
      );
    } finally {
      this.generatingNoteId.set(null);
    }
  }

  protected async uploadNoteImage(noteId: string, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (this.noteImageBusyId()) {
      input.value = '';
      return;
    }
    this.noteImageBusyId.set(noteId);
    this.error.set('');
    try {
      const noteImage = await compressMissionNoteImage(file);
      this.updateNote(noteId, { noteImage });
      this.statusMessage.set('Imagen de nota comprimida y añadida.');
    } catch (error) {
      this.error.set(
        error instanceof Error ? error.message : 'No se pudo procesar la imagen de la nota.',
      );
    } finally {
      input.value = '';
      this.noteImageBusyId.set(null);
    }
  }

  protected removeNoteImage(noteId: string): void {
    this.updateNote(noteId, { noteImage: undefined });
    this.statusMessage.set('Imagen de nota quitada.');
  }

  protected toggleApiKeySettings(): void {
    if (this.apiKeySettingsOpen()) {
      this.closeApiKeySettings();
      return;
    }
    try {
      this.geminiApiKeyInput.set(this.storyAi.getStoredApiKey());
      this.apiKeySettingsOpen.set(true);
      this.error.set('');
    } catch (error) {
      this.error.set(
        error instanceof Error
          ? `No se pudo acceder al almacenamiento local: ${error.message}`
          : 'No se pudo acceder al almacenamiento local.',
      );
    }
  }

  protected saveGeminiApiKey(): void {
    try {
      this.storyAi.saveApiKey(this.geminiApiKeyInput());
      this.closeApiKeySettings();
      this.storyGenerationNotice.set('API Key guardada en el almacenamiento local de este navegador.');
      this.storyGenerationSource.set(null);
      this.error.set('');
    } catch (error) {
      this.error.set(
        error instanceof Error ? error.message : 'No se pudo guardar la API Key.',
      );
    }
  }

  protected updateGeminiApiKey(event: Event): void {
    this.geminiApiKeyInput.set((event.target as HTMLInputElement).value);
  }

  protected closeApiKeySettings(): void {
    this.geminiApiKeyInput.set('');
    this.apiKeySettingsOpen.set(false);
  }

  protected showBriefingPreview(): void {
    this.briefingPreviewOpen.set(true);
  }

  protected async loadBackgroundImage(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.error.set('');
    this.statusMessage.set('');
    this.backgroundBusy.set(true);
    try {
      const boardBackgroundImage = await compressBoardBackgroundImage(file);
      this.updateDraft({ boardBackgroundImage });
      this.statusMessage.set('Imagen de fondo cargada y comprimida.');
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'No se pudo cargar la imagen de fondo.');
    } finally {
      input.value = '';
      this.backgroundBusy.set(false);
    }
  }

  protected removeBackgroundImage(): void {
    this.updateDraft({ boardBackgroundImage: undefined });
    this.statusMessage.set('Imagen de fondo quitada.');
    this.error.set('');
  }

  protected updateSurvivorCount(event: Event): void {
    const survivorCount = Number((event.target as HTMLSelectElement).value);
    const draft = this.draft();
    if (!draft) return;
    const positions = draft.initialSurvivorPositions.slice(0, survivorCount);
    while (positions.length < survivorCount) positions.push(draft.startingZoneId ?? draft.zones[0].id);
    this.updateDraft({ survivorCount, initialSurvivorPositions: positions });
    this.activeSurvivor.set(Math.min(this.activeSurvivor(), survivorCount - 1));
  }

  protected updateGridSize(event: Event): void {
    const gridSize = Number((event.target as HTMLSelectElement).value) as MissionGridSize;
    const generated = this.randomMission(gridSize, this.draft()?.survivorCount ?? 2);
    this.selectedGroupZoneIds.set([]);
    this.updateDraft({
      gridSize,
      zones: generated.zones ?? [],
      initialVehicles: [],
      initialZombies: [],
      startingZoneId: generated.startingZoneId,
      initialSurvivorPositions: Array.from(
        { length: this.draft()?.survivorCount ?? 2 },
        () => generated.startingZoneId ?? '',
      ),
    });
  }

  protected paint(zoneId: string): void {
    const draft = this.draft();
    if (!draft) return;
    this.error.set('');
    const changedZone = draft.zones.find((zone) => zone.id === zoneId);
    if (!changedZone) return;
    this.selectedEditorZoneId.set(zoneId);
    if (this.activeTool() === 'GROUP') {
      this.selectRoomGroupZone(zoneId, draft.zones);
      return;
    }
    if (this.activeTool() === 'UNGROUP') {
      this.ungroupRoom(zoneId, draft.zones);
      return;
    }
    if (this.activeTool() === 'POLICE_CAR' || this.activeTool() === 'PIMP_MOBILE') {
      if (changedZone.type !== 'STREET') {
        this.error.set('Los coches solo pueden colocarse en casillas de calle.');
        return;
      }
      const type: VehicleType = this.activeTool() === 'POLICE_CAR'
        ? 'POLICE_CAR'
        : 'PIMP_MOBILE';
      const existing = (draft.initialVehicles ?? []).find((vehicle) => vehicle.zoneId === zoneId);
      const initialVehicles = (draft.initialVehicles ?? []).filter((vehicle) => vehicle.zoneId !== zoneId);
      if (existing?.type !== type) {
        const vehicle: Vehicle = {
          id: existing?.id ?? crypto.randomUUID(),
          type,
          name: type === 'POLICE_CAR' ? 'Coche de Policía' : 'Deportivo Macarra',
          zoneId,
          driverSurvivorId: null,
          passengerSurvivorIds: [],
          hasBeenSearched: false,
        };
        initialVehicles.push(vehicle);
      }
      this.updateDraft({ initialVehicles });
      return;
    }
    if (this.activeTool() === 'START') {
      if (changedZone.type === 'VOID') {
        this.error.set('No se puede colocar un inicio en una casilla inaccesible.');
        return;
      }
      const positions = [...draft.initialSurvivorPositions];
      positions[this.activeSurvivor()] = zoneId;
      this.updateDraft({ startingZoneId: positions[0], initialSurvivorPositions: positions });
      return;
    }
    if (
      changedZone.type === 'VOID' &&
      ['SPAWN', 'OBJECTIVE', 'SWITCH'].includes(this.activeTool())
    ) {
      this.error.set('Las casillas inaccesibles no admiten marcadores.');
      return;
    }
    if (this.activeTool() === 'EXIT' && draft.initialSurvivorPositions.includes(zoneId)) {
      this.error.set('La salida no puede coincidir con una posición inicial.');
      return;
    }
    const tool = this.activeTool();
    const changedType = ['STREET', 'BUILDING', 'EXIT', 'VOID'].includes(tool);
    const clearedGroupId =
      changedType && changedZone.type !== tool
        ? changedZone.roomGroupId
        : undefined;
    const isVoiding = tool === 'VOID';
    const needsRelocation =
      isVoiding &&
      (draft.startingZoneId === zoneId ||
        draft.initialSurvivorPositions.includes(zoneId) ||
        draft.initialSurvivors.some((survivor) => survivor.zoneId === zoneId));
    const replacementZone = needsRelocation
      ? draft.zones.find(
          (zone) => zone.id !== zoneId && zone.type !== 'VOID' && zone.type !== 'EXIT',
        )
      : undefined;
    if (needsRelocation && !replacementZone) {
      this.error.set('No hay otra casilla accesible para reubicar a los supervivientes.');
      return;
    }
    const initialSurvivorPositions = draft.initialSurvivorPositions.map((position) =>
      needsRelocation && position === zoneId ? replacementZone!.id : position,
    );
    const initialSurvivors = draft.initialSurvivors.map((survivor) =>
      needsRelocation && survivor.zoneId === zoneId
        ? { ...survivor, zoneId: replacementZone!.id }
        : survivor,
    );
    const startingZoneId =
      needsRelocation && draft.startingZoneId === zoneId
        ? replacementZone!.id
        : initialSurvivorPositions[0] ?? draft.startingZoneId;
    const zones = draft.zones.map((zone) => {
      const ungrouped =
        clearedGroupId && zone.roomGroupId === clearedGroupId
          ? { ...zone, roomGroupId: undefined }
          : zone;
      if (zone.id !== zoneId) {
        return isVoiding
          ? {
              ...ungrouped,
              connections: ungrouped.connections.filter(
                (connection) => connection.targetZoneId !== zoneId,
              ),
            }
          : ungrouped;
      }
      if (this.activeTool() === 'SPAWN') {
        if (zone.isSpawnZone) {
          this.selectedSpawnZoneId.set('');
          return { ...zone, isSpawnZone: false, spawnColor: undefined };
        }
        this.selectedSpawnZoneId.set(zone.id);
        return { ...zone, isSpawnZone: true, spawnColor: this.spawnColor() };
      }
      if (this.activeTool() === 'OBJECTIVE') {
        if (zone.hasObjective) {
          if (this.selectedObjectiveZoneId() === zone.id) this.selectedObjectiveZoneId.set('');
          return {
            ...zone,
            hasObjective: false,
            objectiveConfig: undefined,
            objectiveColor: undefined,
            randomizeObjectiveColor: false,
          };
        }
        const color = this.objectiveColorMode();
        return {
          ...zone,
          hasObjective: true,
          objectiveConfig: {
            label: 'Objetivo',
            color: color === 'RANDOM' ? 'RED' : color,
            xpReward: 5,
            countsTowardVictory: true,
          },
          objectiveColor: color === 'RANDOM' ? 'RED' : color,
          randomizeObjectiveColor: color === 'RANDOM',
        };
      }
      if (this.activeTool() === 'SWITCH') {
        const switchColor = this.switchColorMode();
        return switchColor === 'NONE'
          ? { ...zone, switchColor: undefined, switchActivated: undefined }
          : { ...zone, switchColor, switchActivated: undefined };
      }
      if (this.activeTool() === 'CHEST') {
        if (zone.type !== 'BUILDING') this.error.set('Los cofres solo pueden colocarse en edificios.');
        return zone.type === 'BUILDING' ? { ...zone, hasSearchChest: !zone.hasSearchChest } : zone;
      }
      const type = tool as ZoneType;
      if (type === 'VOID') {
        return {
          ...ungrouped,
          type,
          roomGroupId: undefined,
          noiseTokens: 0,
          hasObjective: false,
          objectiveConfig: undefined,
          objectiveColor: undefined,
          randomizeObjectiveColor: false,
          isSpawnZone: false,
          spawnColor: undefined,
          switchColor: undefined,
          hasSearchChest: false,
          isChestSearched: false,
          isRevealed: false,
          hasSpawned: false,
          noteNumber: undefined,
          connections: [],
        };
      }
      return {
        ...ungrouped,
        type,
        hasSearchChest: type === 'BUILDING' && zone.hasSearchChest === true,
        ...(type === 'BUILDING'
          ? { isRevealed: false, hasSpawned: false }
          : { isRevealed: true, hasSpawned: false }),
        ...(type === 'EXIT' ? { isSpawnZone: false, spawnColor: undefined } : {}),
      };
    }).map((zone) => this.activeTool() === 'EXIT' && zone.id !== zoneId && zone.type === 'EXIT'
      ? { ...zone, type: 'STREET' as const }
      : zone);
    this.updateDraft({
      zones: this.generator.hydrateMapMarkers(zones, {
        resetBuildingDiscovery: true,
      }),
      initialVehicles: (draft.initialVehicles ?? []).filter((vehicle) =>
        zones.some((zone) => zone.id === vehicle.zoneId && zone.type === 'STREET'),
      ),
      ...(isVoiding
        ? {
            initialZombies: (draft.initialZombies ?? []).filter(
              (placement) => placement.zoneId !== zoneId,
            ),
          }
        : {}),
      ...(needsRelocation
        ? { startingZoneId, initialSurvivorPositions, initialSurvivors }
        : {}),
    });
  }

  protected cycleConnection(zone: Zone, edge: Edge): void {
    const [dx, dy] = edgeDelta(edge);
    const draft = this.draft();
    const target = draft?.zones.find((candidate) =>
      candidate.x === zone.x + dx && candidate.y === zone.y + dy,
    );
    if (!draft || !target || zone.type === 'VOID' || target.type === 'VOID') return;
    this.updateDraft({
      zones: cycleConnectionState(draft.zones, zone.id, target.id, this.doorColor()),
    });
  }

  protected selectTool(tool: EditorTool): void {
    this.activeTool.set(tool);
    this.selectedGroupZoneIds.set([]);
    this.error.set('');
  }

  protected hasSameRoomOnSide(zone: Zone, edge: Edge): boolean {
    const [dx, dy] = edgeDelta(edge);
    const neighbor = this.draft()?.zones.find(
      (candidate) => candidate.x === zone.x + dx && candidate.y === zone.y + dy,
    );
    return Boolean(
      zone.roomGroupId &&
      neighbor?.roomGroupId === zone.roomGroupId,
    );
  }

  protected isVoidOnSide(zone: Zone, edge: Edge): boolean {
    if (zone.type === 'VOID') return false;
    const [dx, dy] = edgeDelta(edge);
    return this.draft()?.zones.some(
      (candidate) =>
        candidate.x === zone.x + dx &&
        candidate.y === zone.y + dy &&
        candidate.type === 'VOID',
    ) ?? false;
  }

  protected isGroupSelection(zoneId: string): boolean {
    return this.selectedGroupZoneIds().includes(zoneId);
  }

  protected isInRoomGroup(zone: Zone): boolean {
    return Boolean(zone.roomGroupId);
  }

  protected connectionState(zone: Zone, edge: Edge): ConnectionState {
    if (zone.type === 'VOID') return 'wall';
    const [dx, dy] = edgeDelta(edge);
    const target = this.draft()?.zones.find((candidate) =>
      candidate.x === zone.x + dx && candidate.y === zone.y + dy,
    );
    if (!target) return 'wall';
    const connection = zone.connections.find((candidate) => candidate.targetZoneId === target.id) ??
      target.connections.find((candidate) => candidate.targetZoneId === zone.id);
    if (!connection) return 'wall';
    return connection.hasDoor && !connection.isDoorOpen ? 'door' : 'open';
  }

  protected connectionColor(zone: Zone, edge: Edge): string {
    const [dx, dy] = edgeDelta(edge);
    const target = this.draft()?.zones.find((candidate) =>
      candidate.x === zone.x + dx && candidate.y === zone.y + dy,
    );
    const connection = zone.connections.find((candidate) => candidate.targetZoneId === target?.id) ??
      target?.connections.find((candidate) => candidate.targetZoneId === zone.id);
    const color = connection?.doorColor ?? (connection?.hasDoor ? 'RED' : this.doorColor());
    return { RED: '#ef4444', BLUE: '#3b82f6', GREEN: '#22c55e' }[color];
  }

  protected selectedDoorColorHex(): string {
    return { RED: '#ef4444', BLUE: '#3b82f6', GREEN: '#22c55e' }[this.doorColor()];
  }

  protected connectionAvailable(zone: Zone, edge: Edge): boolean {
    if (zone.type === 'VOID') return false;
    const [dx, dy] = edgeDelta(edge);
    return this.draft()?.zones.some((candidate) =>
      candidate.x === zone.x + dx &&
      candidate.y === zone.y + dy &&
      candidate.type !== 'VOID',
    ) ?? false;
  }

  protected edgeLabel(edge: Edge): string {
    return { TOP: 'norte', RIGHT: 'este', BOTTOM: 'sur', LEFT: 'oeste' }[edge];
  }

  protected connectionStateLabel(state: ConnectionState): string {
    return {
      open: 'paso abierto',
      door: 'puerta cerrada',
      wall: 'muro sólido',
    }[state];
  }

  protected missionImported(mission: MissionDefinition): void {
    this.draft.set({
      ...mission,
      initialSurvivorPositions: mission.initialSurvivorPositions ?? [],
      initialVehicles: mission.initialVehicles ?? [],
      notes: mission.notes ?? [],
    });
    this.activeSurvivor.set(0);
    this.selectTool('STREET');
  }

  protected async save(): Promise<void> {
    const draft = this.draft();
    if (
      !draft ||
      this.validationMessage() ||
      this.generatingNoteId() ||
      this.noteImageBusyId()
    ) return;
    this.busy.set(true);
    this.error.set('');
    try {
      this.saved.emit(await this.missions.saveMission(draft));
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'No se pudo guardar la misión.');
    } finally {
      this.busy.set(false);
    }
  }

  protected async deleteMission(): Promise<void> {
    const mission = this.mission();
    if (!mission || !this.canDeleteMission() || this.busy()) return;
    if (!globalThis.confirm(`¿Eliminar la misión "${mission.name}"? Esta acción no se puede deshacer.`)) {
      return;
    }

    this.busy.set(true);
    this.error.set('');
    try {
      await this.missions.deleteCustomMission(mission.id);
      this.deleted.emit();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'No se pudo eliminar la misión.');
    } finally {
      this.busy.set(false);
    }
  }

  protected canDeleteMission(): boolean {
    const mission = this.mission();
    return Boolean(
      mission &&
      !mission.isPredefined &&
      mission.id &&
      mission.missionKey,
    );
  }

  protected generateBase(): void {
    const draft = this.draft();
    if (!draft) return;
    const generated = this.randomMission(draft.gridSize as MissionGridSize, draft.survivorCount);
    this.selectedGroupZoneIds.set([]);
    this.updateDraft({
      zones: generated.zones ?? [],
      initialVehicles: [],
      initialZombies: [],
      startingZoneId: generated.startingZoneId,
      initialSurvivorPositions: Array.from(
        { length: draft.survivorCount },
        () => generated.startingZoneId ?? '',
      ),
    });
  }

  private randomMission(gridSize: MissionGridSize, survivorCount: number) {
    return this.generator.generateMission({
      gridSize,
      spawnCount: 4,
      objectiveCount: Math.min(3, (gridSize - 2) ** 2),
      survivorCount,
    });
  }

  private selectRoomGroupZone(zoneId: string, zones: Zone[]): void {
    const zone = zones.find((candidate) => candidate.id === zoneId);
    if (!zone) return;
    if (zone.type === 'VOID') {
      this.error.set('Las casillas inaccesibles no pueden formar parte de una sala.');
      return;
    }
    const selectedIds = this.selectedGroupZoneIds();
    if (selectedIds.includes(zoneId)) return;

    if (selectedIds.length > 0) {
      const selectedZones = zones.filter((candidate) => selectedIds.includes(candidate.id));
      const isCompatible = selectedZones.some((selected) => {
        const [dx, dy] = [Math.abs(selected.x - zone.x), Math.abs(selected.y - zone.y)];
        return selected.type === zone.type && dx + dy === 1;
      });
      if (!isCompatible) {
        this.error.set('Selecciona casillas contiguas del mismo tipo para agruparlas.');
        return;
      }
    }

    const nextSelection = [...selectedIds, zoneId];
    this.selectedGroupZoneIds.set(nextSelection);
    if (nextSelection.length < 2) {
      this.statusMessage.set('Selecciona una casilla contigua para completar la sala.');
      return;
    }

    const roomGroupId = `room-${crypto.randomUUID()}`;
    const selectedZoneIds = new Set(nextSelection);
    const updatedZones = zones.map((candidate) => {
      if (!selectedZoneIds.has(candidate.id)) return candidate;
      const selectedNeighbors = zones.filter((neighbor) => {
        const dx = Math.abs(candidate.x - neighbor.x);
        const dy = Math.abs(candidate.y - neighbor.y);
        return selectedZoneIds.has(neighbor.id) && dx + dy === 1;
      });
      const connections = [...candidate.connections];
      for (const neighbor of selectedNeighbors) {
        const index = connections.findIndex(
          (connection) => connection.targetZoneId === neighbor.id,
        );
        const openConnection = {
          targetZoneId: neighbor.id,
          hasDoor: false,
          isDoorOpen: true,
        };
        if (index >= 0) connections[index] = openConnection;
        else connections.push(openConnection);
      }
      return {
        ...candidate,
        roomGroupId,
        connections,
        ...(candidate.type === 'BUILDING'
          ? { isRevealed: false, hasSpawned: false }
          : {}),
      };
    });
    this.updateDraft({ zones: updatedZones });
    this.statusMessage.set(`Sala agrupada: ${nextSelection.length} casillas.`);
  }

  private ungroupRoom(zoneId: string, zones: Zone[]): void {
    const zone = zones.find((candidate) => candidate.id === zoneId);
    if (!zone?.roomGroupId) {
      this.error.set('La casilla seleccionada no pertenece a una sala agrupada.');
      return;
    }
    const roomGroupId = zone.roomGroupId;
    const members = zones.filter((candidate) => candidate.roomGroupId === roomGroupId);
    this.updateDraft({
      zones: zones.map((candidate) =>
        candidate.roomGroupId === roomGroupId
          ? {
              ...candidate,
              roomGroupId: undefined,
              ...(candidate.type === 'BUILDING'
                ? { isRevealed: false, hasSpawned: false }
                : {}),
            }
          : candidate,
      ),
    });
    this.statusMessage.set(`Sala desagrupada: ${members.length} casillas.`);
  }

  private updateDraft(changes: Partial<MissionDraft>): void {
    this.draft.update((draft) => draft ? { ...draft, ...changes } : draft);
  }

  private updateNote(noteId: string, changes: Partial<MissionNote>): void {
    const draft = this.draft();
    if (!draft) return;
    this.updateDraft({
      notes: draft.notes.map((note) =>
        note.id === noteId ? { ...note, ...changes } : note,
      ),
    });
  }

  private objectiveConfigFor(zone: Zone): ZoneObjectiveConfig {
    return zone.objectiveConfig ?? {
      label: 'Objetivo',
      color: zone.objectiveColor ?? 'RED',
      xpReward: 5,
      countsTowardVictory: true,
    };
  }

  private updateSelectedObjective(changes: Partial<ZoneObjectiveConfig>): void {
    const draft = this.draft();
    const zone = this.selectedObjectiveZone();
    if (!draft || !zone) return;
    const config = this.objectiveConfigFor(zone);
    this.updateDraft({
      zones: draft.zones.map((candidate) =>
        candidate.id === zone.id
          ? { ...candidate, objectiveConfig: { ...config, ...changes } }
          : candidate,
      ),
    });
  }
}
