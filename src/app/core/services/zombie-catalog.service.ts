import { Injectable, Injector, inject, signal } from '@angular/core';
import type { Zombie, ZombieAbilityId, ZombieStats } from '../models/entity.models';
import { ZOMBIE_CATALOG } from '../models/entity.models';
import type { ZombieCatalogRow, ZombieCatalogWrite } from '../models/multiplayer.models';
import { SupabaseSyncService } from './supabase-sync.service';

const validAbilities = new Set<ZombieAbilityId>([
  'TOXIC_SPLASH',
  'RANGED_IMMUNE',
  'ARMORED_RANGED',
  'IGNORE_WALLS_MOVEMENT',
  'LOW_TARGET_PRIORITY',
  'REGENERATE_ROUND_END',
  'MOLOTOV_RESISTANT',
]);

const fromRow = (row: ZombieCatalogRow): ZombieStats => ({
  id: row.id,
  type: row.base_type,
  name: row.name,
  description: row.description,
  maxHp: row.max_hp,
  actionsPerTurn: row.actions_per_turn,
  minDamageRequired: row.min_damage_required,
  xpReward: row.xp_reward,
  spawnWeight: row.spawn_weight,
  specialAbilities: row.special_abilities.filter((ability) => validAbilities.has(ability)),
  avatarImage: row.avatar_image ?? undefined,
  badgeColor: row.badge_color,
  isBuiltIn: row.is_built_in,
});

@Injectable({ providedIn: 'root' })
export class ZombieCatalogService {
  private readonly injector = inject(Injector);
  private builtInCatalog: ZombieStats[] = Object.values(ZOMBIE_CATALOG);
  private get sync(): SupabaseSyncService {
    return this.injector.get(SupabaseSyncService);
  }
  private readonly catalogState = signal<ZombieStats[]>(this.builtInCatalog);
  readonly catalog = this.catalogState.asReadonly();
  readonly loadError = signal('');

  statsForZombie(zombie: Pick<Zombie, 'type' | 'catalogId'>): ZombieStats {
    return (
      this.catalog().find((enemy) => enemy.id === zombie.catalogId) ??
      this.catalog().find((enemy) => enemy.id === zombie.type) ??
      ZOMBIE_CATALOG[zombie.type]
    );
  }

  find(id: string): ZombieStats | undefined {
    return this.catalog().find((enemy) => enemy.id === id);
  }

  async loadCatalog(): Promise<void> {
    this.loadError.set('');
    let builtInZombies: ZombieStats[];
    try {
      builtInZombies = await this.loadBuiltInCatalog();
    } catch (error) {
      this.catalogState.set(this.builtInCatalog);
      this.loadError.set(
        error instanceof Error ? error.message : 'No se pudo cargar el catálogo local.',
      );
      return;
    }
    if (!this.sync.isConfigured() || !this.sync.isAuthenticated) {
      this.catalogState.set(builtInZombies);
      return;
    }
    try {
      const merged = new Map(builtInZombies.map((enemy) => [enemy.id, enemy]));
      for (const row of await this.sync.fetchZombieCatalog()) {
        merged.set(row.id, fromRow(row));
      }
      this.catalogState.set([...merged.values()].sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
      this.catalogState.set(builtInZombies);
      this.loadError.set(
        error instanceof Error
          ? `${error.message} (catálogo local).`
          : 'Sin conexión; se usa el catálogo local.',
      );
    }
  }

  cloneEnemy(source: ZombieStats | string): ZombieStats {
    this.requireSuperAdmin();
    const enemy = typeof source === 'string' ? this.find(source) : source;
    if (!enemy) throw new Error('No se encontró el enemigo que se quiere clonar.');
    return {
      ...structuredClone(enemy),
      id: `custom-${crypto.randomUUID()}`,
      name: `${enemy.name} (clon)`,
      isBuiltIn: false,
    };
  }

  async saveEnemy(enemy: ZombieStats): Promise<void> {
    this.requireSuperAdmin();
    const saved = fromRow(await this.sync.upsertZombieCatalog(this.toWrite(enemy)));
    this.catalogState.update((catalog) =>
      [...catalog.filter((entry) => entry.id !== saved.id), saved].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    );
  }

  async deleteCustomEnemy(id: string): Promise<void> {
    this.requireSuperAdmin();
    if (this.find(id)?.isBuiltIn !== false) {
      throw new Error('Solo se pueden eliminar enemigos personalizados.');
    }
    await this.sync.deleteCustomZombieFromCatalog(id);
    this.catalogState.update((catalog) => catalog.filter((entry) => entry.id !== id));
  }

  async seedBuiltInEnemiesToCloud(): Promise<void> {
    this.requireSuperAdmin();
    await Promise.all(
      (await this.loadBuiltInCatalog()).map((enemy) =>
        this.sync.upsertZombieCatalog(this.toWrite(enemy)),
      ),
    );
    await this.loadCatalog();
    if (this.loadError()) throw new Error(this.loadError());
  }

  private async loadBuiltInCatalog(): Promise<ZombieStats[]> {
    const { BUILT_IN_ZOMBIES } = await import('./zombie-catalog.data');
    this.builtInCatalog = BUILT_IN_ZOMBIES;
    return this.builtInCatalog;
  }

  private toWrite(enemy: ZombieStats): ZombieCatalogWrite {
    const id = enemy.id.trim();
    const name = enemy.name.trim();
    if (!id || !name) {
      throw new Error('ID y nombre obligatorios.');
    }
    const spawnWeight = enemy.spawnWeight ?? 0;
    if (
      !Number.isInteger(enemy.maxHp) ||
      enemy.maxHp < 1 ||
      enemy.maxHp > 10 ||
      !Number.isInteger(enemy.actionsPerTurn) ||
      enemy.actionsPerTurn < 1 ||
      enemy.actionsPerTurn > 4 ||
      !Number.isInteger(enemy.minDamageRequired) ||
      enemy.minDamageRequired < 1 ||
      enemy.minDamageRequired > 5 ||
      !Number.isInteger(enemy.xpReward) ||
      enemy.xpReward < 0 ||
      enemy.xpReward > 20 ||
      !Number.isInteger(spawnWeight) ||
      spawnWeight < 0 ||
      spawnWeight > 100
    ) {
      throw new Error('Revisa PV, acciones, daño, XP y peso.');
    }
    if (!/^#[0-9a-f]{6}$/i.test(enemy.badgeColor ?? '')) {
      throw new Error('Color hexadecimal no válido.');
    }
    if ((enemy.avatarImage?.length ?? 0) >= 80_000) {
      throw new Error('El retrato debe ocupar menos de 60 KB.');
    }
    return {
      id,
      base_type: enemy.type,
      name,
      description: enemy.description.trim(),
      max_hp: enemy.maxHp,
      actions_per_turn: enemy.actionsPerTurn,
      min_damage_required: enemy.minDamageRequired,
      xp_reward: enemy.xpReward,
      spawn_weight: spawnWeight,
      special_abilities: (enemy.specialAbilities ?? []).filter((ability) =>
        validAbilities.has(ability),
      ),
      avatar_image: enemy.avatarImage ?? null,
      badge_color: enemy.badgeColor ?? '#ef4444',
      is_built_in: enemy.isBuiltIn ?? false,
    };
  }

  private requireSuperAdmin(): void {
    if (!this.sync.isSuperAdmin()) {
      throw new Error('Esta operación está reservada a superusuarios.');
    }
  }
}
