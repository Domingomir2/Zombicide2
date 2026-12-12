import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CombatService } from '../../core/services/combat.service';
import type { TacticalColor, Zone } from '../../core/models/board.models';
import type { Survivor, Zombie, ZombieStats } from '../../core/models/entity.models';
import type { ZombieType } from '../../core/models/game.models';
import type { Vehicle } from '../../core/models/game.models';
import { BoardService } from '../../core/services/board.service';
import { GameStateService } from '../../core/services/game-state.service';
import { AiDirectorService } from '../../core/services/ai-director.service';
import { ZombieCatalogService } from '../../core/services/zombie-catalog.service';
import { ZoneMarkerComponent, type VehicleOccupantMarker } from './zone-marker/zone-marker.component';

interface ZombieGroup {
  key: string;
  type: ZombieType;
  count: number;
  zombies: Zombie[];
  stats: ZombieStats;
}

interface InspectedZombieGroup {
  zoneId: string;
  key: string;
}

interface DoorIndicator {
  targetZoneId: string;
  edge: 'TOP' | 'BOTTOM' | 'LEFT' | 'RIGHT';
  isOpen: boolean;
  color: TacticalColor;
  locked: boolean;
}

const ZOMBIE_TYPE_ORDER: ZombieType[] = [
  'WALKER',
  'RUNNER',
  'FATTY',
  'ABOMINATION',
];
const CELL_OPACITY_STORAGE_KEY = 'dead_sector_board_cell_opacity';

@Component({
  selector: 'app-board',
  standalone: true,
  imports: [ZoneMarkerComponent],
  templateUrl: './board.component.html',
  styleUrls: [
    './board.component.css',
    './board-zones.component.css',
    './board-zone-details.component.css',
    './board-survivors.component.css',
    './board-zombies.component.css',
  ],
})
export class BoardComponent {
  protected readonly state = inject(GameStateService);
  protected readonly boardService = inject(BoardService);
  private readonly aiDirector = inject(AiDirectorService);
  protected readonly zombieCatalog = inject(ZombieCatalogService);
  protected readonly combat = inject(CombatService);
  protected readonly inspectedZombieGroupKey = signal<InspectedZombieGroup | null>(null);
  readonly zoom = input(1);
  readonly cellOpacity = signal(this.initialCellOpacity());
  readonly cellOpacityPercent = computed(() => Math.round(this.cellOpacity() * 100));
  readonly survivorSelected = output<string>();

  setCellOpacity(value: number): void {
    const opacity = this.normalizeCellOpacity(value);
    this.cellOpacity.set(opacity);
    localStorage.setItem(CELL_OPACITY_STORAGE_KEY, String(opacity));
  }

  protected survivorsInZone(zoneId: string): Survivor[] {
    return this.state
      .survivors()
      .filter((survivor) =>
        survivor.zoneId === zoneId && !this.state.isSurvivorInVehicle(survivor.id),
      );
  }

  protected vehiclesInZone(zoneId: string): Vehicle[] {
    return this.state.vehicles().filter((vehicle) => vehicle.zoneId === zoneId);
  }

  protected vehicleOccupants(vehicle: Vehicle): VehicleOccupantMarker[] {
    const occupantIds = [
      ...(vehicle.driverSurvivorId ? [vehicle.driverSurvivorId] : []),
      ...vehicle.passengerSurvivorIds,
    ];
    return occupantIds.flatMap((id) => {
      const survivor = this.state.survivors().find((candidate) => candidate.id === id);
      return survivor
        ? [{ name: survivor.name, isDriver: vehicle.driverSurvivorId === survivor.id }]
        : [];
    });
  }

  protected boardGridSize(): number {
    return Math.max(
      1,
      ...this.state.zones().map((zone) => Math.max(zone.x + 1, zone.y + 1)),
    );
  }

  protected inspectSurvivor(event: MouseEvent, survivor: Survivor): void {
    event.stopPropagation();
    this.survivorSelected.emit(survivor.id);
  }

  protected survivorTitle(survivor: Survivor): string {
    const details = [`${survivor.hp}/${survivor.maxHp} HP`];
    if (survivor.id === this.state.activeSurvivorId()) details.push('Turno activo');
    const playerName = this.state.playerNameForSurvivor(survivor.id);
    if (playerName) details.push(`Controla: ${playerName}`);
    return `Inspeccionar a ${survivor.name} · ${details.join(' · ')}`;
  }

  protected zombieGroups(zoneId: string): ZombieGroup[] {
    const zombiesByCatalogId = new Map<string, Zombie[]>();
    for (const zombie of this.state.zombies()) {
      if (zombie.zoneId !== zoneId) continue;
      const key = zombie.catalogId ?? zombie.type;
      const group = zombiesByCatalogId.get(key) ?? [];
      group.push(zombie);
      zombiesByCatalogId.set(key, group);
    }

    return Array.from(zombiesByCatalogId, ([key, zombies]) => {
      const firstZombie = zombies[0];
      if (!firstZombie) return null;
      return {
        key,
        type: firstZombie.type,
        count: zombies.length,
        zombies,
        stats: this.zombieCatalog.statsForZombie(firstZombie),
      };
    })
      .filter((group): group is ZombieGroup => group !== null)
      .sort((a, b) =>
        ZOMBIE_TYPE_ORDER.indexOf(a.type) - ZOMBIE_TYPE_ORDER.indexOf(b.type) ||
        a.stats.name.localeCompare(b.stats.name),
      );
  }

  protected noiseInZone(zoneId: string): number {
    const zone = this.state.zones().find((candidate) => candidate.id === zoneId);
    if (!zone) return 0;
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(zoneId, this.state.zones()),
    );
    return this.state.zones()
      .filter((member) => logicalZoneIds.has(member.id))
      .reduce((total, member) => total + member.noiseTokens, 0) +
      this.state.survivors().filter(
        (survivor) =>
          survivor.hp > 0 &&
          survivor.isGhost !== true &&
          survivor.isHidden !== true &&
          logicalZoneIds.has(survivor.zoneId),
      ).length;
  }

  protected isNoiseRepresentative(zoneId: string): boolean {
    return this.boardService.getLogicalZoneIds(zoneId, this.state.zones())[0] === zoneId;
  }

  protected hasSameRoomOnSide(
    zone: Zone,
    side: 'TOP' | 'RIGHT' | 'BOTTOM' | 'LEFT',
  ): boolean {
    const offsets = {
      TOP: [0, -1],
      RIGHT: [1, 0],
      BOTTOM: [0, 1],
      LEFT: [-1, 0],
    } as const;
    const [dx, dy] = offsets[side];
    const neighbor = this.state.zones().find(
      (candidate) => candidate.x === zone.x + dx && candidate.y === zone.y + dy,
    );
    return Boolean(
      neighbor &&
      this.boardService.areSameLogicalZone(zone.id, neighbor.id, this.state.zones()),
    );
  }

  protected isVoidOnSide(
    zone: Zone,
    side: 'TOP' | 'RIGHT' | 'BOTTOM' | 'LEFT',
  ): boolean {
    if (zone.type === 'VOID') return false;
    const offsets = {
      TOP: [0, -1],
      RIGHT: [1, 0],
      BOTTOM: [0, 1],
      LEFT: [-1, 0],
    } as const;
    const [dx, dy] = offsets[side];
    return this.state.zones().some(
      (candidate) =>
        candidate.x === zone.x + dx &&
        candidate.y === zone.y + dy &&
        candidate.type === 'VOID',
    );
  }

  protected isInRoomGroup(zone: Zone): boolean {
    return Boolean(zone.roomGroupId);
  }

  protected zombieIcon(type: ZombieType): string {
    return { WALKER: 'C', RUNNER: 'R', FATTY: 'G', ABOMINATION: 'A' }[type];
  }

  protected zombieGroupTitle(group: ZombieGroup): string {
    const stats = group.stats;
    const unitLabel = group.count === 1 ? 'zombi' : 'zombis';
    return `${stats.name} · ${group.count} ${unitLabel} · ${stats.maxHp} HP · ${stats.actionsPerTurn} acción(es) · Daño ${stats.minDamageRequired}+ · ${stats.xpReward} XP`;
  }

  protected inspectedZombieGroup(): ZombieGroup | null {
    const inspected = this.inspectedZombieGroupKey();
    if (!inspected) return null;
    const zone = this.state.zones().find((candidate) => candidate.id === inspected.zoneId);
    if (!zone || this.isZoneUnrevealed(zone)) return null;
    return this.zombieGroups(inspected.zoneId)
      .find((group) => group.key === inspected.key) ?? null;
  }

  protected isInspectedZombieGroup(zoneId: string, key: string): boolean {
    const inspected = this.inspectedZombieGroupKey();
    return inspected?.zoneId === zoneId && inspected.key === key;
  }

  protected attackZoneIds(): string[] {
    return this.combat.validTargetZones().map((zone) => zone.id);
  }

  protected isAttackZone(zoneId: string): boolean {
    return this.state.canControlActiveSurvivor() && this.attackZoneIds().includes(zoneId);
  }

  protected isSelectedTargetZone(zoneId: string): boolean {
    const targetZoneId = this.state.targetingMode()?.zoneId;
    return targetZoneId !== undefined &&
      targetZoneId !== null &&
      this.boardService.areSameLogicalZone(targetZoneId, zoneId, this.state.zones());
  }

  protected onZombieGroupClick(
    event: MouseEvent,
    zoneId: string,
    group: ZombieGroup,
  ): void {
    event.stopPropagation();
    const targeting = this.state.targetingMode();

    if (
      targeting?.stage === 'ZOMBIE' &&
      targeting.zoneId !== null &&
      this.boardService.areSameLogicalZone(
        targeting.zoneId,
        zoneId,
        this.state.zones(),
      )
    ) {
      if (!this.state.canControlActiveSurvivor()) return;
      const isMelee = targeting.weapon.range[1] === 0;
      const target = isMelee ? undefined : group.zombies[0];
      if (!isMelee && !target) return;
      const result = this.combat.resolveTargetedAttack(
        target?.id,
        isMelee ? group.key : undefined,
      );
      if (!result) {
        this.state.addCombatLog('No se pudo resolver el ataque; comprueba el arma y el objetivo.');
        return;
      }

      this.combat.logAttackResult(result);
      this.inspectedZombieGroupKey.set(null);
      return;
    }

    this.inspectedZombieGroupKey.update((current) =>
      current?.zoneId === zoneId && current.key === group.key
        ? null
        : { zoneId, key: group.key },
    );
  }

  protected zoneLabel(zone: Zone): string {
    if (zone.type === 'VOID') return 'ZONA INACCESIBLE';
    if (this.isZoneUnrevealed(zone)) return 'EDIFICIO SIN EXPLORAR';
    if (zone.isSpawnZone) return 'APARICIÓN';
    if (zone.type === 'EXIT') return 'SALIDA';
    if (zone.type === 'BUILDING') return 'EDIFICIO';
    if (zone.hasObjective) return 'OBJETIVO';
    return 'CALLE';
  }

  protected doorIndicators(zone: Zone): DoorIndicator[] {
    return zone.connections.flatMap((connection) => {
      if (!connection.hasDoor || zone.id.localeCompare(connection.targetZoneId) > 0) {
        return [];
      }

      const target = this.state.zones().find(
        (candidate) => candidate.id === connection.targetZoneId,
      );
      if (!target || target.type === 'VOID' || zone.type === 'VOID') return [];

      const dx = target.x - zone.x;
      const dy = target.y - zone.y;
      const edge: DoorIndicator['edge'] =
        dx > 0 ? 'RIGHT' : dx < 0 ? 'LEFT' : dy > 0 ? 'BOTTOM' : 'TOP';
      return [{
        targetZoneId: target.id,
        edge,
        isOpen: connection.isDoorOpen,
        color: connection.doorColor ?? 'RED',
        locked: !this.boardService.isDoorColorUnlocked(
          connection.doorColor,
          this.state.unlockedColors(),
        ),
      }];
    });
  }

  protected isZoneUnrevealed(zone: Zone): boolean {
    return zone.type === 'BUILDING' && zone.isRevealed !== true;
  }

  protected hasAdjustableCellBackground(zone: Zone): boolean {
    return !this.isZoneUnrevealed(zone) &&
      (zone.type === 'STREET' || zone.type === 'BUILDING' || zone.type === 'EXIT');
  }

  protected isValidMovementZone(zoneId: string): boolean {
    return this.state.canControlActiveSurvivor() &&
      this.state.validMovementZoneIds().includes(zoneId);
  }

  private initialCellOpacity(): number {
    const savedValue = localStorage.getItem(CELL_OPACITY_STORAGE_KEY);
    if (savedValue !== null) {
      const savedOpacity = Number(savedValue);
      if (Number.isFinite(savedOpacity)) return this.normalizeCellOpacity(savedOpacity);
      localStorage.removeItem(CELL_OPACITY_STORAGE_KEY);
    }

    return this.state.mission()?.boardBackgroundImage ? 0.35 : 0.85;
  }

  private normalizeCellOpacity(value: number): number {
    if (!Number.isFinite(value)) throw new RangeError('La opacidad de casillas no es válida.');
    return Math.min(0.9, Math.max(0.05, Math.round(value * 20) / 20));
  }

  protected isUnaffordableMovementZone(zoneId: string): boolean {
    return this.state.canControlActiveSurvivor() &&
      this.state.unaffordableMovementZoneIds().includes(zoneId);
  }

  protected missingMovementActions(zoneId: string): number {
    const cost = this.state.movementCostForZone(zoneId);
    return cost === null ? 0 : Math.max(0, cost - this.state.activeSurvivor().actionsLeft);
  }

  protected movementMarker(zoneId: string): string {
    const survivor = this.state.activeSurvivor();
    const isFree = this.state.hasAvailableFreeMove(survivor);
    if (this.state.isSprintDestination(zoneId, survivor)) {
      return isFree ? 'ESPRINTAR · GRATIS' : 'ESPRINTAR · 1 ACCIÓN';
    }
    if (isFree) return 'MOVER · GRATIS';
    const cost = this.state.movementCostForZone(zoneId) ?? 0;
    if (this.state.batFormDestinationZoneIds().includes(zoneId)) {
      return 'FORMA DE MURCIÉLAGO · GRATIS';
    }
    if (cost === 0) return 'MOVER · GRATIS';
    return `MOVER · ${cost} ${cost === 1 ? 'ACCIÓN' : 'ACCIONES'}`;
  }

  protected isClosedDoorZone(zoneId: string): boolean {
    const survivor = this.state.activeSurvivor();
    return this.boardService
      .getClosedDoorConnections(this.state.zones(), survivor)
      .some((connection) => connection.targetZoneId === zoneId);
  }

  protected canOpenDoors(): boolean {
    return this.state.canControlActiveSurvivor() &&
      this.state
      .activeSurvivor()
      .equipped.some((weapon) => weapon?.canOpenDoors === true);
  }

  protected onZoneClick(zone: Zone): void {
    if (zone.type === 'VOID') return;
    if (!this.state.canControlActiveSurvivor()) return;
    if (this.state.pendingRemoteNoiseAmount() !== null) {
      this.state.placeRemoteNoise(zone.id);
      return;
    }
    const targeting = this.state.targetingMode();
    if (targeting?.stage === 'ZONE') {
      this.state.selectTargetZone(zone.id, this.attackZoneIds());
      const selectedTargeting = this.state.targetingMode();
      if (selectedTargeting?.stage === 'ZOMBIE') {
        const prompt = selectedTargeting.weapon.range[1] === 0
          ? 'Elige el tipo o variante prioritaria.'
          : 'Elige un zombi objetivo.';
        this.state.addCombatLog(`Zona ${zone.id.replace('z-', '')} seleccionada. ${prompt}`);
      } else if (selectedTargeting?.stage === 'RESOLVE') {
        const result = this.combat.resolveTargetedAttack();
        if (result) {
          this.combat.logAttackResult(result);
          this.inspectedZombieGroupKey.set(null);
        }
        else this.state.addCombatLog('No se pudo resolver el ataque; comprueba el arma y el objetivo.');
      }
      return;
    }
    if (targeting) return;

    if (this.isValidMovementZone(zone.id)) {
      this.state.moveSurvivor(this.state.activeSurvivorId(), zone.id);
      return;
    }

    if (this.isUnaffordableMovementZone(zone.id)) {
      this.state.moveSurvivor(this.state.activeSurvivorId(), zone.id);
      return;
    }

    if (this.isClosedDoorZone(zone.id) && this.canOpenDoors()) {
      const roomsToSpawn = this.state.openDoor(zone.id);
      if (roomsToSpawn !== null) this.aiDirector.spawnBuildingRooms(roomsToSpawn);
    }
  }

}
