import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import type { ZombieAbilityId, ZombieStats } from '../../core/models/entity.models';
import type { ZombieType } from '../../core/models/game.models';
import { ZombieCatalogService } from '../../core/services/zombie-catalog.service';
import { compressSurvivorAvatar } from '../survivor-editor/survivor-avatar.util';

const createDraft = (): ZombieStats => ({
  id: `custom-${crypto.randomUUID()}`,
  type: 'WALKER',
  name: 'Nuevo enemigo',
  description: '',
  maxHp: 1,
  actionsPerTurn: 1,
  minDamageRequired: 1,
  xpReward: 1,
  spawnWeight: 0,
  specialAbilities: [],
  badgeColor: '#ef4444',
  isBuiltIn: false,
});

const ABILITIES = [
  { id: 'TOXIC_SPLASH', label: 'Salpicadura tóxica' },
  { id: 'RANGED_IMMUNE', label: 'Inmune a distancia' },
  { id: 'ARMORED_RANGED', label: 'Blindaje contra daño 1 a distancia' },
  { id: 'IGNORE_WALLS_MOVEMENT', label: 'Ignora muros al moverse' },
  { id: 'LOW_TARGET_PRIORITY', label: 'Prioridad baja como objetivo' },
  { id: 'REGENERATE_ROUND_END', label: 'Regenera 1 PV al final de fase' },
  { id: 'MOLOTOV_RESISTANT', label: 'Resiste el Cóctel Molotov' },
] as const satisfies readonly { id: ZombieAbilityId; label: string }[];

@Component({
  selector: 'app-zombie-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './zombie-editor.component.html',
  styleUrl: './zombie-editor.component.css',
})
export class ZombieEditorComponent {
  protected readonly catalog = inject(ZombieCatalogService);
  protected readonly draft = signal<ZombieStats>(createDraft());
  protected readonly selectedId = signal('');
  protected readonly abilities = ABILITIES;
  protected readonly saving = signal(false);
  protected readonly syncing = signal(false);
  protected readonly errorMessage = signal('');
  protected readonly canDelete = computed(
    () => this.catalog.find(this.draft().id)?.isBuiltIn === false,
  );
  readonly cancelled = output<void>();

  constructor() {
    const first = this.catalog.catalog()[0];
    if (first) this.selectEnemy(first.id);
  }

  protected selectEnemy(id: string): void {
    this.selectedId.set(id);
    this.draft.set(id ? structuredClone(this.catalog.find(id) ?? createDraft()) : createDraft());
    this.errorMessage.set('');
  }

  protected selectEnemyFromEvent(event: Event): void {
    this.selectEnemy((event.target as HTMLSelectElement).value);
  }

  protected createEnemy(): void {
    this.selectedId.set('');
    this.draft.set(createDraft());
    this.errorMessage.set('');
  }

  protected cloneEnemy(): void {
    try {
      const clone = this.catalog.cloneEnemy(this.draft());
      this.selectedId.set('');
      this.draft.set(clone);
      this.errorMessage.set('');
    } catch (error) {
      this.showError(error);
    }
  }

  protected setText(field: 'name' | 'description', event: Event): void {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.draft.update((enemy) => ({ ...enemy, [field]: value }));
  }

  protected setNumber(
    field: 'maxHp' | 'actionsPerTurn' | 'minDamageRequired' | 'xpReward' | 'spawnWeight',
    event: Event,
  ): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.draft.update((enemy) => ({ ...enemy, [field]: Number.isFinite(value) ? value : 0 }));
  }

  protected setType(event: Event): void {
    this.draft.update((enemy) => ({
      ...enemy,
      type: (event.target as HTMLSelectElement).value as ZombieType,
    }));
  }

  protected setBadgeColor(event: Event): void {
    const badgeColor = (event.target as HTMLInputElement).value;
    this.draft.update((enemy) => ({ ...enemy, badgeColor }));
  }

  protected toggleAbility(ability: ZombieAbilityId, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.draft.update((enemy) => {
      const current = enemy.specialAbilities ?? [];
      return {
        ...enemy,
        specialAbilities: checked
          ? [...new Set([...current, ability])]
          : current.filter((entry) => entry !== ability),
      };
    });
  }

  protected async uploadAvatar(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const avatarImage = await compressSurvivorAvatar(file);
      this.draft.update((enemy) => ({ ...enemy, avatarImage }));
      this.errorMessage.set('');
    } catch (error) {
      this.showError(error);
    } finally {
      input.value = '';
    }
  }

  protected removeAvatar(): void {
    this.draft.update((enemy) => ({ ...enemy, avatarImage: undefined }));
  }

  protected async saveEnemy(): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set('');
    try {
      await this.catalog.saveEnemy(this.draft());
      this.selectedId.set(this.draft().id);
    } catch (error) {
      this.showError(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async deleteEnemy(): Promise<void> {
    if (!this.canDelete()) return;
    this.errorMessage.set('');
    try {
      await this.catalog.deleteCustomEnemy(this.draft().id);
      this.createEnemy();
    } catch (error) {
      this.showError(error);
    }
  }

  protected async seedBuiltIns(): Promise<void> {
    this.syncing.set(true);
    this.errorMessage.set('');
    try {
      await this.catalog.seedBuiltInEnemiesToCloud();
    } catch (error) {
      this.showError(error);
    } finally {
      this.syncing.set(false);
    }
  }

  private showError(error: unknown): void {
    this.errorMessage.set(
      error instanceof Error ? error.message : 'No se pudo completar la operación.',
    );
  }
}
