import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { MissionDefinition } from '../../../core/models/multiplayer.models';
import { LobbyAdminGamesComponent } from '../lobby-admin-games/lobby-admin-games.component';
import { LobbyOpenGamesComponent } from '../lobby-open-games/lobby-open-games.component';
import type { LobbySetupAction, LobbySetupView } from '../lobby-setup.models';
import { LobbyMissionLibraryComponent } from '../lobby-mission-library/lobby-mission-library.component';

@Component({
  selector: 'app-lobby-create-room',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LobbyAdminGamesComponent,
    LobbyOpenGamesComponent,
    LobbyMissionLibraryComponent,
  ],
  templateUrl: './lobby-create-room.component.html',
})
export class LobbyCreateRoomComponent {
  readonly view = input.required<LobbySetupView>();
  readonly action = output<LobbySetupAction>();

  protected formatMissionOptionLabel(mission: MissionDefinition): string {
    const objectivesCount = mission.zones.filter((zone) => zone.hasObjective).length;
    const hasExit = mission.zones.some((zone) => zone.type === 'EXIT');
    const label = `${mission.name} · ${objectivesCount} objetivos${hasExit ? ' + salida' : ''} (${mission.survivorCount} supervivientes)`;
    return label.length <= 65 ? label : `${label.slice(0, 64).trimEnd()}…`;
  }
}
