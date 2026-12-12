import { Injectable } from '@angular/core';
import type { TacticalColor, Zone } from '../models/board.models';
import type { Weapon } from '../models/card.models';
import type { Survivor, Zombie } from '../models/entity.models';
import type { UnlockedColors } from '../models/game.models';

@Injectable({ providedIn: 'root' })
export class BoardService {
  getConnectedStreetPaths(
    zones: Zone[],
    originZoneId: string,
    maxSteps: number,
  ): string[][] {
    const origin = zones.find((zone) => zone.id === originZoneId && zone.type === 'STREET');
    if (!origin || maxSteps < 1) return [];

    const paths: string[][] = [];
    const queue: { zone: Zone; path: string[] }[] = [{ zone: origin, path: [] }];
    const shortestPathByZone = new Map<string, number>([[origin.id, 0]]);
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current || current.path.length >= maxSteps) continue;
      const nextZones = current.zone.connections
        .filter((connection) => !connection.hasDoor || connection.isDoorOpen)
        .map((connection) => zones.find((zone) => zone.id === connection.targetZoneId))
        .filter((zone): zone is Zone => zone?.type === 'STREET')
        .filter((zone) => this.areOrthogonallyAdjacent(current.zone, zone));

      for (const next of nextZones) {
        const path = [...current.path, next.id];
        const knownDistance = shortestPathByZone.get(next.id);
        if (knownDistance !== undefined && knownDistance <= path.length) continue;
        shortestPathByZone.set(next.id, path.length);
        paths.push(path);
        queue.push({ zone: next, path });
      }
    }
    return paths;
  }

  getAdjacentValidZones(zones: Zone[], survivor: Survivor): Zone[] {
    const currentZone = zones.find((zone) => zone.id === survivor.zoneId);
    if (!currentZone || currentZone.type === 'VOID') return [];

    const connectedZones = currentZone.connections
      .filter((connection) => !connection.hasDoor || connection.isDoorOpen)
      .map((connection) => zones.find((zone) => zone.id === connection.targetZoneId))
      .filter((zone): zone is Zone => zone !== undefined)
      .filter((zone) => zone.type !== 'VOID')
      .filter((zone) => this.areOrthogonallyAdjacent(currentZone, zone));
    const logicalZones = zones.filter(
      (zone) =>
        zone.id !== currentZone.id &&
        this.areSameLogicalZone(currentZone.id, zone.id, zones) &&
        this.areOrthogonallyAdjacent(currentZone, zone),
    );

    return Array.from(
      new Map([...connectedZones, ...logicalZones].map((zone) => [zone.id, zone])).values(),
    );
  }

  getLogicalZoneIds(zoneId: string, zones: Zone[]): string[] {
    const zone = zones.find((candidate) => candidate.id === zoneId);
    if (zone?.type === 'VOID') return [];
    if (!zone?.roomGroupId) return [zoneId];
    return zones
      .filter((candidate) =>
        candidate.type !== 'VOID' && candidate.roomGroupId === zone.roomGroupId,
      )
      .map((candidate) => candidate.id);
  }

  /** Returns the stable key shared by every cell in a logical room. */
  getLogicalZoneKey(zone: Zone): string {
    return zone.roomGroupId ?? zone.id;
  }

  areSameLogicalZone(zoneIdA: string, zoneIdB: string, zones: Zone[]): boolean {
    const first = zones.find((zone) => zone.id === zoneIdA);
    const second = zones.find((zone) => zone.id === zoneIdB);
    if (!first || !second || first.type === 'VOID' || second.type === 'VOID') return false;
    if (zoneIdA === zoneIdB) return true;
    return Boolean(
      first?.roomGroupId &&
      second?.roomGroupId &&
      first.roomGroupId === second.roomGroupId,
    );
  }

  getMoveCost(
    zombies: Zombie[],
    originZoneId: string,
    zones: Zone[],
    slippery = false,
  ): number {
    if (slippery) return 1;
    const logicalZoneIds = new Set(this.getLogicalZoneIds(originZoneId, zones));
    return 1 + zombies.filter((zombie) => logicalZoneIds.has(zombie.zoneId)).length;
  }

  getZonesWithinLogicalDistance(
    zones: Zone[],
    startZoneId: string,
    maxSteps: number,
  ): Zone[] {
    const start = zones.find((zone) => zone.id === startZoneId);
    if (!start || start.type === 'VOID' || maxSteps < 1) return [];
    return zones.filter((zone) => {
      if (zone.type === 'VOID' || this.areSameLogicalZone(startZoneId, zone.id, zones)) {
        return false;
      }
      const path = this.findShortestPath(zones, startZoneId, zone.id);
      return path.length > 1 && path.length - 1 <= maxSteps;
    });
  }

  getZonesInRange(zones: Zone[], originZoneId: string, range: Weapon['range']): Zone[] {
    return this.getZonesInRangeFromLogicalZone(zones, originZoneId, range);
  }

  /**
   * Returns target cells within range, counting each transition between logical zones once
   * and expanding both the attacker and target room groups.
   */
  getValidAttackZones(attackerZoneId: string, weapon: Weapon, zones: Zone[]): Zone[] {
    return this.getZonesInRangeFromLogicalZone(zones, attackerZoneId, weapon.range);
  }

  /** Checks visibility between every cell pair using the same logical-zone line traversal as attack range. */
  hasLineOfSight(zones: Zone[], originZoneId: string, targetZoneId: string): boolean {
    const originCellIds = new Set(this.getLogicalZoneIds(originZoneId, zones));
    const targetCellIds = new Set(this.getLogicalZoneIds(targetZoneId, zones));
    const originCells = zones.filter((zone) => originCellIds.has(zone.id));
    const targetCells = zones.filter((zone) => targetCellIds.has(zone.id));
    return originCells.some((origin) =>
      targetCells.some((target) =>
        this.getLogicalDistanceOnLine(zones, origin.id, target.id) !== null,
      ),
    );
  }

  /** Returns the minimum visible logical-zone distance between two logical zones. */
  getOrthogonalDistance(zones: Zone[], originZoneId: string, targetZoneId: string): number {
    const originCellIds = new Set(this.getLogicalZoneIds(originZoneId, zones));
    const targetCellIds = new Set(this.getLogicalZoneIds(targetZoneId, zones));
    const originCells = zones.filter((zone) => originCellIds.has(zone.id));
    const targetCells = zones.filter((zone) => targetCellIds.has(zone.id));
    const distances = originCells.flatMap((origin) =>
      targetCells.flatMap((target) => {
        const distance = this.getLogicalDistanceOnLine(zones, origin.id, target.id);
        return distance === null ? [] : [distance];
      }),
    );
    return distances.length > 0 ? Math.min(...distances) : Number.POSITIVE_INFINITY;
  }

  /** Returns logical-zone distance along an open orthogonal line, or null when blocked. */
  private getLogicalDistanceOnLine(
    zones: Zone[],
    originZoneId: string,
    targetZoneId: string,
  ): number | null {
    const origin = zones.find((zone) => zone.id === originZoneId);
    const target = zones.find((zone) => zone.id === targetZoneId);
    if (!origin || !target || origin.type === 'VOID' || target.type === 'VOID') return null;
    if (this.areSameLogicalZone(origin.id, target.id, zones)) return 0;

    if (origin.type === 'BUILDING' || target.type === 'BUILDING') {
      return this.areOrthogonallyAdjacent(origin, target) &&
        this.hasOpenConnection(origin, target)
        ? 1
        : null;
    }

    const distance = Math.abs(origin.x - target.x) + Math.abs(origin.y - target.y);
    if (origin.x !== target.x && origin.y !== target.y) return null;
    const stepX = Math.sign(target.x - origin.x);
    const stepY = Math.sign(target.y - origin.y);
    let current = origin;
    let logicalDistance = 0;

    for (let step = 0; step < distance; step += 1) {
      const next = zones.find(
        (zone) => zone.x === current.x + stepX && zone.y === current.y + stepY,
      );
      if (
        !next ||
        next.type === 'VOID' ||
        !this.areOrthogonallyAdjacent(current, next) ||
        !this.hasOpenConnection(current, next) ||
        next.type === 'BUILDING'
      ) return null;
      if (!this.areSameLogicalZone(current.id, next.id, zones)) {
        logicalDistance += 1;
      }
      current = next;
    }

    return logicalDistance;
  }

  private getZonesInRangeFromLogicalZone(
    zones: Zone[],
    attackerZoneId: string,
    range: Weapon['range'],
  ): Zone[] {
    const originCellIds = new Set(this.getLogicalZoneIds(attackerZoneId, zones));
    const originCells = zones.filter((zone) => originCellIds.has(zone.id));
    if (originCells.length === 0) return [];

    const reachedZoneIds = new Set<string>();
    const visitedTargetGroups = new Set<string>();
    for (const target of zones) {
      if (target.type === 'VOID') continue;
      const targetGroupKey = target.roomGroupId
        ? `room:${target.roomGroupId}`
        : `zone:${target.id}`;
      if (visitedTargetGroups.has(targetGroupKey)) continue;
      visitedTargetGroups.add(targetGroupKey);

      const targetCellIds = this.getLogicalZoneIds(target.id, zones);
      const targetCells = zones.filter((zone) => targetCellIds.includes(zone.id));
      const isReachable = originCells.some((origin) =>
        targetCells.some((targetCell) => {
          const distance = this.getLogicalDistanceOnLine(
            zones,
            origin.id,
            targetCell.id,
          );
          return distance !== null && distance >= range[0] && distance <= range[1];
        }),
      );
      if (!isReachable) continue;

      for (const targetCellId of targetCellIds) {
        if (range[0] > 0 && originCellIds.has(targetCellId)) continue;
        reachedZoneIds.add(targetCellId);
      }
    }

    return zones.filter((zone) => reachedZoneIds.has(zone.id));
  }

  areOrthogonallyAdjacent(first: Zone, second: Zone): boolean {
    const dx = Math.abs(first.x - second.x);
    const dy = Math.abs(first.y - second.y);
    return (dx === 1 && dy === 0) || (dx === 0 && dy === 1);
  }

  getClosedDoorConnections(zones: Zone[], survivor: Survivor) {
    const logicalZoneIds = new Set(this.getLogicalZoneIds(survivor.zoneId, zones));
    return zones.flatMap((sourceZone) => {
      if (!logicalZoneIds.has(sourceZone.id)) return [];
      return sourceZone.connections
        .filter((connection) => connection.hasDoor && !connection.isDoorOpen)
        .flatMap((connection) => {
          const target = zones.find((zone) => zone.id === connection.targetZoneId);
          return target &&
            target.type !== 'VOID' &&
            this.areOrthogonallyAdjacent(sourceZone, target)
            ? [{ ...connection, sourceZoneId: sourceZone.id }]
            : [];
        });
      });
  }

  getEntireBuildingZones(startZoneId: string, zones: Zone[]): Zone[] {
    const start = zones.find(
      (zone) => zone.id === startZoneId && zone.type === 'BUILDING',
    );
    if (!start) return [];

    const buildingZones: Zone[] = [];
    const queue = [start];
    const visited = new Set([start.id]);

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) continue;
      buildingZones.push(current);

      for (const next of this.getTraversableNeighbors(current, zones)) {
        if (visited.has(next.id) || next.type !== 'BUILDING') continue;
        visited.add(next.id);
        queue.push(next);
      }
    }

    return buildingZones;
  }

  getConnectedOpenRooms(startZoneId: string, zones: Zone[]): Zone[] {
    const start = zones.find(
      (zone) => zone.id === startZoneId && zone.type === 'BUILDING',
    );
    if (!start) return [];

    const rooms: Zone[] = [];
    const queue = [start];
    const visited = new Set([start.id]);

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) continue;
      rooms.push(current);

      for (const next of this.getTraversableNeighbors(current, zones)) {
        if (visited.has(next.id) || next.type !== 'BUILDING') continue;
        visited.add(next.id);
        queue.push(next);
      }
    }

    return rooms;
  }

  private hasOpenConnection(first: Zone, second: Zone): boolean {
    if (first.type === 'VOID' || second.type === 'VOID') return false;
    const connection = first.connections.find(
      (candidate) => candidate.targetZoneId === second.id,
    ) ?? second.connections.find((candidate) => candidate.targetZoneId === first.id);

    return connection !== undefined && (!connection.hasDoor || connection.isDoorOpen);
  }

  /** Finds a shortest path through logical zones, returning one entry cell per step. */
  findShortestPath(
    zones: Zone[],
    startZoneId: string,
    targetZoneId: string,
    canOpenClosedDoors = false,
    unlockedColors?: UnlockedColors,
    ignoreWalls = false,
  ): string[] {
    const zoneById = new Map(zones.map((zone) => [zone.id, zone]));
    const start = zoneById.get(startZoneId);
    const target = zoneById.get(targetZoneId);
    if (!start || !target || start.type === 'VOID' || target.type === 'VOID') return [];

    const startKey = this.getLogicalZoneKey(start);
    const targetKey = this.getLogicalZoneKey(target);
    if (startKey === targetKey) return [startZoneId];

    const logicalNeighbors = new Map<string, Map<string, string>>();
    for (const source of zones) {
      if (source.type === 'VOID') continue;
      const sourceKey = this.getLogicalZoneKey(source);
      for (const neighbor of zones) {
        if (neighbor.type === 'VOID') continue;
        const neighborKey = this.getLogicalZoneKey(neighbor);
        if (
          sourceKey === neighborKey ||
          !this.areOrthogonallyAdjacent(source, neighbor) ||
          !(ignoreWalls || (canOpenClosedDoors
            ? this.canGameMasterTraverseConnection(source, neighbor, unlockedColors)
            : this.hasOpenConnection(source, neighbor)))
        ) continue;

        const neighbors = logicalNeighbors.get(sourceKey) ?? new Map<string, string>();
        if (!neighbors.has(neighborKey)) neighbors.set(neighborKey, neighbor.id);
        logicalNeighbors.set(sourceKey, neighbors);
      }

    }

    const queue = [startKey];
    const visited = new Set([startKey]);
    const previous = new Map<string, { key: string; entryZoneId: string }>();

    while (queue.length > 0) {
      const currentKey = queue.shift();
      if (!currentKey) break;

      for (const [nextKey, entryZoneId] of logicalNeighbors.get(currentKey) ?? []) {
        if (visited.has(nextKey)) continue;
        visited.add(nextKey);
        previous.set(nextKey, { key: currentKey, entryZoneId });
        if (nextKey === targetKey) {
          queue.length = 0;
          break;
        }
        queue.push(nextKey);
      }
    }

    if (!visited.has(targetKey)) return [];

    const entryZoneIds: string[] = [];
    let currentKey = targetKey;
    while (currentKey !== startKey) {
      const step = previous.get(currentKey);
      if (!step) return [];
      entryZoneIds.push(step.entryZoneId);
      currentKey = step.key;
    }
    return [startZoneId, ...entryZoneIds.reverse()];
  }

  private canGameMasterTraverseConnection(
    first: Zone,
    second: Zone,
    unlockedColors?: UnlockedColors,
  ): boolean {
    const connection = first.connections.find(
      (candidate) => candidate.targetZoneId === second.id,
    ) ?? second.connections.find((candidate) => candidate.targetZoneId === first.id);
    return connection !== undefined &&
      (!connection.hasDoor ||
        connection.isDoorOpen ||
        this.isDoorColorUnlocked(
          connection.doorColor,
          unlockedColors ?? { BLUE: false, GREEN: false },
        ));
  }

  isDoorColorUnlocked(
    doorColor: TacticalColor | undefined,
    unlockedColors: UnlockedColors,
  ): boolean {
    if (doorColor === 'BLUE') return unlockedColors.BLUE;
    if (doorColor === 'GREEN') return unlockedColors.GREEN;
    return true;
  }

  openDoor(
    zones: Zone[],
    survivorZoneId: string,
    targetZoneId: string,
    unlockedColors: UnlockedColors,
  ): Zone[] {
    const logicalZoneIds = new Set(this.getLogicalZoneIds(survivorZoneId, zones));
    const source = zones.find(
      (zone) =>
        logicalZoneIds.has(zone.id) &&
        zone.connections.some(
          (connection) => connection.targetZoneId === targetZoneId && connection.hasDoor,
        ),
    );
    const target = zones.find((zone) => zone.id === targetZoneId);
    if (
      !source ||
      !target ||
      source.type === 'VOID' ||
      target.type === 'VOID' ||
      !this.areOrthogonallyAdjacent(source, target) ||
      !source.connections.some(
        (connection) => connection.targetZoneId === targetZoneId && connection.hasDoor,
      )
    ) {
      return zones;
    }
    const selectedDoor = source.connections.find(
      (connection) => connection.targetZoneId === targetZoneId && connection.hasDoor,
    );
    if (!selectedDoor || !this.isDoorColorUnlocked(selectedDoor.doorColor, unlockedColors)) {
      return zones;
    }

    return zones.map((zone) => {
      const isSource = zone.id === source.id;
      const isTarget = zone.id === targetZoneId;

      if (!isSource && !isTarget) return zone;

      return {
        ...zone,
        connections: zone.connections.map((connection) => {
          const connectsSelectedDoor =
            (isSource && connection.targetZoneId === targetZoneId) ||
            (isTarget && connection.targetZoneId === source.id);

          return connectsSelectedDoor && connection.hasDoor
            ? { ...connection, isDoorOpen: true }
            : connection;
        }),
      };
    });
  }

  private getTraversableNeighbors(zone: Zone, zones: Zone[]): Zone[] {
    if (zone.type === 'VOID') return [];
    const openConnections = zone.connections
      .filter(
        (connection) =>
          !connection.hasDoor ||
          connection.isDoorOpen ||
          this.areSameLogicalZone(zone.id, connection.targetZoneId, zones),
      )
      .map((connection) => zones.find((candidate) => candidate.id === connection.targetZoneId))
      .filter((candidate): candidate is Zone => candidate !== undefined)
      .filter((candidate) => candidate.type !== 'VOID')
      .filter((candidate) => this.areOrthogonallyAdjacent(zone, candidate));
    const sameRoom = zones.filter(
      (candidate) =>
        candidate.type !== 'VOID' &&
        candidate.id !== zone.id &&
        this.areSameLogicalZone(zone.id, candidate.id, zones) &&
        this.areOrthogonallyAdjacent(zone, candidate),
    );
    return Array.from(
      new Map([...openConnections, ...sameRoom].map((candidate) => [candidate.id, candidate])).values(),
    );
  }

}
