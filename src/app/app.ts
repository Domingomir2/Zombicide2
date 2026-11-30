import { Component, inject, OnInit, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { GameStateService } from './core/services/game-state.service';
import { BoardComponent } from './features/board/board.component';
import { CombatService } from './core/services/combat.service';
import { AiDirectorService } from './core/services/ai-director.service';
import type { Weapon } from './core/models/card.models';
import type { DangerLevel, Mission } from './core/models/game.models';
import type { SkillId, Survivor } from './core/models/entity.models';
import { InventoryComponent } from './features/hud/inventory.component';
import { SurvivorSkillsComponent } from './features/hud/survivor-skills.component';
import { TradeComponent } from './features/hud/trade.component';

@Component({
  selector: 'app-root',
  imports: [BoardComponent, InventoryComponent, SurvivorSkillsComponent, TradeComponent],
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
  protected readonly inventoryOpen = signal(false);
  protected readonly inspectedSurvivorId = signal<string | null>(null);
  protected readonly tradeOpen = signal(false);

  protected setBoardZoom(delta: number): void {
    this.boardZoom.update((zoom) => Math.min(180, Math.max(60, zoom + delta)));
  }

  protected onBoardWheel(event: WheelEvent): void {
    event.preventDefault();
    this.setBoardZoom(event.deltaY < 0 ? 10 : -10);
  }

  ngOnInit(): void {
    this.http.get<Mission[]>('missions.json').subscribe({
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

  protected inspectFromHud(survivorId: string): void {
    if (this.state.survivorNeedingLevelUp()) return;
    this.state.activateSurvivor(survivorId);
    this.inspectedSurvivorId.set(survivorId);
  }

  protected inspectSurvivor(survivorId: string): void {
    this.inspectedSurvivorId.set(survivorId);
  }

  protected inspectedSurvivor(): Survivor | null {
    return this.state.survivors().find(
      (survivor) => survivor.id === this.inspectedSurvivorId(),
    ) ?? null;
  }

  protected chooseLevelUpSkill(skillId: SkillId): void {
    const survivor = this.state.survivorNeedingLevelUp();
    if (survivor) this.state.chooseLevelUpSkill(survivor.id, skillId);
  }

  protected confirmTrade(trade: {
    survivorSlots: (Weapon | null)[];
    partnerSlots: (Weapon | null)[];
  }): void {
    const partner = this.state.nearbySurvivor();
    if (!partner) return;
    if (
      this.state.commitTrade(
        this.state.activeSurvivorId(),
        partner.id,
        trade.survivorSlots,
        trade.partnerSlots,
      )
    ) {
      this.tradeOpen.set(false);
    } else {
      this.state.addCombatLog('No se pudo completar el intercambio; comprueba la zona y las acciones disponibles.');
    }
  }

  protected weaponTooltip(weapon: Weapon): string {
    return `${weapon.name} · Rango: ${weapon.range[0]}-${weapon.range[1]} · Dados: ${weapon.dice} · Precisión: ${weapon.accuracy}+ · Daño: ${weapon.damage} · Ruido: ${weapon.isNoisy ? 'sí' : 'no'} · Abre puertas: ${weapon.canOpenDoors ? 'sí' : 'no'}`;
  }

  protected dangerLabel(level: DangerLevel): string {
    return { BLUE: 'Azul', YELLOW: 'Amarillo', ORANGE: 'Naranja', RED: 'Rojo' }[level];
  }

  protected attack(): void {
    const survivor = this.state.activeSurvivor();
    const equipped = survivor.equipped.filter((weapon): weapon is Weapon => weapon !== null);
    const weapon =
      equipped.find((item) => item.id === this.selectedWeapon()?.id) ?? equipped[0];
    if (!weapon) return;

    if (this.combat.getValidTargetZones(weapon, survivor).length === 0) {
      this.state.addCombatLog(`No hay zombis en rango y con línea de visión para ${weapon.name}.`);
      return;
    }

    if (this.state.beginTargeting(weapon)) {
      this.state.addCombatLog(`${survivor.name} apunta con ${weapon.name}. Selecciona una zona.`);
    }
  }

  protected cancelAttack(): void {
    this.state.cancelTargeting();
  }

  protected search(): void {
    const foundWeapon = this.state.searchBuilding();
    if (!foundWeapon) {
      this.state.addCombatLog('La búsqueda no encuentra ningún objeto válido.');
      return;
    }
    if (this.state.pendingFoundItem()) this.inventoryOpen.set(true);
  }

  protected makeNoise(): void {
    this.state.makeNoise();
  }

  protected canSearch(): boolean {
    const survivor = this.state.activeSurvivor();
    const zone = this.state.zones().find((candidate) => candidate.id === survivor.zoneId);
    return (
      this.state.phase() === 'PLAYERS' &&
      this.state.status() === 'PLAYING' &&
      zone?.type === 'BUILDING' &&
      !survivor.hasSearchedThisTurn &&
      (survivor.actionsLeft > 0 || survivor.unlockedSkills.some((skill) => skill.id === 'FREE_SEARCH')) &&
      !this.state.survivorNeedingLevelUp() &&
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
    if (this.state.pendingFoundItem()) this.inventoryOpen.set(true);
  }

  protected resetToMenu(): void {
    this.state.clearSavedGame();
    this.state.returnToMenu();
  }
}
