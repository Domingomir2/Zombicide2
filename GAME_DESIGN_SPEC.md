# Especificación de Diseño y Desarrollo: "Dead Sector" (Clon Táctico estilo Zombicide)

## 1. Visión General del Proyecto
* **Género:** Estrategia táctica por turnos (estilo juego de mesa *Zombicide*).
* **Plataforma:** Web (100% Client-Side, sin backend).
* **Stack Tecnológico:** Angular (Standalone Components, Signals para estado reactivo), TypeScript estricto, CSS Grid/Flexbox (o HTML5 Canvas/SVG para el tablero).
* **Objetivo:** Crear un juego jugable por fases donde un equipo de supervivientes debe cumplir objetivos en un tablero modular mientras sobrevive a oleadas de zombis controlados por IA.

---

## 2. Arquitectura del Proyecto (Angular)
Estructura recomendada dentro de `src/app/`:
* `core/models/`: Interfaces y tipos (`game.models.ts`, `entity.models.ts`, `card.models.ts`, `board.models.ts`).
* `core/services/`:
  * `game-state.service.ts`: Estado global mediante Angular Signals (turno actual, fase, nivel de peligro, log de combate).
  * `board.service.ts`: Generación del mapa, cálculo de distancias, líneas de visión (LoS) y pathfinding (BFS/A*).
  * `combat.service.ts`: Tiradas de dados, resolución de ataques, ruido y reparto de experiencia (XP).
  * `ai-director.service.ts`: Lógica de movimiento de zombis y aparición (Spawn) según el nivel de peligro.
* `features/board/`: Componentes visuales del tablero, casillas (zonas), fichas de supervivientes y zombis.
* `features/hud/`: Panel de control del superviviente activo, inventario, botones de acción y log de eventos.

---

## 3. Reglas y Mecánicas Core (Estilo Zombicide)

### 3.1. El Tablero (Zonas)
* Tablero basado en una cuadrícula de **Zonas** (ej. 6x6 o 9x9 dividido en módulos de 3x3).
* **Tipos de Zona:** Calle (`STREET`), Edificio (`BUILDING`), Puerta (`DOOR` - cerrada/abierta), Punto de Aparición (`SPAWN_ZONE`), Objetivo (`OBJECTIVE`), Salida (`EXIT`).
* **Línea de Visión (LoS):** En calles es infinita en línea recta; dentro de edificios solo alcanza a la zona adyacente si hay una puerta abierta.

### 3.2. Supervivientes y Nivel de Peligro
* El jugador controla de **2 a 4 supervivientes**.
* Cada superviviente tiene **3 Acciones por turno** (aumentan al subir de nivel).
* **Barra de Adrenalina (XP) y Niveles:**
  * **Azul (0-6 XP):** Nivel inicial (3 acciones).
  * **Amarillo (7-18 XP):** +1 Acción (4 acciones).
  * **Naranja (19-42 XP):** Nueva habilidad (ej. +1 dado en combate).
  * **Rojo (43+ XP):** Habilidad definitiva (ej. +1 daño).
* *Regla de Oro de Zombicide:* El nivel de aparición de zombis se basa en el superviviente con el **nivel más alto** en el tablero.

### 3.3. Entidades Zombis
1. **Caminante (Walker):** 1 acción, 1 HP (Daño 1 para matar), 1 XP.
2. **Corredor (Runner):** 2 acciones por turno, 1 HP, 1 XP.
3. **Gordo (Fatty):** 1 acción, 2 HP (requiere arma de Daño 2+), 1 XP.
4. **Abominación (Abomination):** 1 acción, 3 HP (requiere Daño 3 o Cóctel Molotov), 5 XP.

* **Distinción Visual e Inspección:** En cada zona del tablero, los zombis deben agruparse o mostrarse con iconos/badges distintos según su `ZombieType` (indicando cantidad por tipo). Al hacer hover o clic sobre un zombi (o su icono en el tablero), se debe mostrar un panel o tooltip con sus estadísticas actuales (HP, Acciones, Daño requerido para matarlo y XP que otorga).

### 3.4. Estructura del Turno (Detalle de Acciones Nuevas)
* **Reorganizar Inventario (1 Acción):** Abre un modal o panel en el HUD que permite intercambiar libremente armas entre los 2 huecos de mano (`equipped`) y los 3 huecos de mochila (`backpack`), así como descartar objetos. Toda la reorganización realizada en esa ventana consume **1 única acción** al confirmar.
* **Selección de Objetivo en Combate:**
  * **Alcance (Rango):** Al seleccionar un arma equipada y pulsar "Atacar", el tablero debe resaltar en rojo/naranja las zonas válidas según el `range: [min, max]` del arma y la Línea de Visión (LoS). El jugador hace clic en la zona objetivo.
  * **Selección de Zombi:** Dentro de la zona objetivo elegida (tanto en cuerpo a cuerpo como a distancia), el jugador puede seleccionar específicamente a qué zombi o tipo de zombi dirigir el ataque (nota: si hay reglas de prioridad de disparo a distancia, aplicarlas o permitir selección manual según el modo de arma).

1. **Fase de Jugadores:** Se activan los supervivientes en el orden que elija el jugador.
   * *Acciones disponibles:* Moverse (1 zona), Buscar (solo en edificios sin zombis, 1 vez por turno), Abrir Puerta (genera ruido y revela zombis dentro del edificio), Combate Cuerpo a Cuerpo, Combate a Distancia, Reorganizar Inventario, Hacer Ruido, Interactuar con Objetivo.
2. **Fase de Zombis:**
   * **Activación:** Todos los zombis atacan (si están en la misma zona que un superviviente, hacen 1 herida automática) o se mueven 1 zona hacia el superviviente visible o hacia la zona con más **Fichas de Ruido**. *Nota: Si un grupo de zombis tiene dos caminos iguales, se dividen.*
   * **Aparición (Spawn):** Por cada `SPAWN_ZONE`, se roba una carta de aparición que genera zombis según el color del nivel de peligro más alto del equipo.
3. **Fase Final:** Se limpian las fichas de ruido y comienza el siguiente turno.

### Fase 3.5: Gestión de Inventario, Apuntado Táctico e Inspección de Zombis
* **Objetivo:** Mejorar la interacción táctica en el tablero y el HUD sin romper la reactividad basada en Signals.
* **Tareas:**
  1. **Inventario:** Crear un componente/modal de gestión de inventario en `features/hud/` para mover items entre `equipped` y `backpack` gastando 1 acción al guardar cambios.
  2. **Apuntado de Zona y Zombi:** Añadir un estado de "Modo Apuntado" (`targetingMode` Signal) en `GameStateService` que guarde el arma activa, resalte las zonas en rango válido en `BoardComponent`, permita elegir la zona destino y luego elegir la instancia concreta del zombi a atacar.
  3. **Visualización e Info de Zombis:** Renderizar fichas diferenciadas por `ZombieType` dentro de cada zona (ej. color/icono/etiqueta distinta para Walker, Runner, Fatty, Abomination) y habilitar un tooltip o panel de inspección leyendo `ZOMBIE_CATALOG`.

---

## 4. Modelos de Datos Base (TypeScript)
Copilot debe usar estas interfaces como base estricta:

```typescript
export type DangerLevel = 'BLUE' | 'YELLOW' | 'ORANGE' | 'RED';
export type ZombieType = 'WALKER' | 'RUNNER' | 'FATTY' | 'ABOMINATION';
export type ZoneType = 'STREET' | 'BUILDING' | 'EXIT';

export interface Weapon {
  id: string;
  name: string;
  range: [number, number]; // [min, max] ej. [0, 0] melee, [1, 2] distancia
  dice: number;
  accuracy: number; // Valor mínimo en d6 (ej. 4 significa 4+)
  damage: number;
  isNoisy: boolean;
  canOpenDoors: boolean;
}

export interface Survivor {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  xp: number;
  actionsLeft: number;
  zoneId: string;
  equipped: [Weapon | null, Weapon | null]; // 2 manos
  backpack: (Weapon | null)[]; // 3 huecos
  hasSearchedThisTurn: boolean;
}

export interface Zombie {
  id: string;
  type: ZombieType;
  zoneId: string;
  hp: number;
}

// Añadir debajo de la interfaz Zombie en la Sección 4:
export interface ZombieStats {
  type: ZombieType;
  name: string;
  maxHp: number;
  actionsPerTurn: number;
  minDamageRequired: number;
  xpReward: number;
  description: string;
}

export const ZOMBIE_CATALOG: Record<ZombieType, ZombieStats> = {
  WALKER: { type: 'WALKER', name: 'Caminante', maxHp: 1, actionsPerTurn: 1, minDamageRequired: 1, xpReward: 1, description: 'Zombi estándar lento.' },
  RUNNER: { type: 'RUNNER', name: 'Corredor', maxHp: 1, actionsPerTurn: 2, minDamageRequired: 1, xpReward: 1, description: 'Se activa dos veces por turno.' },
  FATTY: { type: 'FATTY', name: 'Gordo', maxHp: 2, actionsPerTurn: 1, minDamageRequired: 2, xpReward: 1, description: 'Requiere armas de daño 2 o superior.' },
  ABOMINATION: { type: 'ABOMINATION', name: 'Abominación', maxHp: 3, actionsPerTurn: 1, minDamageRequired: 3, xpReward: 5, description: 'Monstruo imparable. Requiere daño 3 o Molotov.' }
};


export interface Zone {
  id: string;
  x: number;
  y: number;
  type: ZoneType;
  noiseTokens: number;
  hasObjective: boolean;
  isSpawnZone: boolean;
  connections: {
    targetZoneId: string;
    hasDoor: boolean;
    isDoorOpen: boolean;
  }[];
}
```

---

## 5. Plan de Implementación por Fases (Prompts para Copilot)

### Fase 1: Modelos y Estado Base
* **Objetivo:** Crear las interfaces en `game.models.ts` y configurar `GameStateService` con Angular Signals.
* **Entregable:** Un mapa de prueba estático de 4x4 zonas con 2 supervivientes y armas iniciales (ej. Sartén, Pistola, Palanca).

### Fase 2: Renderizado del Tablero y Movimiento
* **Objetivo:** Crear el componente `BoardComponent` usando CSS Grid.
* **Mecánica:** Al seleccionar un superviviente, resaltar las zonas adyacentes válidas (sin muros ni puertas cerradas). Permitir moverse gastando 1 acción. Implementar acción de "Abrir Puerta" si tiene un arma adecuada.

### Fase 3: Sistema de Combate y Búsqueda
* **Objetivo:** Implementar `CombatService` y el mazo de cartas de equipo.
* **Mecánica:**
  * Botón de ataque que lanza `N` dados de 6 caras (`Math.floor(Math.random() * 6) + 1`).
  * Aplicar prioridad de objetivos en combate a distancia (en Zombicide, los disparos impactan primero a otros supervivientes en la zona, luego Caminantes, Gordos, Corredores y Abominación).
  * Implementar acción "Buscar" en edificios para obtener armas del mazo.

### Fase 4: Inteligencia Artificial de Zombis y Spawn
* **Objetivo:** Implementar `AiDirectorService` para ejecutar la Fase de Zombis automáticamente con animaciones/retardos (`async/await` de 500ms entre pasos para legibilidad).
* **Mecánica:**
  * Algoritmo BFS (Breadth-First Search) para calcular la ruta más corta hacia la zona con línea de visión a un superviviente o mayor cantidad de ruido.
  * Lógica de división de hordas si hay empate de rutas.
  * Generador de oleadas en los `SPAWN_ZONE` leyendo el `DangerLevel` global.

### Fase 5: Condiciones de Victoria/Derrota y Persistencia
* **Objetivo:** Añadir pantalla de inicio, selector de misiones (JSON estáticos) y guardado automático en `localStorage`.
* **Mecánica:**
  * **Victoria:** Recoger todos los objetivos y llevar a todos los supervivientes vivos a la zona `EXIT`.
  * **Derrota:** Muere cualquier superviviente (regla clásica hardcore) o se agotan las miniaturas de un tipo de zombi (activación extra).

---

## 6. Instrucciones para GitHub Copilot
1. Usa **Angular Signals** (`signal`, `computed`, `effect`) para toda la reactividad; evita `BehaviorSubject` innecesarios.
2. Mantén la lógica de reglas pura dentro de los servicios (`BoardService`, `CombatService`) y deja los componentes solo para presentación e interacción UI.
3. Añade comentarios JSDoc en funciones complejas (como cálculo de Línea de Visión y Pathfinding).
4. Escribe toda la interfaz de usuario (textos, botones, logs) en **Español**, pero mantén el código (variables, clases, métodos) en **Inglés**.
