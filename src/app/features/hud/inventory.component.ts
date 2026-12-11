import { Component, effect, inject, input, output, signal } from '@angular/core';
import type { Weapon } from '../../core/models/card.models';
import {
  normalizeHandInventory,
  weaponHandsRequired,
} from '../../core/models/weapon-inventory.utils';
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
    if (this.isBlockedHandSlot(slotIndex)) return;
    const selected = this.selectedSlot();
    if (selected === null) {
      this.selectedSlot.set(slotIndex);
      return;
    }
    if (selected === slotIndex) {
      this.selectedSlot.set(null);
      return;
    }

    const next = [...this.draft()];
    [next[selected], next[slotIndex]] = [next[slotIndex], next[selected]];
    const normalized = normalizeHandInventory(
      [next[0], next[1]],
      next.slice(2, 5),
    );
    if (!normalized) {
      this.selectedSlot.set(null);
      this.errorMessage.set(
        'No hay espacio en la mochila para liberar la otra mano. Libera un hueco primero.',
      );
      return;
    }
    this.draft.set([...normalized.equipped, ...normalized.backpack, ...next.slice(5)]);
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
    const stats = `${weapon.name} · Manos: ${this.handsBadge(weapon)} · Rango: ${weapon.range[0]}-${weapon.range[1]} · Dados: ${weapon.dice} · Precisión: ${weapon.accuracy}+ · Daño: ${weapon.damage} · Ruido: ${weapon.isNoisy ? 'sí' : 'no'} · Abre puertas: ${weapon.canOpenDoors ? 'sí' : 'no'}`;
    return weapon.specialRule ? `${stats} · ${weapon.specialRule}` : stats;
  }

  protected handsBadge(weapon: Weapon): string {
    return `${weaponHandsRequired(weapon)}M`;
  }

  protected isSecondHandOccupied(): boolean {
    const hands = this.draft().slice(0, 2);
    return hands[1] === null && hands.some(
      (weapon) => weaponHandsRequired(weapon) === 2,
    );
  }

  protected isBlockedHandSlot(slotIndex: number): boolean {
    return slotIndex === 1 && this.isSecondHandOccupied();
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
    const normalized = normalizeHandInventory(survivor.equipped, survivor.backpack);
    const equipped = normalized?.equipped ?? survivor.equipped;
    const backpack = normalized?.backpack ?? survivor.backpack;
    this.draft.set([
      ...equipped,
      ...backpack,
      ...(this.pendingWeapon() ? [this.pendingWeapon()] : []),
    ]);
    this.selectedSlot.set(null);
    this.errorMessage.set(
      normalized ? '' : 'Mochila llena: mueve o descarta un objeto para liberar la segunda mano.',
    );
  }
}
