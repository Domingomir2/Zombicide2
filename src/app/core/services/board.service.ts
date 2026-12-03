import { Injectable } from '@angular/core';
import type { Zone } from '../models/board.models';
import type { Weapon } from '../models/card.models';
import type { Survivor, Zombie } from '../models/entity.models';

@Injectable({ providedIn: 'root' })
export class BoardService {
  getAdjacentValidZones(zones: Zone[], survivor: Survivor): Zone[] {
    const currentZone = zones.find((zone) => zone.id === survivor.zoneId);
    if (!currentZone) return [];

    return currentZone.connections
      .filter((connection) => !connection.hasDoor || connection.isDoorOpen)
      .map((connection) => zones.find((zone) => zone.id === connection.targetZoneId))
      .filter((zone): zone is Zone => zone !== undefined)
      .filter((zone) => this.areOrthogonallyAdjacent(currentZone, zone));
  }

  getMoveCost(zombies: Zombie[], originZoneId: string): number {
    return 1 + zombies.filter((zombie) => zombie.zoneId === originZoneId).length;
  }

  getZonesInRange(zones: Zone[], originZoneId: string, range: Weapon['range']): Zone[] {
    const origin = zones.find((zone) => zone.id === originZoneId);
    if (!origin) return [];

    return zones.filter((target) => {
      const distance = Math.abs(target.x - origin.x) + Math.abs(target.y - origin.y);
      return (
        distance >= range[0] &&
        distance <= range[1] &&
        this.hasLineOfSight(zones, originZoneId, target.id)
      );
    });
  }

  /**
   * Determina visibilidad solo por filas/columnas ortogonales y bloquea puertas cerradas.
   * Desde o hacia un edificio, la LoS se limita a una zona adyacente con puerta abierta.
   */
  hasLineOfSight(zones: Zone[], originZoneId: string, targetZoneId: string): boolean {
    const origin = zones.find((zone) => zone.id === originZoneId);
    const target = zones.find((zone) => zone.id === targetZoneId);
    if (!origin || !target) return false;
    if (origin.id === target.id) return true;

    const distance = Math.abs(origin.x - target.x) + Math.abs(origin.y - target.y);
    if (origin.x !== target.x && origin.y !== target.y) return false;

    if (origin.type === 'BUILDING' || target.type === 'BUILDING') {
      return distance === 1 && this.hasOpenConnection(origin, target);
    }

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
    const currentZone = zones.find((zone) => zone.id === survivor.zoneId);
    if (!currentZone) return [];

    return currentZone.connections
      .filter((connection) => connection.hasDoor && !connection.isDoorOpen)
      .filter((connection) => {
        const target = zones.find((zone) => zone.id === connection.targetZoneId);
        return target !== undefined && this.areOrthogonallyAdjacent(currentZone, target);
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

      for (const connection of current.connections) {
        if (visited.has(connection.targetZoneId)) continue;

        const next = zones.find((zone) => zone.id === connection.targetZoneId);
        if (
          !next ||
          next.type !== 'BUILDING' ||
          !this.areOrthogonallyAdjacent(current, next)
        ) continue;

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

      for (const connection of current.connections) {
        if (connection.hasDoor && !connection.isDoorOpen) continue;
        if (visited.has(connection.targetZoneId)) continue;

        const next = zones.find((zone) => zone.id === connection.targetZoneId);
        if (
          !next ||
          next.type !== 'BUILDING' ||
          !this.areOrthogonallyAdjacent(current, next)
        ) continue;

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
    if (startZoneId === targetZoneId) return [startZoneId];

    const queue: Array<{ zoneId: string; path: string[] }> = [
      { zoneId: startZoneId, path: [startZoneId] },
    ];
    const visited = new Set<string>([startZoneId]);

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) break;

      const zone = zones.find((candidate) => candidate.id === current.zoneId);
      if (!zone) continue;

      for (const connection of zone.connections) {
        if (connection.hasDoor && !connection.isDoorOpen) continue;
        if (visited.has(connection.targetZoneId)) continue;
        const target = zones.find((candidate) => candidate.id === connection.targetZoneId);
        if (!target || !this.areOrthogonallyAdjacent(zone, target)) continue;

        const path = [...current.path, connection.targetZoneId];
        if (connection.targetZoneId === targetZoneId) return path;

        visited.add(connection.targetZoneId);
        queue.push({ zoneId: connection.targetZoneId, path });
      }
    }

    return [];
  }

  openDoor(zones: Zone[], survivorZoneId: string, targetZoneId: string): Zone[] {
    const source = zones.find((zone) => zone.id === survivorZoneId);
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
      const isSource = zone.id === survivorZoneId;
      const isTarget = zone.id === targetZoneId;

      if (!isSource && !isTarget) return zone;

      return {
        ...zone,
        connections: zone.connections.map((connection) => {
          const connectsSelectedDoor =
            (isSource && connection.targetZoneId === targetZoneId) ||
            (isTarget && connection.targetZoneId === survivorZoneId);

          return connectsSelectedDoor && connection.hasDoor
            ? { ...connection, isDoorOpen: true }
            : connection;
        }),
      };
    });
  }
}
