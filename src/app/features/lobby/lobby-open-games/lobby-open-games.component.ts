import { Component, OnInit, inject, input, output, signal } from '@angular/core';
import { SupabaseSyncService } from '../../../core/services/supabase-sync.service';

@Component({
  selector: 'app-lobby-open-games',
  standalone: true,
  templateUrl: './lobby-open-games.component.html',
  styleUrls: ['./lobby-open-games.component.css'],
})
export class LobbyOpenGamesComponent implements OnInit {
  protected readonly sync = inject(SupabaseSyncService);
  readonly playerName = input.required<string>();
  readonly busy = input(false);
  protected readonly loading = signal(false);
  protected readonly loadFailed = signal(false);
  readonly joinRequested = output<string>();
  readonly loadError = output<unknown>();

  ngOnInit(): void {
    void this.refresh();
  }

  protected async refresh(): Promise<void> {
    if (this.loading() || !this.sync.isConfigured()) return;
    this.loadFailed.set(false);
    this.loading.set(true);
    try {
      await this.sync.loadOpenGames();
    } catch (error) {
      this.loadFailed.set(true);
      this.loadError.emit(error);
    } finally {
      this.loading.set(false);
    }
  }
}
