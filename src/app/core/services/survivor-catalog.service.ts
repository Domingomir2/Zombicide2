import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  SurvivorCatalogEntry,
  SurvivorPackId,
  SurvivorSkillTree,
} from '../models/entity.models';
import {
  SKILL_CATALOG,
  SURVIVOR_CATALOG,
  SURVIVOR_SKILL_TREES,
} from '../models/entity.models';
import type {
  SurvivorCatalogRow,
  SurvivorCatalogWrite,
} from '../models/multiplayer.models';
import { SupabaseSyncService } from './supabase-sync.service';

const EMPTY_SKILL_TREE: SurvivorSkillTree = {
  BLUE: [],
  YELLOW: [],
  ORANGE: [],
  RED: [],
};

const localEntry = (entry: SurvivorCatalogEntry): SurvivorCatalogEntry => ({
  ...structuredClone(entry),
  roleTitle: entry.roleTitle ?? entry.role,
  skillTree: structuredClone(
    entry.skillTree ?? SURVIVOR_SKILL_TREES[entry.id] ?? EMPTY_SKILL_TREE,
  ),
  passiveTraits: structuredClone(entry.passiveTraits ?? []),
  isCustom: false,
});

const fromRow = (row: SurvivorCatalogRow): SurvivorCatalogEntry => ({
  id: row.id,
  name: row.name,
  role: row.role_title,
  roleTitle: row.role_title,
  story: row.story ?? undefined,
  avatarImage: row.avatar_image ?? undefined,
  startingWeaponId: row.starting_weapon_id ?? undefined,
  maxHp: row.max_hp,
  packId: row.pack_id,
  passiveTraits: row.passive_traits ?? [],
  skillTree: row.skill_tree ?? EMPTY_SKILL_TREE,
  isCustom: row.is_custom,
});

@Injectable({ providedIn: 'root' })
export class SurvivorCatalogService {
  private readonly sync = inject(SupabaseSyncService);
  private readonly catalogState = signal<SurvivorCatalogEntry[]>(
    SURVIVOR_CATALOG.map(localEntry),
  );
  readonly catalog = this.catalogState.asReadonly();
  readonly loadError = signal('');
  readonly skillCatalog = SKILL_CATALOG;
  readonly packs = computed(() => [
    ...new Set(this.catalog().map((survivor) => survivor.packId)),
  ]);
  readonly survivorsByPack = computed(() => {
    const groups: Record<string, SurvivorCatalogEntry[]> = {};
    for (const survivor of this.catalog()) {
      (groups[survivor.packId] ??= []).push(survivor);
    }
    return groups;
  });

  survivorsForPack(packId: SurvivorPackId) {
    return computed(() => this.survivorsByPack()[packId] ?? []);
  }

  find(id: string): SurvivorCatalogEntry | undefined {
    return this.catalog().find((survivor) => survivor.id === id);
  }

  async loadCatalog(): Promise<void> {
    this.loadError.set('');
    if (!this.sync.isConfigured() || !this.sync.isAuthenticated) {
      this.catalogState.set(SURVIVOR_CATALOG.map(localEntry));
      return;
    }
    try {
      const cloudEntries = await this.sync.fetchSurvivorCatalog();
      const merged = new Map(
        SURVIVOR_CATALOG.map((entry) => [entry.id, localEntry(entry)]),
      );
      for (const row of cloudEntries) merged.set(row.id, fromRow(row));
      this.catalogState.set([...merged.values()]);
    } catch (error) {
      this.catalogState.set(SURVIVOR_CATALOG.map(localEntry));
      this.loadError.set(
        error instanceof Error
          ? `${error.message} Se usa el catálogo local.`
          : 'No se pudo cargar el catálogo de la nube. Se usa el catálogo local.',
      );
    }
  }

  cloneSurvivor(source: SurvivorCatalogEntry | string): SurvivorCatalogEntry {
    if (!this.sync.isSuperAdmin()) {
      throw new Error('Solo un superusuario puede clonar supervivientes.');
    }
    const profile = typeof source === 'string' ? this.find(source) : source;
    if (!profile) throw new Error('No se encontró el superviviente que se quiere clonar.');
    return {
      ...structuredClone(profile),
      id: `custom-${crypto.randomUUID()}`,
      name: `${profile.name} (clon)`,
      isCustom: true,
    };
  }

  async saveSurvivor(profile: SurvivorCatalogEntry): Promise<void> {
    const name = profile.name.trim();
    const roleTitle = (profile.roleTitle ?? profile.role).trim();
    const packId = profile.packId.trim();
    if (!profile.id.trim() || !name || !packId || !Number.isInteger(profile.maxHp) ||
      profile.maxHp < 1 || profile.maxHp > 10) {
      throw new Error('Completa un identificador, nombre, lote y PV válidos (1–10).');
    }
    const previous = this.find(profile.id);
    const isCustom = previous?.isCustom ?? profile.isCustom ?? true;
    const write: SurvivorCatalogWrite = {
      id: profile.id.trim(),
      name,
      role_title: roleTitle,
      story: profile.story?.trim() || null,
      max_hp: profile.maxHp,
      starting_weapon_id: profile.startingWeaponId || null,
      pack_id: packId,
      passive_traits: profile.passiveTraits ?? [],
      skill_tree: profile.skillTree ?? EMPTY_SKILL_TREE,
      avatar_image: profile.avatarImage ?? null,
      is_custom: isCustom,
    };
    const saved = fromRow(await this.sync.upsertSurvivorCatalog(write));
    this.catalogState.update((catalog) => [
      ...catalog.filter((entry) => entry.id !== saved.id),
      saved,
    ].sort((a, b) => a.packId.localeCompare(b.packId) || a.name.localeCompare(b.name)));
  }

  async deleteCustomSurvivor(id: string): Promise<void> {
    const profile = this.find(id);
    if (!profile?.isCustom) {
      throw new Error('Solo se pueden eliminar supervivientes personalizados.');
    }
    await this.sync.deleteCustomSurvivorFromCatalog(id);
    this.catalogState.update((catalog) => catalog.filter((entry) => entry.id !== id));
  }

  async seedBuiltInSurvivorsToCloud(): Promise<void> {
    await Promise.all(SURVIVOR_CATALOG.map((entry) =>
      this.sync.upsertSurvivorCatalog(this.toWrite(localEntry(entry))),
    ));
    await this.loadCatalog();
    if (this.loadError()) {
      throw new Error(this.loadError());
    }
  }

  private toWrite(profile: SurvivorCatalogEntry): SurvivorCatalogWrite {
    return {
      id: profile.id,
      name: profile.name,
      role_title: profile.roleTitle ?? profile.role,
      story: profile.story ?? null,
      max_hp: profile.maxHp,
      starting_weapon_id: profile.startingWeaponId ?? null,
      pack_id: profile.packId,
      passive_traits: profile.passiveTraits ?? [],
      skill_tree: profile.skillTree ?? EMPTY_SKILL_TREE,
      avatar_image: profile.avatarImage ?? null,
      is_custom: false,
    };
  }
}
