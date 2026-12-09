import { Component, input } from '@angular/core';
import type { TacticalColor } from '../../../core/models/board.models';

type ZoneMarkerType =
  | 'DOOR_CLOSED'
  | 'DOOR_OPEN'
  | 'SPAWN'
  | 'EXIT'
  | 'CHEST_CLOSED'
  | 'CHEST_OPEN'
  | 'OBJECTIVE'
  | 'START'
  | 'SWITCH'
  | 'NOTE';
type ZoneMarkerEdge = 'TOP' | 'BOTTOM' | 'LEFT' | 'RIGHT';

@Component({
  selector: 'app-zone-marker',
  standalone: true,
  templateUrl: './zone-marker.component.html',
  styleUrl: './zone-marker.component.css',
  host: {
    '[class.door-marker-host]': "type() === 'DOOR_CLOSED' || type() === 'DOOR_OPEN'",
    '[class.door-open-host]': "type() === 'DOOR_OPEN'",
    '[class.door-locked-host]': "type() === 'DOOR_CLOSED' && locked()",
    '[class.marker-red]': "color() === 'RED'",
    '[class.marker-blue]': "color() === 'BLUE'",
    '[class.marker-green]': "color() === 'GREEN'",
    '[class.switch-marker-host]': "type() === 'SWITCH'",
    '[class.exit-locked-host]': "type() === 'EXIT' && locked()",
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
  readonly color = input<TacticalColor>('RED');
  readonly locked = input(false);
  readonly label = input('');

  protected markerTitle(): string {
    switch (this.type()) {
      case 'DOOR_CLOSED': return this.locked()
        ? `Puerta ${this.colorName()} bloqueada`
        : `Puerta ${this.colorName()} cerrada`;
      case 'DOOR_OPEN': return 'Puerta abierta';
      case 'SPAWN': return `Zona de aparición ${this.colorName()} #${this.spawnOrder() ?? 99}`;
      case 'EXIT': return this.locked() ? 'Salida bloqueada' : 'Salida abierta';
      case 'CHEST_CLOSED': return 'Cofre de búsqueda cerrado · Buscar disponible';
      case 'CHEST_OPEN': return 'Cofre de búsqueda abierto y vacío';
      case 'OBJECTIVE': return this.label() ? `Objetivo: ${this.label()}` : 'Objetivo pendiente';
      case 'START': return `Posición inicial ${this.spawnOrder() ?? 1}`;
      case 'SWITCH': return `Interruptor ${this.colorName()}`;
      case 'NOTE': return `Nota de escenario ${this.label()}`;
    }
  }

  private colorName(): string {
    return { RED: 'roja', BLUE: 'azul', GREEN: 'verde' }[this.color()];
  }
}
