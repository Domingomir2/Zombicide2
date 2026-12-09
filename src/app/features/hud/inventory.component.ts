import { Component, effect, inject, input, output, signal } from '@angular/core';
import type { Weapon } from '../../core/models/card.models';
import { GameStateService } from '../../core/services/game-state.service';

@Component({
  selector: 'app-inventory',
  standalone: true,
  templateUrl: './inventory.component.html',
  styleUrl: './inventory.component.css',
})
export class InventoryComponent {
  readonly open = input(false);
  readonly pendingWeapon = input<Weapon | null>(null);
  readonly pendingChoices = input<Weapon[]>([]);
  readonly closed = output<void>();
  protected readonly state = inject(GameStateService);
  protected readonly draft = signal<(Weapon | null)[]>([]);
  protected readonly selectedSlot = signal<number | null>(null);
  protected readonly errorMessage = signal('');

  constructor() {
    effect(() => {
      if (this.open()) this.resetDraft();
    });
  }

  protected selectSlot(slotIndex: number): void {
    const selected = this.selectedSlot();
    if (selected === null) {
      this.selectedSlot.set(slotIndex);
      return;
    }
    if (selected === slotIndex) {
      this.selectedSlot.set(null);
      return;
    }

    this.draft.update((slots) => {
      const next = [...slots];
      [next[selected], next[slotIndex]] = [next[slotIndex], next[selected]];
      return next;
    });
    this.selectedSlot.set(null);
    this.errorMessage.set('');
  }

  protected selectPendingChoice(weapon: Weapon): void {
    this.state.choosePendingFoundChoice(weapon.id);
    this.draft.update((slots) => {
      if (slots.length < 6) return [...slots, weapon];
      const next = [...slots];
      next[5] = weapon;
      return next;
    });
    this.selectedSlot.set(null);
    this.errorMessage.set('');
  }

  protected requestClose(): void {
    if (this.pendingWeapon()) {
      this.errorMessage.set('Asigna o descarta el objeto encontrado, o deshaz la acción.');
      return;
    }
    this.state.cancelFreeInventoryReorganization();
    this.closed.emit();
  }

  protected discardSelected(): void {
    const selected = this.selectedSlot();
    if (selected === null || !this.draft()[selected]) return;

    this.draft.update((slots) => slots.map((weapon, index) => index === selected ? null : weapon));
    this.selectedSlot.set(null);
    this.errorMessage.set('');
  }

  protected canDiscardSelected(): boolean {
    const selected = this.selectedSlot();
    return selected !== null && this.draft()[selected] !== null;
  }

  protected weaponTooltip(weapon: Weapon | null): string {
    if (!weapon) return 'Espacio vacío';
    const stats = `${weapon.name} · Rango: ${weapon.range[0]}-${weapon.range[1]} · Dados: ${weapon.dice} · Precisión: ${weapon.accuracy}+ · Daño: ${weapon.damage} · Ruido: ${weapon.isNoisy ? 'sí' : 'no'} · Abre puertas: ${weapon.canOpenDoors ? 'sí' : 'no'}`;
    return weapon.specialRule ? `${stats} · ${weapon.specialRule}` : stats;
  }

  protected canConfirm(): boolean {
    if (this.pendingWeapon()) {
      return this.draft().length === 6 && this.draft()[5] === null;
    }
    if (this.state.isFreeInventoryReorg()) return this.draft().length === 5;
    return this.state.activeSurvivor().actionsLeft >= 1;
  }

  protected undoPendingSearch(): void {
    if (!this.state.isFreeInventoryReorg() && !this.pendingWeapon()) return;
    const undoableActions = ['buscar equipo', 'recoger un objetivo'];
    if (!undoableActions.includes(this.state.nextUndoAction() ?? '')) return;
    if (this.state.undoLastAction()) this.closed.emit();
  }

  protected confirm(): void {
    const slots = this.draft();
    if (slots.length !== (this.pendingWeapon() ? 6 : 5)) return;
    if (this.pendingWeapon() && slots[5] !== null) {
      this.errorMessage.set('Mueve el arma encontrada a un espacio libre o descártala antes de confirmar.');
      return;
    }
    const equipped: [Weapon | null, Weapon | null] = [slots[0], slots[1]];
    const backpack = slots.slice(2, 5);
    if (!this.state.commitInventory(this.state.activeSurvivorId(), equipped, backpack)) {
      this.errorMessage.set(
        this.state.isFreeInventoryReorg()
          ? 'No se pudo guardar la distribución del inventario.'
          : 'No quedan acciones para reorganizar el inventario.',
      );
      return;
    }

    this.closed.emit();
  }

  private resetDraft(): void {
    const survivor = this.state.activeSurvivor();
    this.draft.set([
      ...survivor.equipped,
      ...survivor.backpack,
      ...(this.pendingWeapon() ? [this.pendingWeapon()] : []),
    ]);
    this.selectedSlot.set(null);
    this.errorMessage.set('');
  }
}
