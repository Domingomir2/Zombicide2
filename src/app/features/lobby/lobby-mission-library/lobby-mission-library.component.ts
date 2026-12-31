import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { LobbySetupAction, LobbySetupView } from '../lobby-setup.models';

@Component({
  selector: 'app-lobby-mission-library',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './lobby-mission-library.component.html',
})
export class LobbyMissionLibraryComponent {
  readonly view = input.required<LobbySetupView>();
  readonly action = output<LobbySetupAction>();
}
