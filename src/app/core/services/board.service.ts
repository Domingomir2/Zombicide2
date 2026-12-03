import { Injectable } from '@angular/core';
import type { Zone } from '../models/board.models';
import type { Weapon } from '../models/card.models';
import type { Survivor, Zombie } from '../models/entity.models';

@Injectable({ providedIn: 'root' })
export class BoardService {
  getAdjacentValidZones(zones: Zone[], survivor: Survivor): Zone[] {
    const currentZone = zones.find((zone) => zone.id === survivor.zoneId);
    if (!currentZone) return [];

    const connectedZones = currentZone.connections
      .filter((connection) => !connection.hasDoor || connection.isDoorOpen)
      .map((connection) => zones.find((zone) => zone.id === connection.targetZoneId))
      .filter((zone): zone is Zone => zone !== undefined)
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
    if (!zone?.roomGroupId) return [zoneId];
    return zones
      .filter((candidate) => candidate.roomGroupId === zone.roomGroupId)
      .map((candidate) => candidate.id);
  }

  areSameLogicalZone(zoneIdA: string, zoneIdB: string, zones: Zone[]): boolean {
    if (zoneIdA === zoneIdB) return true;
    const first = zones.find((zone) => zone.id === zoneIdA);
    const second = zones.find((zone) => zone.id === zoneIdB);
    return Boolean(
      first?.roomGroupId &&
      second?.roomGroupId &&
      first.roomGroupId === second.roomGroupId,
    );
  }

  getMoveCost(zombies: Zombie[], originZoneId: string, zones: Zone[]): number {
    const logicalZoneIds = new Set(this.getLogicalZoneIds(originZoneId, zones));
    return 1 + zombies.filter((zombie) => logicalZoneIds.has(zombie.zoneId)).length;
  }

  getZonesInRange(zones: Zone[], originZoneId: string, range: Weapon['range']): Zone[] {
    const origin = zones.find((zone) => zone.id === originZoneId);
    if (!origin) return [];

    return zones.filter((target) => {
      const distance = this.getLogicalDistance(zones, origin.id, target.id);
      return (
        distance >= range[0] &&
        distance <= range[1] &&
        this.hasLineOfSight(zones, originZoneId, target.id)
      );
    });
  }

  /** Checks orthogonal visibility, treating each room group as one interior. */
  hasLineOfSight(zones: Zone[], originZoneId: string, targetZoneId: string): boolean {
    const origin = zones.find((zone) => zone.id === originZoneId);
    const target = zones.find((zone) => zone.id === targetZoneId);
    if (!origin || !target) return false;
    if (this.areSameLogicalZone(origin.id, target.id, zones)) return true;

    if (origin.type === 'BUILDING' || target.type === 'BUILDING') {
      const originIds = new Set(this.getLogicalZoneIds(origin.id, zones));
      const targetIds = new Set(this.getLogicalZoneIds(target.id, zones));
      const originMembers = zones.filter((zone) => originIds.has(zone.id));
      const targetMembers = zones.filter((zone) => targetIds.has(zone.id));
      return originMembers.some((first) =>
        targetMembers.some(
          (second) =>
            this.areOrthogonallyAdjacent(first, second) &&
            this.hasOpenConnection(first, second),
        ),
      );
    }

    const distance = Math.abs(origin.x - target.x) + Math.abs(origin.y - target.y);
    if (origin.x !== target.x && origin.y !== target.y) return false;
    const stepX = Math.sign(target.x - origin.x);
    const stepY = Math.sign(target.y - origin.y);
    let current = origin;

    for (let step = 0; step < distance; step += 1) {
      const next = zones.find(
        (zone) => zone.x === current.x + stepX && zone.y === current.y + stepY,
      );
      if (!next || !this.areOrthogonallyAdjacent(current, next)) return false;
      if (!this.hasOpenConnection(current, next)) return false;
      if (next.type === 'BUILDING' && next.id !== target.id) return false;
      current = next;
    }

    return true;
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
          return target && this.areOrthogonallyAdjacent(sourceZone, target)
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
    const connection = first.connections.find(
      (candidate) => candidate.targetZoneId === second.id,
    ) ?? second.connections.find((candidate) => candidate.targetZoneId === first.id);

    return connection !== undefined && (!connection.hasDoor || connection.isDoorOpen);
  }

  /**
   * Recorre las conexiones abiertas del mapa mediante amplitud (BFS).
   * Se usa más adelante para IA y movimiento de zombis.
   */
  findShortestPath(zones: Zone[], startZoneId: string, targetZoneId: string): string[] {
    if (this.areSameLogicalZone(startZoneId, targetZoneId, zones)) {
      return [startZoneId, ...(startZoneId === targetZoneId ? [] : [targetZoneId])];
    }

    const queue: Array<{ zoneId: string; path: string[] }> = [
      { zoneId: startZoneId, path: [startZoneId] },
    ];
    const visited = new Set<string>([startZoneId]);

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) break;

      const zone = zones.find((candidate) => candidate.id === current.zoneId);
      if (!zone) continue;

      for (const target of this.getTraversableNeighbors(zone, zones)) {
        if (visited.has(target.id)) continue;
        const path = [...current.path, target.id];
        if (target.id === targetZoneId) return path;

        visited.add(target.id);
        queue.push({ zoneId: target.id, path });
      }
    }

    return [];
  }

  openDoor(zones: Zone[], survivorZoneId: string, targetZoneId: string): Zone[] {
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
      !this.areOrthogonallyAdjacent(source, target) ||
      !source.connections.some(
        (connection) => connection.targetZoneId === targetZoneId && connection.hasDoor,
      )
    ) {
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
    const openConnections = zone.connections
      .filter(
        (connection) =>
          !connection.hasDoor ||
          connection.isDoorOpen ||
          this.areSameLogicalZone(zone.id, connection.targetZoneId, zones),
      )
      .map((connection) => zones.find((candidate) => candidate.id === connection.targetZoneId))
      .filter((candidate): candidate is Zone => candidate !== undefined)
      .filter((candidate) => this.areOrthogonallyAdjacent(zone, candidate));
    const sameRoom = zones.filter(
      (candidate) =>
        candidate.id !== zone.id &&
        this.areSameLogicalZone(zone.id, candidate.id, zones) &&
        this.areOrthogonallyAdjacent(zone, candidate),
    );
    return Array.from(
      new Map([...openConnections, ...sameRoom].map((candidate) => [candidate.id, candidate])).values(),
    );
  }

  private getLogicalDistance(zones: Zone[], zoneIdA: string, zoneIdB: string): number {
    if (this.areSameLogicalZone(zoneIdA, zoneIdB, zones)) return 0;
    const firstIds = new Set(this.getLogicalZoneIds(zoneIdA, zones));
    const secondIds = new Set(this.getLogicalZoneIds(zoneIdB, zones));
    const firstZones = zones.filter((zone) => firstIds.has(zone.id));
    const secondZones = zones.filter((zone) => secondIds.has(zone.id));
    return Math.min(
      ...firstZones.flatMap((first) =>
        secondZones.map(
          (second) => Math.abs(first.x - second.x) + Math.abs(first.y - second.y),
        ),
      ),
    );
  }
}
