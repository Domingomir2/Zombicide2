import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import type { Zone, ZoneType } from '../../core/models/board.models';
import type { MissionDefinition } from '../../core/models/multiplayer.models';
import { MissionGeneratorService } from '../../core/services/mission-generator.service';
import { MissionService } from '../../core/services/mission.service';
import { ZoneMarkerComponent } from '../board/zone-marker/zone-marker.component';
import { edgeDelta, makeMissionDraft, toggleDoorConnections, type MissionDraft, type MissionEditorEdge } from './mission-editor-map';

type EditorTool = ZoneType | 'SPAWN' | 'CHEST' | 'OBJECTIVE' | 'START';
type Edge = MissionEditorEdge;

@Component({
  selector: 'app-mission-editor',
  standalone: true,
  imports: [ZoneMarkerComponent],
  templateUrl: './mission-editor.component.html',
  styleUrl: './mission-editor.component.css',
})
export class MissionEditorComponent implements OnInit {
  readonly mission = input<MissionDefinition | null>(null);
  readonly saved = output<MissionDefinition>();
  readonly cancelled = output<void>();
  protected readonly tools: EditorTool[] = ['STREET', 'BUILDING', 'EXIT', 'SPAWN', 'CHEST', 'OBJECTIVE', 'START'];
  protected readonly edges: Edge[] = ['TOP', 'RIGHT', 'BOTTOM', 'LEFT'];
  protected readonly draft = signal<MissionDraft | null>(null);
  protected readonly activeTool = signal<EditorTool>('STREET');
  protected readonly activeSurvivor = signal(0);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly generator = inject(MissionGeneratorService);
  private readonly missions = inject(MissionService);
  protected readonly validationMessage = computed(() => {
    const draft = this.draft();
    if (!draft) return 'Prepara el mapa antes de guardar.';
    try {
      this.generator.validateMissionMap(draft.zones, draft.initialSurvivorPositions[0] ?? '', draft.initialSurvivorPositions);
      return '';
    } catch (error) {
      return error instanceof Error ? error.message : 'El mapa no es válido.';
    }
  });

  ngOnInit(): void {
    const source = this.mission();
    const generated = source?.zones.length ? null : this.randomMission(6, source?.survivorCount ?? 2);
    this.draft.set(makeMissionDraft(source, generated?.zones ?? []));
  }

  protected updateText(event: Event, field: 'name' | 'description'): void {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.updateDraft(field === 'name' ? { name: value } : { description: value });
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
    const gridSize = Number((event.target as HTMLSelectElement).value) as 6 | 8;
    const generated = this.randomMission(gridSize, this.draft()?.survivorCount ?? 2);
    this.updateDraft({
      gridSize,
      zones: generated.zones ?? [],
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
    if (this.activeTool() === 'START') {
      const positions = [...draft.initialSurvivorPositions];
      positions[this.activeSurvivor()] = zoneId;
      this.updateDraft({ startingZoneId: positions[0], initialSurvivorPositions: positions });
      return;
    }
    if (this.activeTool() === 'EXIT' && draft.initialSurvivorPositions.includes(zoneId)) {
      this.error.set('La salida no puede coincidir con una posición inicial.');
      return;
    }
    const zones = draft.zones.map((zone) => {
      if (zone.id !== zoneId) return zone;
      if (this.activeTool() === 'SPAWN') return { ...zone, isSpawnZone: !zone.isSpawnZone };
      if (this.activeTool() === 'OBJECTIVE') return { ...zone, hasObjective: !zone.hasObjective };
      if (this.activeTool() === 'CHEST') {
        if (zone.type !== 'BUILDING') this.error.set('Los cofres solo pueden colocarse en edificios.');
        return zone.type === 'BUILDING' ? { ...zone, hasSearchChest: !zone.hasSearchChest } : zone;
      }
      const type = this.activeTool() as ZoneType;
      return {
        ...zone,
        type,
        hasSearchChest: type === 'BUILDING' && zone.hasSearchChest === true,
        ...(type === 'EXIT' ? { isSpawnZone: false } : {}),
      };
    }).map((zone) => this.activeTool() === 'EXIT' && zone.id !== zoneId && zone.type === 'EXIT'
      ? { ...zone, type: 'STREET' as const }
      : zone);
    this.updateDraft({ zones: this.generator.hydrateMapMarkers(zones) });
  }

  protected toggleDoor(zone: Zone, edge: Edge): void {
    const [dx, dy] = edgeDelta(edge);
    const draft = this.draft();
    const target = draft?.zones.find((candidate) =>
      candidate.x === zone.x + dx && candidate.y === zone.y + dy,
    );
    if (!draft || !target) return;
    const currentConnection = zone.connections.find((connection) => connection.targetZoneId === target.id);
    this.updateDraft({
      zones: toggleDoorConnections(draft.zones, zone.id, target.id, !currentConnection?.hasDoor),
    });
  }

  protected hasDoor(zone: Zone, edge: Edge): boolean {
    const [dx, dy] = edgeDelta(edge);
    const target = this.draft()?.zones.find((candidate) =>
      candidate.x === zone.x + dx && candidate.y === zone.y + dy,
    );
    return zone.connections.some((connection) =>
      connection.targetZoneId === target?.id && connection.hasDoor,
    );
  }

  protected doorAvailable(zone: Zone, edge: Edge): boolean {
    const [dx, dy] = edgeDelta(edge);
    return this.draft()?.zones.some((candidate) =>
      candidate.x === zone.x + dx && candidate.y === zone.y + dy,
    ) ?? false;
  }

  protected edgeLabel(edge: Edge): string {
    return { TOP: 'superior', RIGHT: 'derecho', BOTTOM: 'inferior', LEFT: 'izquierdo' }[edge];
  }

  protected async save(): Promise<void> {
    const draft = this.draft();
    if (!draft || this.validationMessage()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      this.saved.emit(await this.missions.saveCustomMission(draft));
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'No se pudo guardar la misión.');
    } finally {
      this.busy.set(false);
    }
  }

  protected generateBase(): void {
    const draft = this.draft();
    if (!draft) return;
    const generated = this.randomMission(draft.gridSize as 6 | 8, draft.survivorCount);
    this.updateDraft({
      zones: generated.zones ?? [],
      startingZoneId: generated.startingZoneId,
      initialSurvivorPositions: Array.from(
        { length: draft.survivorCount },
        () => generated.startingZoneId ?? '',
      ),
    });
  }

  private randomMission(gridSize: 6 | 8, survivorCount: number) {
    return this.generator.generateMission({ gridSize, spawnCount: 4, objectiveCount: 3, survivorCount });
  }

  private updateDraft(changes: Partial<MissionDraft>): void {
    this.draft.update((draft) => draft ? { ...draft, ...changes } : draft);
  }
}
