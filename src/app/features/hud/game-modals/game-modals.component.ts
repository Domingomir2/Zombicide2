import { ChangeDetectionStrategy, Component, computed, effect, inject, output, signal } from '@angular/core';
import type { DangerLevel } from '../../../core/models/game.models';
import type { SkillId, Survivor } from '../../../core/models/entity.models';
import type { Weapon } from '../../../core/models/card.models';
import { GameStateService } from '../../../core/services/game-state.service';
import { SupabaseSyncService } from '../../../core/services/supabase-sync.service';
import { InventoryComponent } from '../inventory.component';
import { TradeComponent } from '../trade.component';
import { SurvivorSkillsComponent } from '../survivor-skills.component';

@Component({
  selector: 'app-game-modals',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [InventoryComponent, TradeComponent, SurvivorSkillsComponent],
  templateUrl: './game-modals.component.html',
  styleUrl: './game-modals.component.css',
})
export class GameModalsComponent {
  readonly state = inject(GameStateService);
  readonly supabaseSync = inject(SupabaseSyncService);
  readonly lobbyRequested = output<void>();
  readonly inventoryOpen = signal(false);
  readonly tradeOpen = signal(false);
  readonly tradePartnerId = signal<string | null>(null);
  readonly selectedTradePartner = computed(() => {
    const partners = this.state.tradePartners();
    return partners.find((partner) => partner.id === this.tradePartnerId()) ??
      partners[0] ??
      null;
  });
  readonly inspectedSurvivorId = signal<string | null>(null);
  readonly finishedGameExitOpen = signal(false);
  readonly finishedGameExitBusy = signal(false);
  readonly finishedGameExitError = signal('');
  readonly teamZombieKills = computed(() =>
    this.state.survivors().reduce((total, survivor) => total + survivor.stats.zombiesKilled, 0),
  );
  readonly matchMvpId = computed(() => {
    const mvp = this.state.survivors().reduce<Survivor | null>((current, survivor) => {
      if (
        !current ||
        survivor.stats.zombiesKilled > current.stats.zombiesKilled ||
        (survivor.stats.zombiesKilled === current.stats.zombiesKilled &&
          survivor.stats.xpEarned > current.stats.xpEarned)
      ) return survivor;
      return current;
    }, null);
    return mvp && mvp.stats.zombiesKilled > 0 ? mvp.id : null;
  });

  constructor() {
    effect(() => {
      if (
        (this.state.pendingFoundItem() || this.state.isFreeInventoryReorg()) &&
        this.state.canControlSurvivor(this.state.activeSurvivorId())
      ) {
        this.inventoryOpen.set(true);
      }
    });
  }

  openInventory(): void {
    this.inventoryOpen.set(true);
  }

  openTrade(): void {
    const partner = this.state.tradePartners()[0];
    if (!partner) return;
    this.tradePartnerId.set(partner.id);
    this.tradeOpen.set(true);
  }

  selectTradePartner(partnerId: string): void {
    if (this.state.tradePartners().some((partner) => partner.id === partnerId)) {
      this.tradePartnerId.set(partnerId);
    }
  }

  openLobbyHandled(): void {
    this.inventoryOpen.set(false);
    this.inspectedSurvivorId.set(null);
    this.tradeOpen.set(false);
  }

  inspectSurvivor(survivorId: string): void {
    this.inspectedSurvivorId.set(survivorId);
  }

  protected inspectedSurvivor(): Survivor | null {
    return this.state.survivors().find((survivor) => survivor.id === this.inspectedSurvivorId()) ?? null;
  }

  protected survivorName(survivorId: string): string {
    return this.state.survivors().find((survivor) => survivor.id === survivorId)?.name ?? 'El equipo';
  }

  protected survivorForDamage(survivorId: string): Survivor | null {
    return this.state.survivors().find((survivor) => survivor.id === survivorId) ?? null;
  }

  protected allocatedDamage(survivorId: string): number {
    return this.state.pendingDamage()?.allocations[survivorId] ?? 0;
  }

  protected totalAllocatedDamage(): number {
    const pending = this.state.pendingDamage();
    return pending
      ? Object.values(pending.allocations).reduce((total, amount) => total + amount, 0)
      : 0;
  }

  protected remainingDamage(): number {
    const pending = this.state.pendingDamage();
    return pending ? pending.totalDamage - this.totalAllocatedDamage() : 0;
  }

  protected canAddDamage(survivorId: string): boolean {
    const pending = this.state.pendingDamage();
    const survivor = this.survivorForDamage(survivorId);
    return Boolean(
      pending &&
      survivor &&
      survivor.hp > this.allocatedDamage(survivorId) &&
      this.totalAllocatedDamage() < pending.totalDamage,
    );
  }

  protected adjustDamage(survivorId: string, change: -1 | 1): void {
    this.state.adjustDamageAllocation(survivorId, change);
  }

  protected confirmDamage(): void {
    const pending = this.state.pendingDamage();
    if (!pending) return;
    if (!this.state.confirmDamageAllocation(pending.allocations)) {
      this.state.addCombatLog('No se pudo confirmar el reparto de heridas; revisa las asignaciones.');
    }
  }

  protected chooseLevelUpSkill(skillId: SkillId): void {
    const survivor = this.state.survivorNeedingLevelUp();
    if (survivor) this.state.chooseLevelUpSkill(survivor.id, skillId);
  }

  protected confirmTrade(trade: {
    partnerId: string;
    survivorSlots: (Weapon | null)[];
    partnerSlots: (Weapon | null)[];
  }): void {
    if (!this.state.commitTrade(
      this.state.activeSurvivorId(),
      trade.partnerId,
      trade.survivorSlots,
      trade.partnerSlots,
    )) {
      this.state.addCombatLog('No se pudo completar el intercambio; comprueba la zona y las acciones disponibles.');
      return;
    }
    this.tradeOpen.set(false);
  }

  protected survivorDangerLevel(survivor: Survivor): DangerLevel {
    if (survivor.xp >= 43) return 'RED';
    if (survivor.xp >= 19) return 'ORANGE';
    if (survivor.xp >= 7) return 'YELLOW';
    return 'BLUE';
  }

  protected dangerLabel(level: DangerLevel): string {
    return { BLUE: 'Azul', YELLOW: 'Amarillo', ORANGE: 'Naranja', RED: 'Rojo' }[level];
  }

  protected showFinishedGameExitConfirmation(): void {
    this.finishedGameExitError.set('');
    this.finishedGameExitOpen.set(true);
  }

  protected cancelFinishedGameExit(): void {
    if (!this.finishedGameExitBusy()) this.finishedGameExitOpen.set(false);
  }

  protected async closeFinishedGameAndExit(): Promise<void> {
    if (this.finishedGameExitBusy()) return;
    this.finishedGameExitBusy.set(true);
    this.finishedGameExitError.set('');
    try {
      if (this.supabaseSync.isInSession()) await this.supabaseSync.deleteFinishedGame();
      else {
        this.state.clearSavedGame();
        this.state.returnToMenu();
      }
      this.finishedGameExitOpen.set(false);
      this.lobbyRequested.emit();
    } catch (error) {
      this.finishedGameExitError.set(error instanceof Error ? error.message : 'No se pudo cerrar la partida.');
    } finally {
      this.finishedGameExitBusy.set(false);
    }
  }

  protected async leaveFinishedGameForOthers(): Promise<void> {
    if (this.finishedGameExitBusy() || !this.supabaseSync.isInSession() || !this.supabaseSync.presenceReady() || this.supabaseSync.connectedOthersCount() === 0) return;
    this.finishedGameExitBusy.set(true);
    this.finishedGameExitError.set('');
    try {
      await this.supabaseSync.leaveGame();
      this.finishedGameExitOpen.set(false);
      this.lobbyRequested.emit();
    } catch (error) {
      this.finishedGameExitError.set(error instanceof Error ? error.message : 'No se pudo salir de la partida.');
    } finally {
      this.finishedGameExitBusy.set(false);
    }
  }
}
