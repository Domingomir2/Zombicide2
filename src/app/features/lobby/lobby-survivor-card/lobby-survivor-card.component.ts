import { Component, computed, input, output } from '@angular/core';
import type { Survivor } from '../../../core/models/entity.models';
import { SURVIVOR_CATALOG } from '../../../core/models/entity.models';
import type { DangerLevel } from '../../../core/models/game.models';
import type { SavedSurvivorProfile } from '../../../core/models/multiplayer.models';

@Component({
  selector: 'app-lobby-survivor-card',
  standalone: true,
  templateUrl: './lobby-survivor-card.component.html',
  styleUrl: './lobby-survivor-card.component.css',
})
export class LobbySurvivorCardComponent {
  readonly survivor = input.required<Survivor>();
  readonly assignedToMe = input(false);
  readonly ownerName = input('Sin asignar');
  readonly unavailable = input(false);
  readonly canClaim = input(false);
  readonly busy = input(false);
  readonly savedProgress = input<SavedSurvivorProfile | null>(null);
  readonly progressApplied = input(false);
  readonly canEdit = input(false);

  readonly claim = output<void>();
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
    if (this.busy() || this.unavailable() || (!this.assignedToMe() && !this.canClaim())) return;
    if (this.assignedToMe()) this.release.emit();
    else this.claim.emit();
  }

  protected assignmentLabel(): string {
    if (this.assignedToMe()) return 'Liberar';
    if (this.unavailable()) return 'Ocupado';
    return this.canClaim() ? 'Controlar' : 'Cupo completo';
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
