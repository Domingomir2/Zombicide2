import { Component, inject, input } from '@angular/core';
import type { Zone } from '../../core/models/board.models';
import { BoardService } from '../../core/services/board.service';
import { GameStateService } from '../../core/services/game-state.service';

@Component({
  selector: 'app-board',
  standalone: true,
  templateUrl: './board.component.html',
  styleUrl: './board.component.css',
})
export class BoardComponent {
  protected readonly state = inject(GameStateService);
  protected readonly boardService = inject(BoardService);
  readonly zoom = input(100);

  protected survivorsInZone(zoneId: string): string[] {
    return this.state
      .survivors()
      .filter((survivor) => survivor.zoneId === zoneId)
      .map((survivor) => survivor.name);
  }

  protected zombieCountInZone(zoneId: string): number {
    return this.state.zombies().filter((zombie) => zombie.zoneId === zoneId).length;
  }

  protected zoneLabel(zone: Zone): string {
    if (zone.isSpawnZone) return 'APARICIÓN';
    if (zone.type === 'EXIT') return 'SALIDA';
    if (zone.type === 'BUILDING') return 'EDIFICIO';
    if (zone.hasObjective) return 'OBJETIVO';
    return 'CALLE';
  }

  protected isValidMovementZone(zoneId: string): boolean {
    return this.state.validMovementZoneIds().includes(zoneId);
  }

  protected isClosedDoorZone(zoneId: string): boolean {
    const survivor = this.state.activeSurvivor();
    return this.boardService
      .getClosedDoorConnections(this.state.zones(), survivor)
      .some((connection) => connection.targetZoneId === zoneId);
  }

  protected canOpenDoors(): boolean {
    return this.state
      .activeSurvivor()
      .equipped.some((weapon) => weapon?.canOpenDoors === true);
  }

  protected onZoneClick(zone: Zone): void {
    if (this.isValidMovementZone(zone.id)) {
      this.state.moveSurvivor(this.state.activeSurvivorId(), zone.id);
      return;
    }

    if (this.isClosedDoorZone(zone.id) && this.canOpenDoors()) {
      this.state.openDoor(zone.id);
    }
  }
}
