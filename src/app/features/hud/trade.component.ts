import { Component, effect, input, output, signal } from '@angular/core';
import type { Weapon } from '../../core/models/card.models';
import type { Survivor } from '../../core/models/entity.models';

@Component({
  selector: 'app-trade',
  standalone: true,
  templateUrl: './trade.component.html',
  styleUrl: './trade.component.css',
})
export class TradeComponent {
  readonly survivor = input.required<Survivor>();
  readonly partner = input.required<Survivor>();
  readonly tradePartners = input.required<Survivor[]>();
  readonly closed = output<void>();
  readonly partnerSelected = output<string>();
  readonly confirmed = output<{
    partnerId: string;
    survivorSlots: (Weapon | null)[];
    partnerSlots: (Weapon | null)[];
  }>();
  protected readonly survivorSlots = signal<(Weapon | null)[]>([]);
  protected readonly partnerSlots = signal<(Weapon | null)[]>([]);
  protected readonly selectedSlot = signal<number | null>(null);

  constructor() {
    effect(() => {
      this.survivorSlots.set([...this.survivor().equipped, ...this.survivor().backpack]);
      this.partnerSlots.set([...this.partner().equipped, ...this.partner().backpack]);
      this.selectedSlot.set(null);
    });
  }

  protected selectPartner(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.partnerSelected.emit(event.target.value);
    }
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

    const nextSurvivor = [...this.survivorSlots()];
    const nextPartner = [...this.partnerSlots()];
    const survivorOffset = nextSurvivor.length;
    const getWeapon = (index: number) => index < survivorOffset
      ? nextSurvivor[index]
      : nextPartner[index - survivorOffset];
    const firstWeapon = getWeapon(selected);
    const secondWeapon = getWeapon(slotIndex);
    if (selected < survivorOffset) nextSurvivor[selected] = secondWeapon;
    else nextPartner[selected - survivorOffset] = secondWeapon;
    if (slotIndex < survivorOffset) nextSurvivor[slotIndex] = firstWeapon;
    else nextPartner[slotIndex - survivorOffset] = firstWeapon;
    this.survivorSlots.set(nextSurvivor);
    this.partnerSlots.set(nextPartner);
    this.selectedSlot.set(null);
  }

  protected tooltip(weapon: Weapon | null): string {
    if (!weapon) return 'Espacio vacío';
    return `${weapon.name} · Rango ${weapon.range[0]}-${weapon.range[1]} · ${weapon.dice} dado(s) · Precisión ${weapon.accuracy}+ · Daño ${weapon.damage}`;
  }
}
