import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  Skill,
  SurvivorCatalogEntry,
  SurvivorSkillTree,
} from '../../core/models/entity.models';
import { SKILL_CATALOG, SKILL_TIER_CATALOG } from '../../core/models/entity.models';
import { WEAPON_CATALOG } from '../../core/models/card.models';
import {
  MissionStoryAiService,
  type MissionStoryProvider,
} from '../../core/services/mission-story-ai.service';
import { SurvivorCatalogService } from '../../core/services/survivor-catalog.service';
import { SkillGlossaryModalComponent } from '../hud/skill-glossary-modal/skill-glossary-modal.component';
import { compressSurvivorAvatar } from './survivor-avatar.util';
import {
  createBlankSurvivorProfile,
  createEmptySkillTree,
} from './survivor-editor.utils';

@Component({
  selector: 'app-survivor-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SkillGlossaryModalComponent],
  templateUrl: './survivor-editor.component.html',
  styleUrl: './survivor-editor.component.css',
})
export class SurvivorEditorComponent {
  readonly profile = input<SurvivorCatalogEntry | null>(null);
  readonly lockedSurvivorIds = input<ReadonlySet<string>>(new Set());
  readonly saved = output<void>();
  readonly deleted = output<void>();
  readonly cancelled = output<void>();
  protected readonly catalogService = inject(SurvivorCatalogService);
  private readonly storyAi = inject(MissionStoryAiService);
  protected readonly weapons = WEAPON_CATALOG;
  protected readonly skills = SKILL_CATALOG;
  protected readonly tierSkills = SKILL_TIER_CATALOG;
  protected readonly tiers = [
    { id: 'BLUE', label: 'Azul' },
    { id: 'YELLOW', label: 'Amarillo' },
    { id: 'ORANGE', label: 'Naranja' },
    { id: 'RED', label: 'Rojo' },
  ] as const;
  protected readonly draft = signal<SurvivorCatalogEntry>(createBlankSurvivorProfile());
  protected readonly templateId = signal('');
  protected readonly busy = signal(false);
  protected readonly message = signal('');
  protected readonly isGeneratingStory = signal(false);
  protected readonly storyGenerationSource = signal<MissionStoryProvider | null>(null);
  protected readonly storyGenerationNotice = signal('');
  protected readonly skillGlossaryOpen = signal(false);

  constructor() {
    effect(() => {
      const profile = this.profile();
      this.draft.set(profile ? structuredClone(profile) : createBlankSurvivorProfile());
      this.clearStoryGenerationStatus();
    });
  }

  protected updateText(field: 'name' | 'roleTitle' | 'story' | 'packId', event: Event): void {
    if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) return;
    this.clearStoryGenerationStatus();
    const value = event.target.value;
    this.draft.update((draft) => ({
      ...draft,
      [field]: value,
      ...(field === 'roleTitle' ? { role: value } : {}),
    }));
  }

  protected createNew(): void {
    this.draft.set(createBlankSurvivorProfile());
    this.message.set('');
    this.clearStoryGenerationStatus();
  }

  protected skillsForTier(tier: string): Skill[] {
    return this.tierSkills.filter((skill) => skill.tier === tier);
  }

  protected updateNumber(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    this.draft.update((draft) => ({ ...draft, maxHp: target.valueAsNumber }));
  }

  protected updateWeapon(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    this.clearStoryGenerationStatus();
    this.draft.update((draft) => ({
      ...draft,
      startingWeaponId: target.value || undefined,
    }));
  }

  protected chooseTemplate(event: Event): void {
    if (event.target instanceof HTMLSelectElement) this.templateId.set(event.target.value);
  }

  protected cloneTemplate(): void {
    const profile = this.catalogService.find(this.templateId());
    if (!profile) return;
    this.draft.set(this.catalogService.cloneSurvivor(profile));
    this.message.set('Plantilla clonada. Guarda los cambios para publicarla.');
    this.clearStoryGenerationStatus();
  }

  protected async generateStory(): Promise<void> {
    if (this.isGeneratingStory() || this.busy()) return;
    this.isGeneratingStory.set(true);
    this.clearStoryGenerationStatus();
    this.message.set('');
    try {
      const result = await firstValueFrom(
        this.storyAi.generateSurvivorStory(structuredClone(this.draft())),
      );
      this.draft.update((draft) => ({ ...draft, story: result.story }));
      this.storyGenerationSource.set(result.provider);
      this.storyGenerationNotice.set(result.message);
    } catch (error) {
      this.message.set(
        error instanceof Error ? error.message : 'No se pudo generar la biografía del superviviente.',
      );
    } finally {
      this.isGeneratingStory.set(false);
    }
  }

  private clearStoryGenerationStatus(): void {
    this.storyGenerationSource.set(null);
    this.storyGenerationNotice.set('');
  }

  protected isSkillSelected(tier: keyof SurvivorSkillTree, skill: Skill): boolean {
    return this.draft().skillTree?.[tier].some((candidate) => candidate.id === skill.id) ?? false;
  }

  protected toggleSkill(tier: keyof SurvivorSkillTree, skill: Skill, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    this.clearStoryGenerationStatus();
    this.draft.update((draft) => {
      const tree = draft.skillTree ?? createEmptySkillTree();
      const updated = {
        BLUE: tree.BLUE.filter((item) => item.id !== skill.id),
        YELLOW: tree.YELLOW.filter((item) => item.id !== skill.id),
        ORANGE: tree.ORANGE.filter((item) => item.id !== skill.id),
        RED: tree.RED.filter((item) => item.id !== skill.id),
      };
      if (target.checked) updated[tier] = [...updated[tier], { ...skill, tier }];
      return { ...draft, skillTree: updated };
    });
  }

  protected isTraitSelected(skill: Skill): boolean {
    return this.draft().passiveTraits?.some((candidate) => candidate.id === skill.id) ?? false;
  }

  protected toggleTrait(skill: Skill, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    this.clearStoryGenerationStatus();
    this.draft.update((draft) => ({
      ...draft,
      passiveTraits: target.checked
        ? [...(draft.passiveTraits ?? []), skill]
        : (draft.passiveTraits ?? []).filter((item) => item.id !== skill.id),
    }));
  }

  protected async readAvatar(event: Event): Promise<void> {
    if (!(event.target instanceof HTMLInputElement)) return;
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.message.set('Selecciona un archivo de imagen válido.');
      return;
    }
    try {
      const image = await compressSurvivorAvatar(file);
      this.draft.update((draft) => ({ ...draft, avatarImage: image }));
      this.message.set('Retrato optimizado.');
    } catch (error) {
      this.message.set(error instanceof Error ? error.message : 'No se pudo procesar la imagen.');
    }
  }

  protected async save(): Promise<void> {
    this.busy.set(true);
    this.message.set('');
    try {
      await this.catalogService.saveSurvivor(this.draft());
      this.saved.emit();
    } catch (error) {
      this.message.set(error instanceof Error ? error.message : 'No se pudo guardar el superviviente.');
    } finally {
      this.busy.set(false);
    }
  }

  protected async delete(): Promise<void> {
    if (!this.canDeleteDraft()) return;
    this.busy.set(true);
    this.message.set('');
    try {
      await this.catalogService.deleteCustomSurvivor(this.draft().id);
      this.deleted.emit();
    } catch (error) {
      this.message.set(error instanceof Error ? error.message : 'No se pudo eliminar el superviviente.');
    } finally {
      this.busy.set(false);
    }
  }

  protected canDeleteDraft(): boolean {
    const id = this.draft().id;
    return this.catalogService.find(id)?.isCustom === true &&
      !this.lockedSurvivorIds().has(id);
  }

  protected async seedBase(): Promise<void> {
    this.busy.set(true);
    this.message.set('');
    try {
      await this.catalogService.seedBuiltInSurvivorsToCloud();
      this.message.set('Catálogo base sincronizado con la nube.');
    } catch (error) {
      this.message.set(error instanceof Error ? error.message : 'No se pudo sincronizar el catálogo base.');
    } finally {
      this.busy.set(false);
    }
  }

}
