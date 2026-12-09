import { Component, inject, output } from '@angular/core';
import { SupabaseSyncService } from '../../../core/services/supabase-sync.service';
import { GameStateService } from '../../../core/services/game-state.service';
import type { DangerLevel } from '../../../core/models/game.models';

@Component({
  selector: 'app-game-header',
  standalone: true,
  templateUrl: './game-header.component.html',
  styleUrl: './game-header.component.css',
})
export class GameHeaderComponent {
  readonly state = inject(GameStateService);
  readonly supabaseSync = inject(SupabaseSyncService);
  readonly lobbyRequested = output<void>();
  readonly missionRequested = output<void>();

  protected dangerLabel(level: DangerLevel): string {
    return { BLUE: 'Azul', YELLOW: 'Amarillo', ORANGE: 'Naranja', RED: 'Rojo' }[level];
  }
}
