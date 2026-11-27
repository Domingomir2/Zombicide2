import { Component, inject, OnInit, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { GameStateService } from './core/services/game-state.service';
import { BoardComponent } from './features/board/board.component';
import { CombatService } from './core/services/combat.service';
import { AiDirectorService } from './core/services/ai-director.service';
import type { CombatResult, Weapon } from './core/models/card.models';
import type { Mission } from './core/models/game.models';

@Component({
  selector: 'app-root',
  imports: [BoardComponent],
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App implements OnInit {
  protected readonly state = inject(GameStateService);
  private readonly combat = inject(CombatService);
  private readonly http = inject(HttpClient);
  protected readonly aiDirector = inject(AiDirectorService);
  protected readonly selectedWeapon = signal<Weapon | null>(null);
  protected readonly missions = signal<Mission[]>([]);
  protected readonly selectedMissionId = signal('sector-4');
  protected readonly boardZoom = signal(100);

  protected setBoardZoom(delta: number): void {
    this.boardZoom.update((zoom) => Math.min(180, Math.max(60, zoom + delta)));
  }

  protected onBoardWheel(event: WheelEvent): void {
    event.preventDefault();
    this.setBoardZoom(event.deltaY < 0 ? 10 : -10);
  }

  ngOnInit(): void {
    this.http.get<Mission[]>('/missions.json').subscribe({
      next: (missions) => {
        this.missions.set(missions);
        if (missions.length > 0) this.selectedMissionId.set(missions[0].id);
      },
      error: () => {
        this.missions.set([
          {
            id: 'sector-4',
            name: 'Sector 4',
            description: 'Recupera el transmisor y alcanza el punto de extracción.',
            objective: 'Objetivo + salida',
            difficulty: 'YELLOW',
          },
        ]);
      },
    });
  }

  protected selectWeapon(weapon: Weapon | null): void {
    this.selectedWeapon.set(weapon);
  }

  protected attack(): void {
    const survivor = this.state.activeSurvivor();
    const weapon = this.selectedWeapon() ?? survivor.equipped.find((item) => item !== null) ?? null;
    if (!weapon || !this.state.spendAction(survivor.id)) return;

    const result: CombatResult = this.combat.rollAttack(weapon, survivor);
    const rollText = result.roll.length > 0 ? ` Dados: ${result.roll.join(', ')}.` : '';
    const outcome = result.targetId
      ? ` Impacta ${result.targetName}${result.killed ? ' y lo elimina' : ` por ${result.damageDealt} daño`}.${rollText}`
      : ` No hay objetivos válidos.${rollText}`;

    this.state.addCombatLog(`${survivor.name} usa ${weapon.name}.${outcome}`);
  }

  protected search(): void {
    const foundWeapon = this.state.searchBuilding();
    if (!foundWeapon) {
      this.state.addCombatLog('La búsqueda no encuentra ningún objeto válido.');
    }
  }

  protected canSearch(): boolean {
    const survivor = this.state.activeSurvivor();
    const zone = this.state.zones().find((candidate) => candidate.id === survivor.zoneId);
    return (
      zone?.type === 'BUILDING' &&
      !survivor.hasSearchedThisTurn &&
      survivor.actionsLeft > 0 &&
      !this.state.zombies().some((zombie) => zombie.zoneId === zone.id)
    );
  }

  protected async executeZombiePhase(): Promise<void> {
    await this.aiDirector.executeZombiePhase();
  }

  protected startSelectedMission(): void {
    const mission = this.missions().find((candidate) => candidate.id === this.selectedMissionId());
    if (mission) this.state.startMission(mission);
  }

  protected continueGame(): void {
    this.state.continueSavedGame();
  }

  protected resetToMenu(): void {
    this.state.clearSavedGame();
    this.state.returnToMenu();
  }
}
