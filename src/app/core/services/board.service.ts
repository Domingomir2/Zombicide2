import { Injectable } from '@angular/core';
import type { Zone } from '../models/board.models';
import type { Survivor } from '../models/entity.models';

@Injectable({ providedIn: 'root' })
export class BoardService {
  getAdjacentValidZones(zones: Zone[], survivor: Survivor): Zone[] {
    const currentZone = zones.find((zone) => zone.id === survivor.zoneId);
    if (!currentZone) return [];

    return currentZone.connections
      .filter((connection) => !connection.hasDoor || connection.isDoorOpen)
      .map((connection) => zones.find((zone) => zone.id === connection.targetZoneId))
      .filter((zone): zone is Zone => zone !== undefined);
  }

  getClosedDoorConnections(zones: Zone[], survivor: Survivor) {
    const currentZone = zones.find((zone) => zone.id === survivor.zoneId);
    if (!currentZone) return [];

    return currentZone.connections.filter(
      (connection) => connection.hasDoor && !connection.isDoorOpen,
    );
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

        const path = [...current.path, connection.targetZoneId];
        if (connection.targetZoneId === targetZoneId) return path;

        visited.add(connection.targetZoneId);
        queue.push({ zoneId: connection.targetZoneId, path });
      }
    }

    return [];
  }

  openDoor(zones: Zone[], survivorZoneId: string, targetZoneId: string): Zone[] {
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
