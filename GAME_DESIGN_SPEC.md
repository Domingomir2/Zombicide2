# Especificación de Diseño y Desarrollo: "Dead Sector" (Clon Táctico estilo Zombicide)

## 1. Visión General del Proyecto
* **Género:** Estrategia táctica por turnos (estilo juego de mesa *Zombicide*).
* **Plataforma:** Web Multijugador Cooperativo (100% Client-Side en Angular conectado directamente a **Neon Data API** sin servidor backend intermedio).
* **Stack Tecnológico:**
  * **Frontend:** Angular (Standalone Components, Signals para estado reactivo, `HttpClient`), TypeScript estricto, CSS Grid/Flexbox.
  * **Base de Datos y API (Cloud):** **PostgreSQL en Neon** utilizando **Neon Data API (REST)** para leer y actualizar el estado de la partida directamente desde el navegador mediante peticiones HTTPS (`GET`, `POST`, `PATCH`) con control de concurrencia optimista (`version`).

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

### Frontend (`src/app/`)
* `core/models/`: Añadir `multiplayer.models.ts` (`GameSession`, `PlayerSlot`, `WsMessage`).
* `core/services/`:
  * `game-state.service.ts`: Mantiene los Signals locales sincronizados con el estado recibido desde el servidor. Cada acción del jugador envía un comando al backend y actualiza el estado global.
  * `multiplayer-sync.service.ts`: Gestiona la conexión WebSocket con el servidor, creación/unión a salas por código (`roomCode`), reconexión automática y recepción de eventos de otros jugadores en tiempo real.

* `src/environments/`: `environment.ts` con `neonApiUrl` (endpoint REST de Neon Data API) y `neonApiKey` / token público.
* `core/models/`: Añadir `multiplayer.models.ts` (`GameRecord`, `PlayerAssignment`, `MultiplayerState`).
* `core/services/`:
  * `game-state.service.ts`: Mantiene los Signals locales sincronizados con la nube. Cada vez que el jugador local ejecuta una acción, guarda el nuevo estado en Neon y aumenta `version`.
  * `neon-sync.service.ts`: Servicio Angular (`HttpClient`) encargado de:
    1. Crear partidas (`POST /games`) y unirse por código de sala (`GET /games?room_code=eq.XXXX`).
    2. Persistir cambios (`PATCH /games?room_code=eq.XXXX&version=eq.N`) evitando colisiones simultáneas.
    3. **Sincronización automática (Smart Polling):** Consultar cada `1500ms` (pausado mientras el usuario local está ejecutando una animación) si `version` en Neon es mayor que la versión local para descargar y aplicar los movimientos de otros jugadores en todos los navegadores.


---

## 3. Reglas y Mecánicas Core (Estilo Zombicide)

### 3.1. El Tablero (Zonas) y Restricciones Espaciales
* Tablero basado en una cuadrícula de **Zonas** (ej. 6x6 o 9x9 dividido en módulos de 3x3).
* **Tipos de Zona:** Calle (`STREET`), Edificio (`BUILDING`), Puerta (`DOOR` - cerrada/abierta), Punto de Aparición (`SPAWN_ZONE`), Objetivo (`OBJECTIVE`), Salida (`EXIT`).
* **Movimiento y Ataque Ortogonal Estricto:** Todas las adyacencias, cálculos de distancia, movimientos y ataques (tanto cuerpo a cuerpo como a distancia) son **estrictamente ortogonales** (Norte, Sur, Este, Oeste). **Está prohibido moverse o atacar en diagonal.**
* **Línea de Visión (LoS):** En calles es infinita en línea recta ortogonal; dentro de edificios solo alcanza a la zona adyacente ortogonal si hay una puerta abierta.

### 3.2. Supervivientes, Nivel de Peligro y Árbol de Habilidades
* El jugador controla de **2 a 4 supervivientes**.
* Cada superviviente tiene un **árbol de habilidades único** dividido en 4 niveles de peligro:
  * **Azul (0-6 XP):** Habilidad inicial automática (ej. *Esprintar*, *+1 Acción de Búsqueda gratis*, *Empieza con Katana*).
  * **Amarillo (7-18 XP):** **+1 Acción** (pasa a 4 acciones por turno, fijo).
  * **Naranja (19-42 XP):** **Elección de 1 entre 2 habilidades** (ej. *+1 Dado en combate* o *+1 a la tirada de dados*).
  * **Rojo (43+ XP):** **Elección de 1 entre 3 habilidades definitivas** (ej. *+1 Daño*, *+1 Acción de combate gratis* o *Suerte: repetir tirada*).
* **Selección al Subir de Nivel:** En el instante en que un superviviente alcanza los umbrales de XP **Naranja (19 XP)** o **Rojo (43 XP)** (y tiene más de una opción disponible), se abre automáticamente un modal de **Subida de Nivel** que pausa el flujo y obliga al jugador a elegir qué habilidad desbloquear para el resto de la partida.
* **Ficha de Habilidades del Superviviente:** Al hacer clic sobre cualquier superviviente (en el tablero o en su retrato del HUD), se abre una ventana/panel (similar al modal de mochila) que muestra sus estadísticas, las **habilidades ya desbloqueadas** (activas) y las **habilidades bloqueadas/disponibles** para los siguientes niveles con su descripción.
* *Regla de Oro de Zombicide:* El nivel de aparición de zombis se basa en el superviviente con el **nivel más alto** en el tablero.


### 3.3. Entidades Zombis
1. **Caminante (Walker):** 1 acción, 1 HP (Daño 1 para matar), 1 XP.
2. **Corredor (Runner):** 2 acciones por turno, 1 HP, 1 XP.
3. **Gordo (Fatty):** 1 acción, 2 HP (requiere arma de Daño 2+), 1 XP.
4. **Abominación (Abomination):** 1 acción, 3 HP (requiere Daño 3 o Cóctel Molotov), 5 XP.

* **Distinción Visual e Inspección:** En cada zona del tablero, los zombis deben agruparse o mostrarse con iconos/badges distintos según su `ZombieType` (indicando cantidad por tipo). Al hacer hover o clic sobre un zombi (o su icono en el tablero), se debe mostrar un panel o tooltip con sus estadísticas actuales (HP, Acciones, Daño requerido para matarlo y XP que otorga).

### 3.4. Estructura del Turno (Detalle de Reglas y Acciones)
* **Búsqueda con Inventario Lleno (Descarte / Reorganización):** Al ejecutar **Buscar** en un edificio sin zombis y robar una carta (`Weapon`), si tanto las 2 manos (`equipped`) como los 3 huecos de mochila (`backpack`) están llenos, se muestra un modal de **"Carta Encontrada (Inventario Lleno)"**. Desde ahí el jugador puede:
  * Equipar o guardar la nueva carta descartando una existente (o usándola inmediatamente si es un consumible), o
  * Descartar directamente la carta recién encontrada sin perder su efecto de búsqueda.
* **Intercambiar Objetos entre Supervivientes (1 Acción):** Si el superviviente activo comparte la **misma zona** (`zoneId`) con otro superviviente, se habilita el botón **"Intercambiar"** en el HUD. Al pulsarlo, se abre una vista dual con los inventarios (`equipped` y `backpack`) de ambos supervivientes, permitiendo mover y reorganizar libremente objetos entre los dos por el coste de **1 única acción** para el superviviente activo al confirmar.

* **Auto-equipar al Buscar:** Al ejecutar la acción **Buscar** en un edificio sin zombis y obtener un arma (`Weapon`), el sistema debe comprobar si el superviviente tiene algún hueco libre (`null`) en sus manos (`equipped` o `equipped`). Si hay espacio libre, se equipa automáticamente en el primer hueco disponible sin gastar acciones adicionales; solo si ambas manos están llenas pasa a la mochila (`backpack`) o abre el modal de inventario si también está llena.
* **Deshacer Acciones (Undo paso a paso):** Durante la **Fase de Jugadores**, el jugador dispone de un botón **"Deshacer Acción"** en el HUD que revierte las acciones realizadas **una a una en orden inverso** (LIFO) dentro del turno actual (movimientos, apertura de puertas, ataques, reorganización de inventario, búsquedas, ruido). El historial de deshacer se limpia automáticamente al finalizar la Fase de Jugadores e iniciar la Fase de Zombis.

* **Coste de Movimiento y Escape:** Moverse a una zona adyacente ortogonal cuesta **1 acción base**, más **1 acción adicional por cada zombi presente en la zona de origen** (ej. salir de una casilla con 2 zombis cuesta `1 + 2 = 3 acciones`). Si el superviviente no tiene `actionsLeft` suficientes para cubrir el coste total, no puede abandonar la zona.
* **Reorganizar Inventario e Inspección de Equipo (1 Acción):**
  * Abre un modal o panel en el HUD que permite intercambiar libremente armas entre los 2 huecos de mano (`equipped`) y los 3 huecos de mochila (`backpack`), así como descartar objetos. Toda la reorganización realizada en esa ventana consume **1 única acción** al confirmar.
  * **Tooltip de Armas/Objetos:** Tanto en los huecos equipados como al hacer hover/posicionarse sobre cualquier objeto de la mochila (`backpack`), se debe mostrar un tooltip o panel de detalle con todas sus estadísticas (`range`, `dice`, `accuracy`, `damage`, `isNoisy`, `canOpenDoors`).
* **Reglas de Combate y Prioridad de Blancos:**
  * **Alcance (Rango):** Al seleccionar un arma equipada y pulsar "Atacar", el tablero resalta las zonas válidas ortogonales según el `range: [min, max]` del arma y la Línea de Visión (LoS).
  * **Combate Cuerpo a Cuerpo (`range: [0, 0]`):** El jugador puede elegir manualmente a qué zombi específico de su zona dirigir los impactos.
  * **Combate a Distancia (`maxRange >= 1` - Prioridad de Blancos Clásica):** El jugador elige la **zona objetivo** en rango y LoS, pero **no elige el blanco individual**. Los impactos obtenidos se asignan automáticamente siguiendo el orden estricto de prioridad de Zombicide:
    1. **Otros Supervivientes** en la zona objetivo (fuego amigo; reciben 1 herida por impacto).
    2. **Caminantes (`WALKER`)** (y Corredores si comparten prioridad o según regla estándar: Caminantes -> Gordos/Abominaciones -> Corredores). *Orden exacto a implementar:* **Supervivientes -> Caminantes (`WALKER`) -> Gordos (`FATTY`) / Abominaciones (`ABOMINATION`) -> Corredores (`RUNNER`)**. (Si el arma no tiene `damage` suficiente para matar a un Gordo o Abominación, absorbe el impacto sin morir y detiene el daño a objetivos de menor prioridad).

1. **Fase de Jugadores:** Se activan los supervivientes en el orden que el jugador elija.
   * *Acciones disponibles:* Moverse (coste `1 + zombis en zona`), Buscar (solo en edificios sin zombis, 1 vez por turno), Abrir Puerta (genera ruido y revela zombis dentro del edificio), Combate Cuerpo a Cuerpo, Combate a Distancia, Reorganizar Inventario, Hacer Ruido, Interactuar con Objetivo.
2. **Fase de Zombis:**
   * **Activación:** Todos los zombis atacan (si están en la misma zona que un superviviente, hacen 1 herida automática) o se mueven 1 zona ortogonal hacia el superviviente visible o hacia la zona con más **Fichas de Ruido**. *Nota: Si un grupo de zombis tiene dos caminos iguales, se dividen.*
   * **Aparición (Spawn):** Por cada `SPAWN_ZONE`, se roba una carta de aparición que genera zombis según el color del nivel de peligro más alto del equipo.
3. **Fase Final:** Se limpian las fichas de ruido y comienza el siguiente turno.

### Fase 3.5: Gestión de Inventario, Reglas Tácticas de Movimiento/Combate e Inspección
* **Objetivo:** Implementar las restricciones tácticas de movimiento, prioridad de blancos a distancia, ortogonalidad estricta e inspección de items/zombis.
* **Tareas:**
  1. **Ortogonalidad y Coste de Escape (`BoardService`):** Asegurar que `getValidMoveZones`, `getValidAttackZones`, `hasLineOfSight` y el pathfinding solo evalúen conexiones ortogonales (`dx === 0 || dy === 0`). Calcular el coste de movimiento como `1 + zombiesInCurrentZone` y bloquear el movimiento si `survivor.actionsLeft < moveCost`.
  2. **Prioridad de Blancos a Distancia (`CombatService`):** En ataques con `range[1] > 0`, resolver los impactos automáticamente en el orden: `Survivor` -> `WALKER` -> `FATTY` / `ABOMINATION` -> `RUNNER`. Mantener la selección manual de zombi solo para ataques cuerpo a cuerpo (`range[1] === 0`).
  3. **Inventario y Tooltips de Armas (`features/hud/`):** Implementar el modal de reorganización (1 acción al confirmar) y añadir tooltips detallados al pasar el cursor sobre cualquier arma en `equipped` o `backpack` mostrando rango, dados, precisión, daño, ruido y apertura de puertas.
  4. **Visualización e Info de Zombis (`BoardComponent`):** Renderizar fichas diferenciadas por `ZombieType` dentro de cada zona y habilitar un tooltip/panel leyendo `ZOMBIE_CATALOG`.

### Fase 3.6: Auto-equipamiento en Búsqueda e Historial de Deshacer (Undo)
* **Objetivo:** Agilizar la gestión de equipo tras buscar y permitir revertir errores tácticos paso a paso durante el turno del jugador.
* **Tareas:**
  1. **Auto-equipamiento (`GameStateService` / `CombatService`):** Al resolver la acción `search()`, verificar `equipped.findIndex(slot => slot === null)`. Si existe índice válido (`0` o `1`), asignar ahí la carta robada; de lo contrario, buscar hueco en `backpack` o disparar el modal de descarte/intercambio.
  2. **Pila de Deshacer (`GameStateService`):** Mantener un Signal `actionHistory = signal<GameSnapshot[]>([])`. Antes de ejecutar cada acción válida del jugador, clonar de forma inmutable el estado relevante (`structuredClone`) y apilarlo. Implementar `undoLastAction()` para restaurar el último snapshot y actualizar el log. Vaciar `actionHistory` al pasar a la Fase de Zombis.
  3. **Botón en el HUD (`features/hud/`):** Añadir el botón "Deshacer" deshabilitado cuando `actionHistory().length === 0` o fuera de la Fase de Jugadores, mostrando en su tooltip qué acción se va a revertir.

### Fase 3.7: Intercambio entre Supervivientes, Búsqueda Llena y Árbol de Habilidades
* **Objetivo:** Implementar el comercio entre supervivientes adyacentes, la gestión de inventario lleno al buscar y el sistema progresivo de habilidades estilo Zombicide.
* **Tareas:**
  1. **Intercambio entre Supervivientes (`features/hud/` y `GameStateService`):** Detectar mediante un `computed` si hay otro superviviente en la misma `zoneId`. Abrir un modal dual que permita mover items entre `equipped` y `backpack` de ambos personajes gastando 1 acción del personaje activo al guardar.
  2. **Modal de Carta Encontrada con Inventario Lleno:** Si `search()` roba un objeto y no hay huecos `null` en manos ni mochila, guardar temporalmente `pendingFoundItem` en `GameStateService` y abrir el modal para intercambiar/descartar o usar el objeto.
  3. **Árbol de Habilidades y Modal de Nivel (`features/hud/` y `CombatService`):** Definir perfiles distintos de `SurvivorSkillTree` para cada personaje. Al sumar XP, detectar cambio de tier (`BLUE` -> `YELLOW` -> `ORANGE` -> `RED`); desbloquear automáticamente `YELLOW` (+1 acción) y abrir modal obligatorio de elección en `ORANGE` y `RED`. Aplicar los modificadores de `unlockedSkills` (`+1 dado`, `+1 daño`, `+1 precisión`, etc.) en `CombatService`.
  4. **Inspección de Superviviente:** Al hacer clic en un superviviente (en tablero o HUD), abrir el panel con sus habilidades desbloqueadas y futuras opciones por nivel.

### 3.8. Multijugador Cooperativo, Seguridad RLS y Sincronización (Neon Data API)
* **Seguridad RLS en Neon mediante Cabecera HTTP:** Toda petición HTTPS desde Angular (`GET`, `POST`, `PATCH`) debe enviar la cabecera personalizada `'x-room-code'` con el código de sala en mayúsculas. Las políticas **Row-Level Security (RLS)** en PostgreSQL validan `room_code = get_request_room_code()`, bloqueando el listado global de partidas (`SELECT *`) y prohibiendo cualquier `DELETE` desde el navegador.
* **Salas y Lobby Cooperativo:**
  * Antes de entrar al tablero, el jugador pasa por un **Lobby** donde introduce su nombre y elige entre **Crear Sala** (genera código de 6 caracteres y crea la partida en Neon) o **Unirse a Sala** (introduce un código existente).
  * Dentro de la sala de espera (o desde el panel superior en partida), se muestran los jugadores conectados y la lista de supervivientes disponibles para que cada jugador reclame o ceda el control de los supervivientes que manejará.
* **Control por Jugador:** Cada jugador tiene un `playerId` único guardado en `sessionStorage` asociado a sus `controlledSurvivorIds`. En el tablero y el HUD, solo se pueden ejecutar acciones con los supervivientes asignados al `playerId` local.
* **Guardado y Sincronización Continua:**
  1. **Escritura Optimista:** Tras cada acción válida del jugador local, `NeonSyncService` envía un `PATCH /games?room_code=eq.X&version=eq.Y` incrementando `version + 1`. Si otro jugador actuó antes (0 filas actualizadas), recarga el estado remoto y notifica el conflicto.
  2. **Polling Automático (`1500ms`):** Consulta periódicamente `version, players, state`. Si `remoteVersion > localVersion`, actualiza los Signals de `GameStateService` y refresca el tablero y el log en todos los navegadores.
* **Esquema SQL requerido en Neon:**
  ```sql
  CREATE TABLE games (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_code VARCHAR(10) UNIQUE NOT NULL,
    version INT NOT NULL DEFAULT 1,
    players JSONB NOT NULL DEFAULT '[]'::jsonb,
    state JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ```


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

export type SkillId =
  | 'START_WITH_WEAPON'
  | 'FREE_SEARCH'
  | 'PLUS_ONE_ACTION'
  | 'PLUS_ONE_DICE'
  | 'PLUS_ONE_TO_HIT'
  | 'PLUS_ONE_DAMAGE'
  | 'FREE_COMBAT_ACTION'
  | 'LUCKY_REROLL';

export interface Skill {
  id: SkillId;
  name: string;
  description: string;
  tier: DangerLevel;
}

export interface SurvivorSkillTree {
  BLUE: Skill[];   // 1 habilidad inicial
  YELLOW: Skill[]; // 1 habilidad (+1 Acción)
  ORANGE: Skill[]; // 2 opciones a elegir 1
  RED: Skill[];    // 3 opciones a elegir 1
}

// Actualizar la interfaz Survivor con estas propiedades:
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
  skillTree: SurvivorSkillTree;
  unlockedSkills: Skill[];
  pendingLevelUpTier: DangerLevel | null; // Dispara el modal de selección de habilidad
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

export interface GameSnapshot {
  survivors: Survivor[];
  zombies: Zombie[];
  zones: Zone[];
  equipmentDeck: Weapon[];
  combatLog: string[];
  actionDescription: string;
}

export interface PlayerAssignment {
  playerId: string;
  playerName: string;
  controlledSurvivorIds: string[];
  lastSeenAt: string;
}

export interface PersistedGameState extends GameSnapshot {
  currentPhase: 'PLAYER_PHASE' | 'ZOMBIE_PHASE' | 'VICTORY' | 'DEFEAT';
  turnNumber: number;
  activeSurvivorId: string;
}

export interface NeonGameRow {
  id?: string;
  room_code: string;
  version: number;
  players: PlayerAssignment[];
  state: PersistedGameState;
  updated_at?: string;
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

### Fase 6: Multijugador Cooperativo 100% Frontend con Neon Data API
* **Objetivo:** Permitir partidas compartidas entre distintos ordenadores sin servidor backend, persistiendo el estado en PostgreSQL (Neon) mediante su API REST y sincronizando los navegadores cada 1.5 segundos.
* **Tareas:**
  1. **Configuración y Modelos (`environment.ts` y `multiplayer.models.ts`):** Configurar `neonApiUrl` y las cabeceras de autenticación HTTP, e implementar las interfaces `NeonGameRow`, `PlayerAssignment` y `PersistedGameState`.
  2. **Servicio de Sincronización (`NeonSyncService`):** Implementar `createGame()`, `joinGame(roomCode)`, `claimSurvivor()`, `pushStateUpdate()` (con validación optimista `version=eq.${currentVersion}`) y el polling periódico cada `1500ms` con RxJS (`interval` + `switchMap` + `filter`) que actualiza `GameStateService` cuando detecta una `version` superior en Neon.
  3. **Lobby Multijugador (`features/lobby/`):** Pantalla inicial donde el usuario introduce su nombre y elige **Crear Nueva Partida** (muestra el código de sala generado con botón de copiar) o **Unirse con Código**, además de seleccionar qué superviviente(s) controla cada jugador.
  4. **Restricción de Turno y UI Cooperativa:** Bloquear los controles de acción cuando el superviviente seleccionado pertenezca a otro jugador conectado y mostrar en el HUD quién controla cada superviviente y el indicador de estado de sincronización con la nube.

---

## 6. Instrucciones para GitHub Copilot
1. Usa **Angular Signals** (`signal`, `computed`, `effect`) para toda la reactividad; evita `BehaviorSubject` innecesarios.
2. Mantén la lógica de reglas pura dentro de los servicios (`BoardService`, `CombatService`) y deja los componentes solo para presentación e interacción UI.
3. Añade comentarios JSDoc en funciones complejas (como cálculo de Línea de Visión y Pathfinding).
4. Escribe toda la interfaz de usuario (textos, botones, logs) en **Español**, pero mantén el código (variables, clases, métodos) en **Inglés**.
