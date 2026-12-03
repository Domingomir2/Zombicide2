import { Component, input } from '@angular/core';

type ZoneMarkerType =
  | 'DOOR_CLOSED'
  | 'DOOR_OPEN'
  | 'SPAWN'
  | 'EXIT'
  | 'CHEST_CLOSED'
  | 'CHEST_OPEN'
  | 'OBJECTIVE'
  | 'START';
type ZoneMarkerEdge = 'TOP' | 'BOTTOM' | 'LEFT' | 'RIGHT';

@Component({
  selector: 'app-zone-marker',
  standalone: true,
  templateUrl: './zone-marker.component.html',
  styleUrl: './zone-marker.component.css',
  host: {
    '[class.door-marker-host]': "type() === 'DOOR_CLOSED' || type() === 'DOOR_OPEN'",
    '[class.door-open-host]': "type() === 'DOOR_OPEN'",
    '[class.door-edge-top]': "edge() === 'TOP'",
    '[class.door-edge-bottom]': "edge() === 'BOTTOM'",
    '[class.door-edge-left]': "edge() === 'LEFT'",
    '[class.door-edge-right]': "edge() === 'RIGHT'",
  },
})
export class ZoneMarkerComponent {
  readonly type = input.required<ZoneMarkerType>();
  readonly spawnOrder = input<number | undefined>(undefined);
  readonly edge = input<ZoneMarkerEdge | undefined>(undefined);

  protected markerTitle(): string {
    switch (this.type()) {
      case 'DOOR_CLOSED': return 'Puerta blindada cerrada';
      case 'DOOR_OPEN': return 'Puerta abierta';
      case 'SPAWN': return `Zona de aparición #${this.spawnOrder() ?? 99}`;
      case 'EXIT': return 'Punto de extracción';
      case 'CHEST_CLOSED': return 'Cofre de búsqueda cerrado · Buscar disponible';
      case 'CHEST_OPEN': return 'Cofre de búsqueda abierto y vacío';
      case 'OBJECTIVE': return 'Objetivo pendiente';
      case 'START': return `Posición inicial ${this.spawnOrder() ?? 1}`;
    }
  }
}
