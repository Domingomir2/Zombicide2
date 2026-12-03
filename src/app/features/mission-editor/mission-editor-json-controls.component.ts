import { Component, inject, input, output } from '@angular/core';
import type { MissionDefinition } from '../../core/models/multiplayer.models';
import { MissionService } from '../../core/services/mission.service';

@Component({
  selector: 'app-mission-editor-json-controls',
  standalone: true,
  templateUrl: './mission-editor-json-controls.component.html',
  styleUrl: './mission-editor-json-controls.component.css',
})
export class MissionEditorJsonControlsComponent {
  readonly mission = input.required<MissionDefinition>();
  readonly importedMission = output<MissionDefinition>();
  readonly statusText = output<string>();
  readonly errorText = output<string>();
  private readonly missions = inject(MissionService);

  protected exportJson(): void {
    this.errorText.emit('');
    this.statusText.emit('');
    try {
      this.missions.exportMissionToJson(this.mission());
      this.statusText.emit('La descarga del archivo JSON ha comenzado.');
    } catch (error) {
      this.errorText.emit(error instanceof Error ? error.message : 'No se pudo exportar la misión.');
    }
  }

  protected async importJson(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.errorText.emit('');
    this.statusText.emit('');
    try {
      if (file.size > 1_000_000) throw new Error('El archivo JSON supera el límite de 1 MB.');
      this.importedMission.emit(this.missions.importMissionFromJson(await file.text()));
      this.statusText.emit('Misión importada y validada. Ya puedes revisarla y guardarla.');
    } catch (error) {
      this.errorText.emit(error instanceof Error ? error.message : 'No se pudo importar la misión.');
    } finally {
      input.value = '';
    }
  }
}
