import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import type { Survivor } from '../../../core/models/entity.models';
import { SURVIVOR_CATALOG } from '../../../core/models/entity.models';
import type { DangerLevel } from '../../../core/models/game.models';
import type { SavedSurvivorProfile } from '../../../core/models/multiplayer.models';

@Component({
  selector: 'app-lobby-survivor-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './lobby-survivor-card.component.html',
  styleUrl: './lobby-survivor-card.component.css',
})
export class LobbySurvivorCardComponent {
  readonly survivor = input.required<Survivor>();
  readonly assignedToMe = input(false);
  readonly ownerName = input('Sin asignar');
  readonly unavailable = input(false);
  readonly ownerInactive = input(false);
  readonly startedMatch = input(false);
  readonly canClaim = input(false);
  readonly busy = input(false);
  readonly savedProgress = input<SavedSurvivorProfile | null>(null);
  readonly progressApplied = input(false);
  readonly canEdit = input(false);

  readonly claim = output<void>();
  readonly takeOver = output<void>();
  readonly release = output<void>();
  readonly toggleProgress = output<boolean>();
  readonly edit = output<void>();

  protected readonly role = computed(
    () => this.survivor().roleTitle ??
      SURVIVOR_CATALOG.find((profile) => profile.id === this.survivor().id)?.roleTitle ??
      SURVIVOR_CATALOG.find((profile) => profile.id === this.survivor().id)?.role ?? '',
  );
  protected readonly skillTiers: { key: DangerLevel; label: string }[] = [
    { key: 'BLUE', label: 'Azul' },
    { key: 'YELLOW', label: 'Amarillo' },
    { key: 'ORANGE', label: 'Naranja' },
    { key: 'RED', label: 'Rojo' },
  ];

  protected toggleAssignment(): void {
    if (this.busy()) return;
    if (this.startedMatch()) {
      if (this.assignedToMe()) return;
      if (this.unavailable()) {
        if (this.ownerInactive()) this.takeOver.emit();
        return;
      }
      if (this.canClaim()) this.claim.emit();
      return;
    }
    if (this.unavailable() || (!this.assignedToMe() && !this.canClaim())) return;
    if (this.assignedToMe()) this.release.emit();
    else this.claim.emit();
  }

  protected assignmentLabel(): string {
    if (this.startedMatch()) {
      if (this.assignedToMe()) return 'Controlas tú';
      if (this.unavailable()) return this.ownerInactive() ? 'Tomar Control' : 'Ocupado';
      return 'Reclamar';
    }
    if (this.assignedToMe()) return 'Liberar';
    if (this.unavailable()) return 'Ocupado';
    return this.canClaim() ? 'Controlar' : 'Cupo completo';
  }

  protected assignmentOwnerLabel(): string {
    if (!this.startedMatch()) {
      return this.ownerName() === 'Sin asignar'
        ? 'Sin asignar'
        : 'Controla: ' + this.ownerName();
    }
    if (this.assignedToMe()) return 'Controlado por ti';
    if (this.unavailable()) {
      return this.ownerInactive()
        ? `Desconectado · ${this.ownerName()}`
        : `Ocupado · ${this.ownerName()}`;
    }
    return 'Disponible';
  }

  protected tierSkillNames(tier: DangerLevel): string {
    return this.survivor().skillTree[tier].map((skill) => skill.name).join(' · ');
  }

  protected savedProfileLevel(xp: number): string {
    if (xp >= 43) return 'Rojo';
    if (xp >= 19) return 'Naranja';
    if (xp >= 7) return 'Amarillo';
    return 'Azul';
  }

  protected savedProfileSkills(profile: SavedSurvivorProfile): string {
    return profile.unlockedSkills.map((skill) => skill.name).join(' · ') || 'Sin habilidades';
  }

  protected savedProfileWeapons(profile: SavedSurvivorProfile): string {
    const weapons = [...profile.equipped, ...profile.backpack]
      .filter((weapon) => weapon !== null)
      .map((weapon) => weapon.name);
    return weapons.length ? weapons.join(' · ') : 'Sin armas guardadas';
  }
}
