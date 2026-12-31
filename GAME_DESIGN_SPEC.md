# Especificación de Diseño y Desarrollo: "Dead Sector" (Clon Táctico estilo Zombicide)

## 1. Visión General del Proyecto
* **Género:** Estrategia táctica por turnos (estilo juego de mesa *Zombicide*).
* **Plataforma:** Web Multijugador Cooperativo (100% Client-Side en Angular conectado directamente a **Supabase** sin servidor backend propio).
* **Stack Tecnológico:**
  * **Frontend:** Angular (Standalone Components, Signals para estado reactivo, `HttpClient`), TypeScript estricto, CSS Grid/Flexbox.
  * **Base de Datos y API (Cloud):** **PostgreSQL administrado por Supabase** utilizando PostgREST, RPC PostgreSQL atómicas, Auth, Realtime y Row-Level Security (RLS). El navegador usa exclusivamente la clave pública `publishable`/`anon`.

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
  * `features/board/`: Componentes visuales del tablero (`board.component`), marcadores gráficos SVG (`zone-marker.component`), casillas (zonas), fichas de supervivientes y zombis.

* `src/environments/`: `environment.ts` con `supabaseUrl`, `supabaseAnonKey` y la configuración de sincronización.
* `core/models/`: Añadir `multiplayer.models.ts` (`GameRecord`, `PlayerAssignment`, `MultiplayerState`).
* `core/services/`:
  * `game-state.service.ts`: Mantiene los Signals locales sincronizados con la nube. Cada vez que el jugador local ejecuta una acción, invoca una función RPC y aumenta `version` de forma atómica.
    * `mission-generator.service.ts`: Generador procedural y normalizador de misiones (`generateRandomMission`, `hydrateMapMarkers`) que construye tableros ortogonales conectados (**`3×3`, `6×6`, `8×8` o `9×9`**), asigna automáticamente el orden secuencial de aparición (`spawnOrder`: `1, 2, 3...`), distribuye cofres de búsqueda (`hasSearchChest: true, isChestSearched: false`) en habitaciones clave y ubica objetivos y zona de salida garantizando siempre un camino válido mediante BFS.
    * `mission.service.ts`: Gestiona el catálogo unificado de misiones combinando las **misiones predefinidas estáticas** (disponibles siempre en modo local y sembradas automáticamente en la nube para usuarios nuevos) con las **misiones personalizadas del usuario** (`user_missions` en Supabase / `localStorage`), validando mapas mediante `MissionGeneratorService`.
    * `mission-story-ai.service.ts`: Servicio Angular (`HttpClient`) que extrae el contexto narrativo de la misión (título, descripción corta y nombres de los objetivos) y genera una historia de 3–4 párrafos en español conectando directamente desde el navegador con la API gratuita de **Google Gemini (`gemini-3.5-flash-lite`)** mediante una clave opcional guardada en `localStorage` (`dead_sector_gemini_api_key`, nunca expuesta en el repositorio), con respaldo narrativo local variado y notificación visible del proveedor utilizado.
* `survivor-catalog.service.ts`: Gestiona el catálogo global de supervivientes combinando el catálogo base local (`SURVIVOR_CATALOG` estático como respaldo offline) con los registros dinámicos de `public.survivor_catalog` en Supabase, exponiendo Signals reactivos por pestaña/lote (`STANDARD`, `HALLOWEEN`, etc.) y operaciones de guardado/clonación/borrado para superusuarios.
* `zombie-catalog.service.ts`: Gestiona el catálogo global de enemigos combinando el catálogo base estático local (`ZOMBIE_CATALOG` como respaldo offline) con los registros dinámicos de `public.zombie_catalog` en Supabase, exponiendo Signals reactivos con todas las variantes activas (Caminantes, Tóxicos, Descarnados, Blindados, Corredores, Perros, Cuervos, Abominaciones) y operaciones de creación, clonación y edición para superusuarios.
* `features/zombie-editor/`: Herramienta visual (`ZombieEditorComponent`) accesible exclusivamente cuando `isSuperAdmin()` es `true` para configurar la ficha de juego de cada enemigo (nombre, arquetipo base, PV, acciones/turno, daño mínimo requerido, recompensa XP, habilidades especiales, retrato/icono y peso de aparición) y clonar variantes como plantilla.
* `features/survivor-editor/`: Herramienta visual (`SurvivorEditorComponent`) accesible exclusivamente cuando `isSuperAdmin()` es `true` para crear, clonar, editar (nombre, rol, historia, PV, pestaña/lote, habilidades por nivel y retrato/avatar de ficha) y eliminar supervivientes del catálogo global.

* `features/mission-editor/`: Herramienta visual (`MissionEditorComponent`) que reutiliza la cuadrícula de tablero y `MissionGeneratorService` para crear, editar, validar y guardar misiones personalizadas (prohibiendo la edición directa de misiones predefinidas, aunque permitiendo clonarlas como base).
  * `supabase-sync.service.ts`: Servicio Angular basado en `@supabase/supabase-js` encargado de:
    1. Crear partidas y unirse por código de sala mediante RPC.
    2. Persistir cambios mediante `update_game_state`, usando `expected_version` para evitar colisiones simultáneas.
    3. Suscribirse a cambios Realtime de la sala.
    4. Usar una consulta periódica de respaldo cada `1500ms` solo si Realtime no ha recibido una revisión nueva.


---

## 3. Reglas y Mecánicas Core (Estilo Zombicide)

### 3.1. El Tablero (Zonas) y Restricciones Espaciales
* Tablero basado en una cuadrícula de **Zonas** (ej. 6x6 o 9x9 dividido en módulos de 3x3).
* **Tipos de Zona:** Calle (`STREET`), Edificio (`BUILDING`), Salida (`EXIT`), Inaccesible / Vacío (`VOID`).
* **Zonas Inaccesibles (`VOID`):**
  * Representan huecos estructurales fuera del área jugable (útil para tableros en L, T o pasillos irregulares en cuadrículas `6×6` o `9×9`).
  * **Renderizado Visual:** Se muestran con **fondo negro sólido** (`#050505`), sin cuadrícula interior, sin marcadores de cofre/spawn/objetivo ni niebla de guerra, y no son seleccionables ni clicables durante la partida.
  * **Muro Perimetral Automático:** Toda arista compartida entre una zona jugable (`STREET`, `BUILDING`, `EXIT`) y una casilla `VOID` actúa automáticamente como un **muro infranqueable** (no puede tener puertas, bloquea por completo el movimiento, la Línea de Visión y el pathfinding BFS de supervivientes y zombis).
  * **Sin Generación ni Entidades:** Nunca se generan zombis (`Spawn`), cofres, objetivos ni supervivientes dentro de una zona `VOID`.
* **Movimiento y Ataque Ortogonal Estricto:** Todas las adyacencias, cálculos de distancia, movimientos y ataques (tanto cuerpo a cuerpo como a distancia) son **estrictamente ortogonales** (Norte, Sur, Este, Oeste). **Está prohibido moverse o atacar en diagonal.**
* **Línea de Visión (LoS):** En calles es infinita en línea recta ortogonal; dentro de edificios solo alcanza a la zona adyacente ortogonal si hay una puerta abierta.
* **Niebla de Guerra y Revelación de Edificios / Habitaciones (`Fog of War`):**
  * **Estado de Visibilidad (`isRevealed` / `hasSpawned`):** Todas las zonas de tipo `BUILDING` comienzan cubiertas por **Niebla de Guerra** (`isRevealed: false`, `hasSpawned: false`), salvo aquellas donde inicien supervivientes. Mientras una zona tenga `isRevealed === false`, el tablero (`BoardComponent`) oculta visualmente su contenido interior (zombis, fichas de objetivo o detalles internos) bajo una capa oscura de niebla con icono de zona inexplorada.
  * **Apertura de Puerta Perimetral (Calle -> Edificio):** Al abrir una puerta exterior hacia un edificio (`STREET` -> `BUILDING`), se **descubren todas las casillas `BUILDING` que componen ese edificio completo** (`isRevealed = true`), disipando la niebla de guerra de todo el inmueble. Además, se ejecuta un recorrido BFS desde la sala de entrada para localizar **todas las habitaciones conectadas mediante pasos abiertos o puertas abiertas** (`isDoorOpen === true` o sin puerta) cuyo `hasSpawned === false`, generando en cada una de ellas su carta de aparición de zombis (`AiDirectorService`) y marcándolas con `hasSpawned = true`.
  * **Apertura de Puerta Interior (Habitación -> Habitación):** Al abrir una puerta cerrada dentro de un edificio (`BUILDING` -> `BUILDING`), se aplica exactamente la misma regla: se revelan (`isRevealed = true`) las habitaciones recién conectadas al otro lado de la puerta y, por cada habitación del grupo conectado sin puertas cerradas de por medio cuyo `hasSpawned === false`, se generan zombis según el `DangerLevel` global y se marca `hasSpawned = true`.
  * **Iconografía y Elementos Gráficos del Tablero (`BoardComponent`):** Cada zona debe renderizar elementos gráficos SVG/iconográficos claros en sus bordes o interior para facilitar la lectura táctica sin depender solo de texto:
  1. **Puertas Cerradas y Abiertas (incluso sobre Niebla de Guerra):** Las conexiones con `hasDoor: true` muestran un marcador gráfico de puerta situado exactamente en la arista/borde entre ambas zonas (Norte, Sur, Este, Oeste):
     * **Puerta Cerrada (`!isDoorOpen`):** Icono gráfico de puerta blindada/cerrada en color rojo/ámbar (`🚪🔒` o SVG de hoja cerrada con cerrojo).
     * **Puerta Abierta (`isDoorOpen`):** Icono gráfico de puerta abierta en **color gris** (`#94a3b8` / `#64748b` con relleno y borde neutros apagados) y opacidad atenuada (`opacity: 0.75`) indicando paso libre sin competir visualmente con las fichas de supervivientes ni de zombis.
     * **Visibilidad en Niebla de Guerra:** Las **puertas perimetrales** que conectan una zona revelada (como `STREET`) con un edificio oculto (`isRevealed === false`) deben renderizarse **por encima de la capa de niebla de guerra (`z-index` superior)** para que el jugador siempre vea dónde están los accesos al edificio antes de abrirlos.
  2. **Zonas de Aparición Numeradas (`isSpawnZone`):** Muestran un emblemático marcador gráfico de peligro/biohazard con su **número de orden de aparición (`spawnOrder`: `#1`, `#2`, `#3`...)** indicando la secuencia exacta en la que `AiDirectorService` roba cartas de spawn durante la Fase de Zombis.
  3. **Zona de Salida (`EXIT`):** Muestra un icono gráfico destacado de extracción/salida (`🚁` o SVG de señal de salida verde iluminada).
  4. **Cajas de Arma Macarra / Cofres Especiales (`hasSearchChest` / `isChestSearched`):** Algunas habitaciones o zonas pueden contener una **Caja de Arma Macarra** (cofre especial opcional de misión):
     * **Caja Cerrada (`hasSearchChest && !isChestSearched`):** Icono gráfico de cofre cerrado dorado/ámbar. Se abre mediante la acción **"Abrir Caja / Interactuar"** (1 acción, sin zombis en la zona lógica, y **no consume** el límite de 1 búsqueda por turno `hasSearchedThisTurn`), entregando directamente un arma de alto nivel / ultrarroja y cambiando el gráfico a **cofre abierto** (`isChestSearched = true`).
     * *Nota:* Las búsquedas normales de equipo **no requieren** que exista un cofre en la sala; se pueden realizar en **cualquier casilla `BUILDING` libre de zombis**.
  5. **Objetivos a Recoger (`hasObjective`):** Cuando la casilla es visible (`isRevealed === true`) y contiene un objetivo pendiente (`hasObjective === true`), muestra un icono gráfico llamativo de objetivo (`🎯` / maletín/baliza pulsante) que desaparece al ser recogido mediante la acción *Interactuar con Objetivo*.
* **Generación Automática de Misiones y Marcadores (`MissionGeneratorService`):** Además de las misiones predefinidas, el sistema puede generar misiones nuevas de forma automática aplicando estas reglas de equilibrio:
  1. **Numeración Automática de Spawns (`spawnOrder`):** Recorre todas las zonas marcadas con `isSpawnZone: true` y les asigna correlativamente `spawnOrder = 1, 2, 3...` según su distancia o posición en el tablero.
  2. **Colocación Automática de Cofres (`hasSearchChest`):** Selecciona entre el **60% y el 80%** de las zonas de tipo `BUILDING` (priorizando habitaciones interiores y salas con objetivo, evitando la casilla inicial de los supervivientes) y les asigna `hasSearchChest: true` e `isChestSearched: false`.
  3. **Validación de Jugabilidad (BFS):** Antes de devolver el mapa generado, verifica mediante BFS que exista conexión válida entre la zona inicial de los supervivientes, todos los objetivos (`hasObjective: true`) y la zona `EXIT`.
* **Zonas Agrupadas / Salas Combinadas (`roomGroupId`):**
  * Dos o más casillas ortogonales adyacentes pueden compartir el mismo identificador **`roomGroupId`** (definido desde el Editor de Misiones).
  * **Comportamiento Unificado en Todas las Mecánicas:** Todas las casillas que comparten el mismo `roomGroupId` funcionan a efectos de reglas como **una única zona lógica**:
    1. **Movimiento y Coste de Escape (`BoardService`):** Moverse desde cualquier casilla exterior hacia cualquiera de las celdas del grupo cuesta **1 única acción** (entrando en la celda clicada), y moverse entre celdas del mismo `roomGroupId` es gratuito o innecesario. Para salir de un grupo con zombis, el coste adicional (`+1 acción por zombi`) cuenta **todos los zombis presentes en cualquiera de las celdas del grupo**.
    2. **Combate, Alcance por Zona Lógica y Línea de Visión (`BoardService` y `CombatService`):**
       * **Distancia medida en Zonas Lógicas (no en celdas individuales):** En el cálculo de alcance a distancia (`range: [min, max]`) y Línea de Visión (LoS), **cada agrupación `roomGroupId` cuenta como 1 única zona de distancia** (coste de salto `0` entre celdas del mismo `roomGroupId`, y coste `1` al cruzar a una zona lógica adyacente distinta). Por ejemplo, si un superviviente está en un extremo de una calle/sala agrupada de 3 celdas y apunta a la habitación contigua a través de una puerta abierta, la distancia lógica es **1 zona** (válida para un arma de `range: [1, 1]`), aunque haya 3 celdas físicas de separación.
       * **Expansión de Origen y Destino:** `BoardService.getValidAttackZones()` evalúa todas las celdas del grupo del atacante (`originCells = getLogicalZoneIds(attackerZoneId)`) avanzando en línea recta ortogonal (Norte, Sur, Este, Oeste) y contando `+1` de distancia únicamente cuando cruza de una zona lógica (`roomGroupId ?? id`) a otra diferente (siempre que no haya puertas cerradas, muros ni casillas `VOID`). Si cualquier celda de una agrupación destino es alcanzada dentro de `[min, max]`, **todas las celdas de ese `roomGroupId` destino se marcan como válidas y atacables**.
       * **Prioridad de Blancos Unificada:** Al hacer clic en cualquier celda de un grupo válido, los objetivos y la prioridad de blancos evalúan conjuntamente a **todos los zombis y supervivientes situados en cualquier celda de ese `roomGroupId`**.
    3. **Búsqueda y Cofres (`GameStateService`):** La acción **Buscar** verifica que no haya zombis en **ninguna celda del `roomGroupId`** y puede abrir cualquier cofre cerrado (`hasSearchChest && !isChestSearched`) perteneciente al grupo.
    4. **Movimiento de Zombis (Pathfinding por Zona Lógica), Intercambio, Ruido y Spawn:**
       * **Movimiento de Zombis (`AiDirectorService`):** Un paso de movimiento de cualquier zombi debe cambiar siempre de **zona lógica** (`!areSameLogicalZone(fromZoneId, toZoneId)`). En el grafo BFS de navegación de la IA, todas las celdas que comparten un mismo `roomGroupId` actúan como **un único nodo lógico** (con coste `0` entre ellas y adyacentes a todas las salidas válidas de cualquiera de sus celdas), de modo que un Caminante nunca gasta su turno desplazándose de una celda a otra dentro de la misma habitación agrupada, sino que avanza directamente a una celda del siguiente grupo lógico en su ruta (y ataca inmediatamente si comparte `roomGroupId` con algún superviviente vivo).
       * **Intercambio, Ruido y Spawn:** Los supervivientes situados en distintas celdas del mismo `roomGroupId` se consideran en la misma zona para **Intercambiar** objetos y **Repartir Daño**; el ruido total suma las fichas y supervivientes de todo el grupo; y al abrir una puerta hacia cualquier celda del grupo, todo el `roomGroupId` se revela y genera **una única tirada de aparición de zombis** para toda la sala combinada (no una por celda).
    5. **Renderizado Visual:** En el tablero (`BoardComponent`) y en el editor, las aristas compartidas entre celdas con el mismo `roomGroupId` eliminan el muro divisorio mostrando un contorno continuo de sala unificada.
    * **Imagen de Fondo Personalizada del Tablero (`boardBackgroundImage`):**
  * Desde el **Editor de Misiones**, el creador puede seleccionar una imagen de su ordenador local (`<input type="file" accept="image/*">`, como losetas reales de Zombicide) para usarla como **fondo visual del tablero completo**.
  * **Optimización y Sincronización Multijugador:** Al cargar la imagen local en el navegador, se redimensiona y comprime automáticamente mediante `<canvas>` (máximo `1200×1200 px`, formato `image/webp` o `image/jpeg` calidad `0.78`, asegurando un peso ligero `< 250 KB`) generando un `Data URL` portable (o subiéndola a Supabase Storage si está configurado).
  * **Transparencia Táctica de Zonas y Opacidad Regulable en Partida (`cellOpacity`):** Cuando `boardBackgroundImage` está presente, `BoardComponent` renderiza esa imagen ajustada a la cuadrícula (`background-size: 100% 100%`) y aplica una opacidad regulable (`--cell-bg-opacity`, por defecto `0.35`, ajustable entre `0.05` y `0.90`) sobre el fondo de las casillas `STREET`, `BUILDING` reveladas y `EXIT` mediante un control deslizante integrado en la barra del tablero (persistido en `localStorage` bajo `dead_sector_board_cell_opacity`). Esto permite a cada jugador regular a su gusto cuánto se ve la ilustración del mapa debajo sin afectar la opacidad de la **Niebla de Guerra** (`!isRevealed`), los muros, las puertas, los marcadores SVG ni las fichas.
* **Sistema de Objetivos Narrativos, Recompensas y Códigos de Color (`RED` / `BLUE` / `GREEN`):**
  * **Definición Personalizada de Cada Objetivo (`MissionObjectiveConfig`):** En el Editor de Misiones, cada ficha de objetivo colocada en el tablero puede configurarse individualmente con:
    * **Nombre e Icono Narrativo (`objectiveLabel` / `objectiveIcon`):** Texto libre definido por el creador de la misión (ej. *"Vial de Suero"*, *"Saco de Arroz"*, *"Provisiones Médicas"*, *"Control Remoto"*, *"Batería de Radio"*).
    * **Experiencia Otorgada (`objectiveXpReward`):** Cantidad configurable de XP que recibe el superviviente al recogerlo (por defecto `5 XP`, configurable de `0` a `25 XP`).
    * **Recompensa de Carta / Objeto Especial (`objectiveRewardItemId`):** Opcionalmente, el objetivo puede otorgar directamente al inventario del superviviente (abriendo reorganización gratuita si está lleno) una carta concreta del mazo o del arsenal especial de alto nivel (**Cartas Ultrarrojas / Clásicas de Zombicide**):
      * *Cóctel Molotov* (`molotov` — elimina a todos los zombis de una zona, incluida la Abominación).
      * *Bilis de Dragón* (`dragon_bile` — combinable con antorcha para fuego continuo).
      * *Escopeta Recortada / Ma's Shotgun* (`ultrared_shotgun` — arma ultrarroja devastadora).
      * *Rifle de Francotirador / Winchester M1* (`ultrared_sniper` — alcance largo, precisión `2+`, daño `2`).
      * *Motosierra / Katana Doble* (`ultrared_melee` — múltiples dados cuerpo a cuerpo de daño `2`).
      * O cualquier arma/provisiones definidas en el catálogo de equipo.
    * **Requisito de Victoria (`countsTowardVictory`):** Indica si este objetivo es obligatorio para completar la misión (por defecto `true`).
  * **Sorteo Aleatorio de Objetivo Verde y Azul al Iniciar Partida (`randomizeColoredObjectives`):**
    * Todos los objetivos del mapa se muestran inicialmente boca abajo como **fichas rojas estándar** (ocultando su color real hasta ser recogidos).
    * En el Editor de Misiones se puede activar la regla **"Sortear 1 Objetivo Azul y 1 Objetivo Verde al azar entre los objetivos rojos"**: al iniciar la partida en `GameStateService`, el motor toma todos los objetivos con `objectiveColor === 'RED'` y asigna aleatoriamente `'BLUE'` a uno de ellos y `'GREEN'` a otro (si hay suficientes objetivos rojos).
    * Al recoger el objetivo **Azul (`'BLUE'`)**, se activa globalmente `unlockedColors.BLUE = true` (desbloqueando Puertas Azules y activando Zonas de Aparición Azules); al recoger el **Verde (`'GREEN'`)**, se activa `unlockedColors.GREEN = true` (desbloqueando Puertas Verdes y Zonas de Aparición Verdes).
  * **Puertas e Interruptores por Color:** Las puertas `'BLUE'` / `'GREEN'` no pueden abrirse hasta que `unlockedColors[color]` sea `true` (activado por su objetivo oculto o mediante un **Interruptor Azul/Verde** `switchColor` en el mapa).
  * **Condición de Victoria Dinámica (`MissionVictoryRules`):** Una misión se declara en **`VICTORY`** cuando se cumplen todas las condiciones configuradas en el editor:
    1. Se han recogido todos los objetivos obligatorios (`countsTowardVictory !== false`) y activado los interruptores requeridos (si la misión exige activar interruptores).
    2. Si `requireAllSurvivorsAtExit` está activo (por defecto `true`), todos los supervivientes vivos se encuentran dentro de la zona `EXIT` (o la victoria se declara al instante al recoger el último objetivo si `requireAllSurvivorsAtExit === false`).
* **Sistema de Notas Narrativas y Eventos de Misión (`MissionNote` / `NOTE`):**
  * **Definición de Notas en la Misión (`notes: MissionNote[]`):** Cada misión puede incluir una o varias **Notas numeradas** (`NOTE #1`, `NOTE #2`, etc.) configurables desde el Editor de Misiones con:
    * **Identificador y Título (`noteNumber`, `title`):** Ej. `Nota #1 — La foto en la nevera`.
    * **Texto Narrativo (`storyText`):** Relato que se muestra en un modal táctico al revelarse la nota (incluyendo botón de **Generar con IA** opcional en el editor).
    * **Condición de Activación (`triggerType`):**
      * `'ON_ZONE_INTERACT'`: Se lee cuando un superviviente llega a la casilla marcada con el marcador **`NOTE`** (`noteNumber`) y ejecuta **Interactuar / Leer Nota** (1 acción, sin zombis en la zona lógica).
      * `'ON_ALL_OBJECTIVES_COLLECTED'`: Se dispara automáticamente al instante en que el equipo recoge todos los objetivos obligatorios iniciales (como en *HW-M1: "Una vez recogidos los objetivos, lee la Nota #1"*).
      * `'ON_COLOR_UNLOCKED'`: Se dispara al activar un objetivo o interruptor Azul/Verde.
    * **Efectos Mecánicos al Leer la Nota (`effects: NoteEffect[]`):** Al revelarse la nota, aplica automáticamente en `GameStateService` los efectos configurados:
      * `'UNLOCK_EXIT'`: Abre la zona de Salida (`isExitUnlocked = true`), que hasta ese momento permanecía bloqueada para la victoria.
      * `'UNLOCK_COLOR_BLUE'` / `'UNLOCK_COLOR_GREEN'`: Activa puertas y spawns de ese color.
      * `'SPAWN_BOSS_OR_HORDE'`: Genera una Abominación o grupo de zombis en la casilla de la nota o en un spawn designado.
      * `'REVEAL_NEXT_OBJECTIVE'`: Activa objetivos secundarios ocultos hasta ese momento.
    * **Trampas Interactivas y Eventos de Jefe (`TrapChallenge` en `MissionNote`):** Además de efectos pasivos, una Nota (o carta de evento de habitación `#01`–`#08`) puede activar una **Trampa / Reto Táctico** sobre el superviviente activador o su zona lógica:
    1. **Cierre Global de Puertas (`CLOSE_ALL_DOORS`):** Cierra todas las puertas abiertas del tablero (`isDoorOpen = false`), obligando a volver a abrirlas.
    2. **Aparición de Jefe Final — Game Master (`SPAWN_GAME_MASTER`):** Genera un enemigo jefe (`isGameMaster: true`, 3 HP, requiere Daño 3 o Molotov) en la zona inicial de los supervivientes. Durante la Fase de Zombis, el *Game Master* tiene la habilidad especial de **abrir puertas cerradas** en su ruta (disparando las revelaciones y spawns de edificio normales). Si la nota incluye `'WIN_ON_GAME_MASTER_KILLED'`, abatirlo declara **`VICTORY`** de inmediato.
    3. **Reto de Descarte o Herida (`DISCARD_EQUIPMENT_OR_WOUND`, ej. #08 La Balanza):** Exige descartar `N` cartas de equipo (ej. `4`) del inventario del superviviente; por cada carta que falte o no pueda descartar, recibe `1` herida automática.
    4. **Superviviente Atrapado (`TRAP_ALLY_RESCUE`, ej. #01 Caja de Cristal):** Deja al superviviente activador inmovilizado con `0 acciones` por turno hasta que **otros supervivientes** en su misma zona lógica gasten `N` acciones acumuladas (ej. `4`) en la acción **"Liberar Compañero"**.
    5. **Cerrojos con Tirada de Dado (`TRAP_SELF_LOCKS`, ej. #04 Casco):** Impide al superviviente realizar acciones de **Movimiento** hasta abrir `N` cerrojos (ej. `3`). Puede gastar `1 acción` en **"Forzar Cerrojo"** (`1d6`: con `4+` abre 1 cerrojo).
    6. **Trampa de Zona con Riesgo de Herida (`TRAP_ZONE_DICE`, ej. #06 Alambre / #07 Pozo):** Habilita una acción especial en esa casilla (`1 acción` por intento) que tira `1d6`:
       * *Modo Acumulativo (#06):* Requiere `3` acciones gastadas; cada acción tira `1d6` y con `1` inflige `1` herida.
       * *Modo Búsqueda de Llave (#07):* Cualquier superviviente en la zona puede gastar `1 acción` tirando `1d6`: con `5+` resuelve la trampa, con `1` recibe `1` herida.
    7. **Objetivo Vivo / Portador de Llave (`TRAP_KILL_SPAWNED_ZOMBIE`, ej. #05):** Genera un `FATTY` (Gordo) vinculado a la trampa en esa casilla; al eliminarlo en combate, la trampa queda resuelta.
  * **Salida Bloqueada Inicialmente (`startsLocked` en `EXIT`):** En misiones con Notas de evento, la zona `EXIT` puede configurarse como **cerrada al inicio (`isExitUnlocked: false`)**, mostrando un candado sobre el marcador de salida hasta que una `MissionNote` ejecute `'UNLOCK_EXIT'`.
  * **Objetivos Ruidosos por Turno (`emitsNoiseEachTurn`):** Opcionalmente, en el editor se puede marcar un objetivo para que genere automáticamente `+1 ficha de ruido` en su casilla al inicio de cada Fase de Zombis mientras siga sin recogerse (ej. teléfonos sonando).
  * **Objetos de Misión Portables, Estaciones Interactivas (TV) y Cuenta Atrás (`MissionKeyItem` & `DoomsdayCountdown`):**
    1. **Objetos Clave de Misión (`keyItemId` / `keyItemName`):** Un objetivo puede entregar un **Objeto de Misión** (ej. *"Cinta VHS Real"*). Mientras un superviviente lo porte:
       * Si el superviviente cae (`hp <= 0`), el objeto clave queda **caído en su casilla (`droppedKeyItems`)** para que otro superviviente pueda recogerlo (`1 acción`), salvo que la misión indique que destruirlo provoca `DEFEAT` inmediata.
    2. **Elección Táctica al Recoger Objetivo (`objectiveChoices`, ej. Carta #09):** Un objetivo puede ofrecer **2 opciones** en un modal al recogerlo:
       * **Opción A (Conservar Objeto Clave):** Guarda el objeto clave en el superviviente para usarlo más adelante.
       * **Opción B (Destruir / Usar Ahora):** Descarta el objeto para aplicar un efecto táctico inmediato, como **aturdir al Jefe / Abominación durante `N` Fases de Zombis** (`stunnedTurns = 3`, impidiendo que se active y congelando su temporizador).
    3. **Estación Fija en Zona (`isFixedStation`, ej. Carta #06 El Televisor):** Al interactuar con este objetivo, otorga su XP pero **permanece fijo en el tablero** como punto de activación. Cuando un superviviente con el `requiredKeyItemId` llega a esa zona lógica y pulsa **"Activar / Reproducir (1 acción)"**, la estación pasa a estado **Activo (`isStationActive = true`)**. En cuanto exista **al menos 1 zombi** en esa zona lógica mientras la estación esté activa, se dispara automáticamente la nota vinculada (`triggerType: 'ON_STATION_WITH_ZOMBIE'`, ej. `NOTE #2`).
    4. **Reloj de Cuenta Atrás y Evacuación Parcial (`START_COUNTDOWN_DIE` / `allowPartialExitVictory`, ej. NOTE #2):**
       * Al activarse `'START_COUNTDOWN_DIE'`, aparece un **Dado de Cuenta Atrás (`1` a `6`, límite `7 turnos`)** en la cabecera del HUD que avanza `+1` al final de cada Fase de Zombis (salvo si el jefe está aturdido). Si el contador supera el máximo antes de evacuar, declara `DEFEAT` (*"Se agotó el tiempo de la maldición"*).
       * Si `allowPartialExitVictory` está activo, la misión se gana al finalizar la Fase de Jugadores cuando **al menos 1 superviviente vivo** se encuentre en `EXIT` (sin exigir que lleguen todos).
  * **Señuelos Remotos de Ruido y Jefes Únicos Reincidentes (`PLACE_REMOTE_NOISE` & `SPAWN_UNIQUE_BOSS_OR_ACTIVATE`):**
    1. **Colocar Fichas de Ruido Remotas (`PLACE_REMOTE_NOISE`, ej. Carta #08 Modulador de Voz):** Al recoger un objetivo o leer una nota con `remoteNoiseTokens > 0` (ej. `5`), el tablero entra en modo selección de zona (sin requerir Línea de Visión ni rango) para que el jugador elija **cualquier casilla jugable** y añada allí `+N` fichas de ruido (`zone.noiseTokens += N`) para atraer o desviar a los zombis.
    2. **Jefe Único con Activación Extra si ya está en Tablero (`SPAWN_UNIQUE_BOSS_OR_ACTIVATE`, ej. Carta #05 Killer Abomination):**
       * Al activarse este efecto, el motor comprueba si ya hay en el tablero un zombi vivo con ese `uniqueBossId` (ej. `'killer_abomination'`, 3 HP, requiere Daño 3 o Molotov).
       * **Si no está en el tablero:** Lo genera en la **Zona de Aparición #1** (`spawnOrder === 1`, o la primera `SPAWN_ZONE` disponible).
       * **Si ya está vivo en el tablero:** En lugar de duplicarlo, ejecuta **1 Activación Extra inmediata** (ataca si comparte zona lógica con supervivientes o avanza 1 zona lógica hacia ellos).
    3. **Victoria Evaluada al Final de la Fase de Jugadores (`evaluateExitAtEndOfPlayerPhase`, ej. NOTE #1):** Cuando esta regla esté activa en `MissionVictoryRules`, tras desbloquearse `EXIT` y cumplirse los objetivos, la victoria se declara al cerrar la **Fase de Jugadores** (cuando todos los supervivientes vivos se encuentren en `EXIT`), permitiendo terminar acciones pendientes antes de extraer.

* **Mecánica de Vehículos / Coches (`Vehicle` — Coche de Policía y Deportivo):**
  * **Tipos de Vehículo (`VehicleType`):**
    * **Coche de Policía (`POLICE_CAR`):** Se puede buscar en él (si no hay zombis en su zona lógica) y solo permite robar armas/objetos estándar o especiales policiales (`Pistola`, `Escopeta`, `Rifle`, `Subfusil`, `Linterna`, `Munición`). Se puede conducir.
    * **Coche Deportivo / Macarra (`PIMP_MOBILE`):** Se puede buscar en él (1 vez por partida como una Caja de Arma Macarra) y otorga directamente un **Arma Macarra (`isPimpWeapon: true`)**. También se puede conducir.
  * **Búsqueda en Coches (Desde el Exterior):** Un superviviente situado en la misma zona lógica (`STREET`) que un coche libre de zombis puede ejecutar **Buscar en Coche** (1 vez por turno, respetando el límite de búsqueda del superviviente) sin necesidad de subir a él.
  * **Subir, Cambiar de Asiento y Bajar del Coche (1 Acción):**
    * Un vehículo admite hasta **4 ocupantes** (`occupantSurvivorIds`, máximo 1 en el **Asiento del Conductor** `driverSurvivorId` y hasta 3 pasajeros).
    * **Subir al coche (`1 acción`):** Si el asiento del conductor está libre, ocupa automáticamente el puesto de conductor; si ya hay conductor, entra como pasajero (no se requiere pagar coste extra de escape por zombis al subir, aunque sí al bajar si hay zombis fuera).
    * **Cambiar de asiento (`1 acción`):** Permite pasar de pasajero a conductor si el asiento del conductor queda libre.
    * **Bajar del coche (`1 acción`):** Coloca al superviviente en la zona `STREET` actual del vehículo.
  * **Conducir y Atropellar Zombis (1 Acción — Solo Conductor):**
    * Solo el superviviente en el **Asiento del Conductor** puede ejecutar **Conducir**: mueve el coche (junto con todos sus pasajeros) **1 o 2 zonas ortogonales de calle (`STREET`) conectadas** por el coste de **1 acción**, generando **`+1 ficha de ruido`** en la zona de destino.
    * **Atropello Automático:** Por cada zona de calle en la que entre el coche durante el desplazamiento (tanto la intermedia como la final), realiza una tirada de atropello automática (`4+` en `1d6` por cada entidad en esa zona):
      * Elimina a **todos los zombis** (`WALKER`, `RUNNER`, `FATTY`, excepto la **Abominación**, que es inmune al atropello) que saquen `4+` (otorgando su **XP completa al conductor**).
      * **Peligro de atropello aliado:** Si hay **otros supervivientes a pie** en la casilla por la que pasa el coche, también tiran `1d6`: con `4+` reciben **1 herida** cada uno.
    * **Defensa dentro del coche:** Mientras estén dentro del vehículo, los ocupantes **no pueden realizar ataques** (salvo armas a distancia si la misión lo habilita), pero los zombis de esa zona **no pueden herirlos** hasta que bajen del coche (a menos que la Abominación ataque el vehículo).
  * **Normalización Obligatoria al Crear, Editar o Iniciar Partida:** Toda casilla cuyo `type` sea `'BUILDING'` (incluidas las recién convertidas desde `STREET`, `EXIT` o `VOID` en `MissionEditorComponent`, las importadas desde JSON o las agrupadas con `roomGroupId`) debe guardarse e inicializarse siempre con `isRevealed: false` y `hasSpawned: false`, **excepto** si pertenece a la zona lógica inicial (`getLogicalZoneIds`) de algún superviviente desplegado al comenzar la partida (en cuyo caso arranca con `isRevealed: true` y `hasSpawned: true`). En `BoardComponent`, la condición de niebla para edificios debe evaluar `zone.type === 'BUILDING' && zone.isRevealed !== true`, de modo que un `undefined` jamás se interprete como casilla descubierta.

### 3.2. Supervivientes, Nivel de Peligro y Árbol de Habilidades
* El jugador controla de **2 a 4 supervivientes**.
* **Indicador Visual de Acciones (6 Rombos) y Configuración Base:**
  * Todos los supervivientes comienzan la partida (Nivel Azul, `0 XP`) con **`maxActions = 3` y `actionsLeft = 3`** (subiendo a `4` al alcanzar Nivel Amarillo con `PLUS_ONE_ACTION`, y a `5` solo si desbloquea otra habilidad de `+1 Acción` en Naranja/Rojo).
  * El HUD renderiza siempre **6 contenedores de rombo** (`[0, 1, 2, 3, 4, 5]`), pero **únicamente deben mostrarse iluminados/activos** tantos rombos como `actionsLeft` tenga el superviviente en ese momento (más `1` rombo diferenciado si tiene una acción gratuita específica sin usar, por ejemplo un superviviente Nivel 1 con `FREE_SEARCH` debe mostrar **4 rombos iluminados** —3 acciones base + 1 búsqueda gratuita— y **2 rombos apagados/vacíos**, nunca los 6 iluminados de inicio).
* **Árbol de Habilidades Funcional (4 Niveles):** Cada superviviente posee un `SurvivorSkillTree` cuyas habilidades deben aplicarse activamente en la lógica de `GameStateService`, `BoardService` y `CombatService`:
  * **Azul (0-6 XP) — Habilidad Inicial Activa desde el inicio de la partida:**
    * `PLUS_ONE_TO_HIT` (*Tiradora*): Suma `+1` al resultado de cada dado lanzado (o reduce en 1 el valor `accuracy` necesario para impactar, mínimo `2+`).
    * `FREE_SEARCH` (*Ojo Clínico*): La primera acción de **Buscar** de cada turno cuesta `0` acciones (`hasFreeSearchUsedThisTurn`).
    * `START_WITH_WEAPON`: El superviviente inicia la partida con su arma característica equipada.
    * `SPRINT` (*Esprintar*): Permite moverse hasta 2 zonas por el coste de 1 acción una vez por turno (si no hay zombis en la zona intermedia).
  * **Amarillo (7-18 XP) — Desbloqueo Automático:**
    * `PLUS_ONE_ACTION` (*Acción Adicional*): Aumenta permanentemente las acciones base por turno de `3` a `4` (sumando +1 acción inmediata en el turno en que sube de nivel).
  * **Naranja (19-42 XP) — Elección de 1 entre 2:**
    * `PLUS_ONE_DICE` (*Dado Adicional*): Suma `+1` dado a todas las tiradas de combate.
    * `PLUS_ONE_TO_HIT` (*Puntería*): `+1` a la precisión de sus ataques.
    * `PLUS_ONE_DAMAGE` (*Golpe Potente*): `+1` al daño de sus armas.
    * `FREE_COMBAT_ACTION` (*Combate Gratuito*): Permite realizar **1 ataque gratuito por turno** (cuerpo a cuerpo o a distancia) sin gastar puntos de acción generales.
    * `FREE_MELEE_ACTION` (*Combate Cuerpo a Cuerpo Gratuito*): 1 ataque cuerpo a cuerpo (`range: [0, 0]`) gratuito por turno.
    * `FREE_RANGED_ACTION` (*Combate a Distancia Gratuito*): 1 ataque a distancia (`maxRange >= 1`) gratuito por turno.
    * `FREE_MOVE_ACTION` (*Movimiento Gratuito*): 1 acción de movimiento gratuita por turno.
  * **Rojo (43+ XP) — Elección de 1 entre 3:**
    * Cualquiera de las anteriores de mayor potencia (`PLUS_ONE_DAMAGE`, `PLUS_ONE_DICE`, `FREE_COMBAT_ACTION`, `FREE_SEARCH`, `PLUS_ONE_ACTION`) más:
    * `LUCKY_REROLL` (*Suerte*): Permite volver a tirar una vez todos los dados fallidos en cada ataque.
  * **Barra de Progreso de Experiencia (XP Track en Panel 01 EQUIPO):** En el panel lateral izquierdo (**01 EQUIPO**), cada tarjeta de superviviente debe mostrar una barra de progreso visual estilo `health-track` que refleje su experiencia actual frente al umbral del siguiente nivel:
  * **Azul (`0–6 XP`):** Barra en color **Azul** (`#3b82f6`), progreso hacia `7 XP` (ej. `4 / 7 XP`).
  * **Amarillo (`7–18 XP`):** Barra en color **Amarillo** (`#eab308`), progreso dentro del tramo hacia `19 XP` (ej. `12 / 19 XP` o progreso relativo del tramo `(xp - 7) / 12`).
  * **Naranja (`19–42 XP`):** Barra en color **Naranja** (`#f97316`), progreso hacia `43 XP` (ej. `25 / 43 XP`).
  * **Rojo (`43+ XP`):** Barra en color **Rojo** (`#ef4444`) al `100%` (ej. `48 XP — MÁX`).

* **Regla de Acciones Gratuitas Específicas:** Si un superviviente tiene una habilidad gratuita disponible en su turno (ej. `FREE_SEARCH`, `FREE_COMBAT_ACTION`, `FREE_MELEE_ACTION`, `FREE_RANGED_ACTION`, `FREE_MOVE_ACTION`), el sistema consume primero la acción gratuita correspondiente antes de descontar sus `actionsLeft` generales, mostrándolo claramente en el botón del HUD (ej. *"Buscar (Gratis)"* o *"Atacar (Gratis)"*).
* **Selección al Subir de Nivel:** Al alcanzar **Naranja (19 XP)** o **Rojo (43 XP)**, se abre automáticamente el modal de **Subida de Nivel** para elegir 1 habilidad. Si el superviviente alcanza Rojo habiendo saltado niveles, se resuelven las elecciones pendientes en orden (primero Naranja, luego Rojo).
* *Regla de Oro de Zombicide:* El nivel de aparición de zombis se basa en el superviviente con el **nivel más alto** en el tablero.
* **Modo Campaña vs. Partida desde Cero (Persistencia de Personaje):** Al seleccionar un superviviente en el Lobby antes de comenzar una misión, el jugador puede elegir para cada personaje reclamado entre:
  * **Empezar de 0 (Estándar):** El superviviente inicia la misión en Nivel Azul (`0 XP`), sin habilidades adicionales desbloqueadas y con su equipo básico inicial.
  * **Conservar Progreso (Campaña):** Si existe un perfil guardado de ese superviviente (en `localStorage` bajo `dead_sector_survivor_roster` o vinculado al usuario en Supabase), conserva su **XP acumulada**, **Nivel de Peligro**, **Habilidades desbloqueadas (`unlockedSkills`)**, `maxActions` y su **inventario (`equipped` y `backpack`)** de misiones anteriores.
  * *Equilibrio automático:* Al conservar un superviviente de nivel alto, la **Regla de Oro de Zombicide** aplica desde el turno 1, haciendo que las zonas de aparición generen zombis acordes al nivel más alto del equipo.
  * **Escalado Adaptativo de Fichas en el Tablero (`BoardComponent`):** Cuando **2 o más supervivientes** coinciden en la misma casilla (`zoneId`), sus fichas visuales deben reducir automáticamente su tamaño (aplicando una clase CSS dinámica como `.survivor-token--compact` o `.survivor-token--crowded`) y distribuirse en una mini-cuadrícula o fila flexible (`flex-wrap`) para que todos los actores de la zona (supervivientes y grupos de zombis) sean claramente visibles, distinguibles y clicables sin solaparse ni salirse de los bordes de la casilla.
  * **Catálogo Ampliado de Supervivientes Disponibles (8 Personajes):** El juego dispone de un roster base de **8 supervivientes seleccionables** con roles tácticos y árboles de habilidades diferenciados (`SurvivorSkillTree`) para combinar en cada misión:
  1. **Alex (Exploradora Ágil):** Azul: `SPRINT` (*Esprintar*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `FREE_MOVE_ACTION` / `PLUS_ONE_TO_HIT`. Rojo: `LUCKY_REROLL` / `PLUS_ONE_DICE` / `FREE_COMBAT_ACTION`.
  2. **Elena (Tiradora de Élite):** Azul: `PLUS_ONE_TO_HIT` (*Puntería*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `PLUS_ONE_DICE` / `FREE_RANGED_ACTION`. Rojo: `PLUS_ONE_DAMAGE` / `LUCKY_REROLL` / `PLUS_ONE_TO_HIT`.
  3. **Marcus (Brawler / Tanque):** Azul: `START_WITH_WEAPON` (*Hacha de Bombero*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `PLUS_ONE_DAMAGE` / `FREE_MELEE_ACTION`. Rojo: `PLUS_ONE_DICE` / `FREE_COMBAT_ACTION` / `PLUS_ONE_ACTION`.
  4. **Sofía (Saqueadora / Táctica):** Azul: `FREE_SEARCH` (*Ojo Clínico*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `FREE_MOVE_ACTION` / `PLUS_ONE_DICE`. Rojo: `LUCKY_REROLL` / `FREE_SEARCH` / `PLUS_ONE_DAMAGE`.
  5. **Dante (Pistolero Implacable — Nuevo):** Azul: `PLUS_ONE_DICE` (*Gatillo Fácil: +1 dado a distancia*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `FREE_RANGED_ACTION` (*Disparo Gratuito*) / `PLUS_ONE_TO_HIT` (*Puntería*). Rojo: `LUCKY_REROLL` (*Suerte*) / `PLUS_ONE_DICE` (*+1 Dado*) / `PLUS_ONE_DAMAGE` (*+1 Daño*).
  6. **Valeria (Vanguardia / Asalto — Nuevo):** Azul: `FREE_MELEE_ACTION` (*Emboscada: 1 ataque cuerpo a cuerpo gratuito por turno*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `SPRINT` (*Esprintar*) / `PLUS_ONE_DAMAGE` (*Golpe Potente*). Rojo: `FREE_COMBAT_ACTION` (*Combate Gratuito*) / `PLUS_ONE_DICE` (*+1 Dado*) / `PLUS_ONE_ACTION` (*+1 Acción*).
  7. **Héctor (Superviviente Veterano — Nuevo):** Azul: `START_WITH_WEAPON` (*Escopeta Recortada / Machete*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `PLUS_ONE_TO_HIT` (*Veteranía*) / `FREE_SEARCH` (*Rastreador*). Rojo: `PLUS_ONE_DAMAGE` (*Brutalidad*) / `FREE_RANGED_ACTION` (*Fuego de Cobertura*) / `LUCKY_REROLL` (*Suerte*).
  8. **Nadia (Corredora de Sombras — Nuevo):** Azul: `FREE_MOVE_ACTION` (*Paso Ligero: 1 movimiento gratuito por turno*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `FREE_SEARCH` (*Infiltradora*) / `FREE_MELEE_ACTION` (*Estocada Gratuita*). Rojo: `SPRINT` (*Esprintar*) / `LUCKY_REROLL` (*Suerte*) / `PLUS_ONE_DICE` (*+1 Dado*).
* **Selector de Supervivientes por Pestañas / Lotes (`SurvivorPack`):** En el Lobby, la selección de supervivientes se organiza en **pestañas por lotes temáticos** (`Estándar` con los 8 supervivientes base, y `Halloween` con los 5 cazadores especiales), permitiendo reclamar y combinar libremente personajes de **cualquiera de las pestañas** dentro de una misma partida (evitando duplicados).
  * **Lote Halloween (3 PV cada uno, rasgo común `HALLOWEEN_HUNTER`: +1 dado en ataques dirigidos a una zona con una Abominación):**
    1. **Cazavampiros (`maxHp: 3`):** Rasgo `HALLOWEEN_HUNTER` + Azul: `SLAYER_MELEE_ABOM` (*Cazadora: 1/turno +1 Daño cuerpo a cuerpo en zona con Abominación*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `PLUS_ONE_DICE_MELEE` / `FREE_MELEE_ACTION`. Rojo: `PLUS_ONE_DAMAGE` / `LUCKY_REROLL` / `PLUS_ONE_TO_HIT_MELEE`.
    2. **Crop-Top Ray (`maxHp: 3`):** Rasgo `HALLOWEEN_HUNTER` + Azul: `FINAL_TWIST` (*Giro final: 1/partida activa inmunidad a ataques de zombis en su zona durante la siguiente Fase de Zombis*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `SHOVE` (*Empujón: empuja zombis de su zona a una adyacente abierta*) / `PLUS_ONE_DICE_MELEE`. Rojo: `SUPER_STRENGTH` (*Superfuerza: Daño mínimo 2 en armas cuerpo a cuerpo*) / `CHARGE` (*Acometida: movimiento gratuito hacia zona con zombis*) / `IS_THAT_ALL_YOU_VE_GOT` (*Descarta 1 carta para cancelar 1 herida recibida*).
    3. **Dueño del Hotel (`maxHp: 3`):** Rasgo `HALLOWEEN_HUNTER` + Azul: `SHOVE` (*Empujón*) + habilidad especial `BAT_FORM` (*Forma de murciélago: 1/turno movimiento gratuito de hasta 2 zonas ignorando zombis*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `CHARGE` (*Acometida*) / `REGENERATION` (*Regeneración: recupera 1 PV al final de cada ronda si sigue vivo*). Rojo: `PLUS_ONE_TO_HIT_MELEE` / `LOW_PROFILE` (*Pasar desapercibido: ignora fuego amigo*) / `TAUNT` (*Provocación: atrae zombis de zonas adyacentes con LoS*).
    4. **Charlatán del Cine (`maxHp: 3`):** Rasgo `HALLOWEEN_HUNTER` + Azul: `NOISE_MASTER` (*¡No me digas que lo ha hecho!: 3 acciones gratuitas de Hacer Ruido por turno + 1/turno desplaza fichas de ruido del tablero 1 zona*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `TAUNT` (*Provocación*) / `SLIPPERY` (*Escurridizo: no paga coste extra de escape por zombis*). Rojo: `CHARGE` (*Acometida*) / `PLUS_ONE_DICE_MELEE` / `BLOODLUST_MELEE` (*Sed de sangre: mueve hasta 2 zonas hacia zombis y realiza 1 ataque cuerpo a cuerpo gratuito*).
    5. **El Zampabollos (`maxHp: 3`):** Rasgo `HALLOWEEN_HUNTER` + Azul: `TOTALLY_BAKED` (*Fumado perdido: al iniciar su turno tira 1d6; con `1` su primera acción debe ser Buscar si está en edificio sin zombis; con `5+` gana +1 acción gratuita ese turno*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `LUCKY_REROLL` (*Suerte*) / `SLIPPERY` (*Escurridizo*). Rojo: `HOARD` (*Horda: +1 hueco extra de mochila*) / `PLUS_ONE_DICE_RANGED` / `POINT_BLANK` (*A quemarropa: armas a distancia pueden disparar a rango 0 ignorando prioridad de blancos*).
    6. **Reina del Grito (`maxHp: 3`):** Rasgo `HALLOWEEN_HUNTER` + Azul: `NOT_UP_THE_STAIRS` (*¡Por las escaleras no!: 1 movimiento gratuito por turno que no puede terminar en `BUILDING` + 1/partida, al recibir daño letal, sobrevive con 1 PV y se mueve 1 zona ignorando zombis*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `SLIPPERY` / `PLUS_ONE_DICE_MELEE`. Rojo: `LUCKY_REROLL` / `BLOODLUST_MELEE` / `FREE_MOVE_ACTION`.
    7. **Agente «Especial» (`maxHp: 3`):** Rasgo `HALLOWEEN_HUNTER` + Azul: `SMELL_MY_FINGER` (*¡Huele mi dedo!: 1/partida gasta 1 acción para aturdir 1 Abominación de su zona lógica durante la siguiente Fase de Zombis*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `POINT_BLANK` / `LOW_PROFILE`. Rojo: `SNIPER` (*Francotirador: elige blanco a distancia ignorando prioridad*) / `PLUS_ONE_DICE_RANGED` / `HIT_AND_RUN` (*Ataque y retirada: movimiento gratuito tras eliminar al menos 1 zombi*).
    8. **La Novia (`maxHp: 3`):** Rasgo `HALLOWEEN_HUNTER` + Azul: `HIDE_AND_SEEK` (*Al escondite: al final de su turno, si está en un edificio sin zombis ni fichas de ruido, puede esconderse; los zombis la ignoran hasta que realice una acción*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `LOW_PROFILE` / `PLUS_ONE_DICE_RANGED`. Rojo: `TOUGH` (*Duro: ignora la 1.ª herida recibida en cada Fase de Zombis*) / `POINT_BLANK` / `IS_THAT_ALL_YOU_VE_GOT`.
    9. **La Médium (`maxHp: 3`):** Rasgo `HALLOWEEN_HUNTER` + Azul: `INTO_THE_BEYOND` (*Hacia el más allá: si cae a 0 PV, se convierte en Fantasma con 3 acciones/turno, inmunidad a zombis, `SLIPPERY` y habilidad 1/turno de otorgar +1 Acción gratuita a un superviviente en su zona, sin contar como baja para derrota*). Amarillo: `PLUS_ONE_ACTION`. Naranja: `MEDIC` (*Médico: 1/turno cura 1 PV a un superviviente en su zona*) / `LOW_PROFILE`. Rojo: `BORN_LEADER` (*Líder nato: 1/turno cede 1 acción gratuita a otro superviviente*) / `LIFESAVER` (*Socorrista: movimiento gratuito hacia zona con zombis arrastrando aliados*) / `LUCKY_REROLL`.


### 3.3. Entidades Zombis
1. **Caminante (Walker):** 1 acción, 1 HP (Daño 1 para matar), 1 XP.
2. **Corredor (Runner):** 2 acciones por turno, 1 HP, 1 XP.
3. **Gordo (Fatty):** 1 acción, 2 HP (requiere arma de Daño 2+), 1 XP.
4. **Abominación (Abomination):** 1 acción, 3 HP (requiere Daño 3 o Cóctel Molotov), 5 XP.

* **Agrupación Visual por Tipo y Contador en Casillas:** Dentro de cada zona del tablero (`BoardComponent`), las fichas de zombis **deben agruparse por `ZombieType`** (`WALKER`, `RUNNER`, `FATTY`, `ABOMINATION`), mostrando como máximo **1 única ficha/badge por cada tipo presente en la casilla** acompañada de un **contador numérico destacado** cuando haya más de 1 unidad de ese tipo (ej. `x4` o badge `4` sobre el icono del Caminante). Al hacer hover o clic sobre el grupo/ficha, se muestra el tooltip con las estadísticas de ese tipo de zombi (`ZOMBIE_CATALOG`) y el total acumulado en la casilla.

* **Identificadores Únicos por Instancia (`UUID` / `crypto.randomUUID()`):** Cada zombi generado (tanto al inicio de la partida como durante las oleadas de *Spawn* en `AiDirectorService`) **debe recibir un `id` estrictamente único** generado mediante `crypto.randomUUID()` (o un prefijo + contador incremental + índice de bucle), garantizando que nunca existan dos zombis con el mismo `id` en el array `zombies()` ni claves duplicadas en los bucles `@for` de Angular (`NG0955`).

* **Catálogo Extensible de Enemigos y Variantes (`zombie_catalog`):** Además de los 4 tipos base (`WALKER`, `RUNNER`, `FATTY`, `ABOMINATION`), el sistema soporta variantes configurables por el Superusuario con habilidades especiales activas en `CombatService`, `BoardService` y `AiDirectorService`:
  * **Caminante Tóxico (`TOXIC_SPLASH`):** Al ser eliminado en combate cuerpo a cuerpo (`range: [0, 0]`), salpica ácido e inflige **1 herida automática** al atacante (salvo inmunidad).
  * **Caminante Descarnado / Berserker (`FAST_FRENZY` / `RANGED_IMMUNE`):** Inmune a ataques a distancia (`maxRange >= 1`) o con activación extra cuando huele sangre.
  * **Caminante Blindado / Antidisturbios (`ARMORED_FRONT`):** Requiere Daño 2+ o ignora impactos a distancia de Daño 1.
  * **Perros Zombi (`PACK_HUNTER`):** 3 acciones por turno (`actionsPerTurn: 3`), baja prioridad de blanco o ataque rápido.
  * **Cuervos Zombi (`IGNORE_WALLS_LOS`):** Ignoran muros y puertas cerradas al calcular rutas de movimiento (`AiDirectorService`) y pueden ser atacados por encima de obstáculos.
  * **Abominaciones Especiales (`REGENERATE_END_TURN`, `NO_MOLOTOV_IMMUNE`, `AURA_EXTRA_ACTIVATION`):** Variantes de jefe con regeneración al final de ronda o activación de horda.
* **Agrupación Visual por Variante (`zombieTypeId`) y Ficha Circular Sin Deformación:** En el tablero (`BoardComponent`), las fichas de enemigos se agrupan por su identificador de variante (`zombie.catalogId ?? zombie.type`). Cuando la variante disponga de `avatarImage`, debe renderizarse como una **ficha circular perfecta (`aspect-ratio: 1 / 1; width: calc(34px * var(--board-zoom, 1)); height: calc(34px * var(--board-zoom, 1)); border-radius: 50%; padding: 0;`)** con un borde limpio de `2px solid` del `badgeColor` asignado (sin rellenos ovalados ni estiramiento horizontal), mostrando la imagen con `object-fit: cover` y superponiendo el contador numérico (`×N`) como una mini-píldora flotante en la esquina inferior derecha (`position: absolute; bottom: -4px; right: -6px;`).

### 3.4. Estructura del Turno (Detalle de Reglas y Acciones)
* **Reglas Oficiales de Búsqueda (Zombicide 2.ª Edición) y Reorganización Gratuita:**
  * **Dónde se puede buscar:** En **cualquier zona interior de edificio (`zone.type === 'BUILDING'`)** siempre que **no haya ningún zombi** en esa zona lógica (`getLogicalZoneIds(survivor.zoneId)`). Está prohibido buscar en zonas exteriores (`STREET`, `EXIT`, `VOID`), salvo regla especial de misión.
  * **Límite por Superviviente y Turno (1 vez por turno):** Cada superviviente puede realizar la acción **Buscar** **una única vez por turno** (`survivor.hasSearchedThisTurn === false`), sin importar si después se mueve a otra habitación diferente (el consumo de `FREE_SEARCH` cubre el coste de `0 acciones`, pero cuenta igualmente como su única búsqueda del turno, salvo habilidades explícitas que permitan buscar más de una vez).
  * **Sin límite por Habitación (Búsquedas repetibles):** No existe límite de búsquedas por habitación. Tanto el mismo superviviente en turnos posteriores como otros compañeros en sus respectivos turnos pueden volver a buscar en una habitación donde ya se haya buscado antes, siempre que siga libre de zombis.
  * **Auto-equipamiento y Reorganización Gratuita Inmediata:** Al robar una carta del mazo (`Weapon`), si hay hueco libre en manos (`equipped`) o mochila (`backpack`) se coloca ahí y se abre el modal de inventario en modo **Reorganización Gratuita (`0 acciones`)** para redistribuir o descartar objetos; si los 5 huecos están llenos, se abre el modal de **"Carta Encontrada (Inventario Lleno)"**.
* **Mazo Completo de Equipo y Armas Macarras (Zombicide 2.ª Edición):**
  * **Reciclaje Automático del Mazo (`discardPile`):** Cuando se agotan las cartas de `equipmentDeck` al robar en una búsqueda, el sistema baraja automáticamente las cartas descartadas (`discardPile`) para regenerar el mazo sin interrumpir la partida.
  * **Mazo de Equipo Estándar (Búsquedas en Edificios):**
    * **Armas Cuerpo a Cuerpo (`range: [0, 0]`):**
      * *Sartén (Frying Pan):* `0–0`, `1 dado`, `6+`, `Daño 1`, silenciosa (`isNoisy: false`), no abre puertas.
      * *Palanca (Crowbar):* `0–0`, `1 dado`, `4+`, `Daño 1`, silenciosa (`isNoisy: false`), abre puertas sin ruido (`canOpenDoors: true`).
      * *Bate de Béisbol (Baseball Bat):* `0–0`, `2 dados`, `3+`, `Daño 1`, silenciosa, no abre puertas.
      * *Machete:* `0–0`, `2 dados`, `4+`, `Daño 2`, silenciosa, no abre puertas (emparejable).
      * *Hacha de Bombero (Fire Axe):* `0–0`, `1 dado`, `4+`, `Daño 2`, silenciosa (`isNoisy: false`), abre puertas haciendo ruido (`canOpenDoors: true`).
      * *Katana:* `0–0`, `2 dados`, `4+`, `Daño 1`, silenciosa, no abre puertas.
      * *Kukri:* `0–0`, `1 dado`, `3+`, `Daño 1`, silenciosa, no abre puertas (emparejable).
      * *Motosierra (Chainsaw):* `0–0`, `5 dados`, `5+`, `Daño 2`, ruidosa (`isNoisy: true`), abre puertas haciendo ruido (`canOpenDoors: true`).
    * **Armas a Distancia (`maxRange >= 1`):**
      * *Pistola (Pistol):* `0–1`, `1 dado`, `4+`, `Daño 1`, ruidosa (`isNoisy: true`), emparejable.
      * *Pistola Silenciada (Silenced Pistol):* `0–1`, `1 dado`, `4+`, `Daño 1`, silenciosa (`isNoisy: false`), emparejable.
      * *Revólver (Revolver):* `0–1`, `2 dados`, `4+`, `Daño 1`, ruidosa (`isNoisy: true`).
      * *Subfusil (Sub-MG):* `0–1`, `3 dados`, `5+`, `Daño 1`, ruidosa (`isNoisy: true`), emparejable.
      * *Escopeta (Shotgun):* `0–1`, `2 dados`, `4+`, `Daño 2`, ruidosa (`isNoisy: true`).
      * *Escopeta Recortada (Sawed-off):* `0–1`, `2 dados`, `3+`, `Daño 1`, ruidosa (`isNoisy: true`), emparejable.
      * *Rifle (Rifle):* `1–3`, `1 dado`, `3+`, `Daño 1`, ruidosa (`isNoisy: true`).
      * *Rifle de Francotirador (Sniper Rifle):* `1–3`, `1 dado`, `3+`, `Daño 2`, ruidosa (`isNoisy: true`), permite elegir blanco ignorando prioridad de blancos a distancia (`ignoreTargetPriority: true`).
      * *Ballesta (Crossbow):* `0–2`, `1 dado`, `3+`, `Daño 2`, silenciosa (`isNoisy: false`).
    * **Objetos Especiales / Consumibles y Combinables:**
      * *Cóctel Molotov (Molotov):* `0–1`, consumible de 1 uso (`isConsumable: true`), elimina **todas** las entidades (zombis y supervivientes) en la zona objetivo, incluida la Abominación.
      * *Botella de Cristal (Glass Bottle) + Gasolina (Gasoline):* Cartas combinables; si un superviviente tiene ambas en su inventario, puede combinarlas gratis (`0 acciones`) en un **Cóctel Molotov** (enviando ambas a `discardPile`). Si el Molotov resultante queda en la mochila y hay objetos en las manos, ofrece **reorganización gratuita (`0 acciones`)** para equiparlo.
      * *Agua / Comida Enlatada / Bolsa de Arroz (Water / Canned Food / Bag of Rice):* Consumibles que otorgan `+3 XP` al descartarlos (`xpOnConsume: 3`, `1 acción`). Si se consumen desde una mano (`equipped`) y el superviviente tiene objetos en su mochila (`backpack`), abre automáticamente **reorganización gratuita (`0 acciones`)** para equipar un arma de la mochila.
      * *Linterna (Flashlight):* Pasiva en mano/mochila que permite robar `+1 carta adicional` al realizar la acción Buscar.
      * *Munición Abundante (Plenty of Ammo) / Cartuchos (Plenty of Shells):* Pasiva que permite repetir 1 vez las tiradas fallidas con armas de balas (`Pistola`, `Revólver`, `Subfusil`, `Rifle`, `Francotirador`) o escopetas (`Escopeta`, `Recortada`).
  * **Mazo de Armas Macarras (`PIMP_WEAPONS` — Cajas de Arma Macarra / Recompensas Especiales):**
    * *Golden AK-47:* `0–2`, `3 dados`, `3+`, `Daño 2`, ruidosa.
    * *Pa's Gun (Rifle del Abuelo):* `1–3`, `2 dados`, `3+`, `Daño 2`, ruidosa, ignora prioridad de blancos.
    * *Ma's Shotgun (Escopeta de Mamá):* `0–1`, `3 dados`, `3+`, `Daño 2`, ruidosa.
    * *Evil Twins (Pistolas Gemelas):* `0–1`, `4 dados`, `4+`, `Daño 1`, ruidosa.
    * *Nico's Special (Subfusil Especial):* `0–1`, `4 dados`, `4+`, `Daño 1`, ruidosa.
    * *Zantetsuken (Katana Macarra):* `0–0`, `3 dados`, `3+`, `Daño 2`, silenciosa.
    * *Nailbat (Bate con Clavos):* `0–0`, `3 dados`, `3+`, `Daño 2`, silenciosa.
    * *Concrete Saw (Sierra de Hormigón):* `0–0`, `4 dados`, `4+`, `Daño 3`, ruidosa, abre puertas haciendo ruido.
* **Intercambiar Objetos entre Supervivientes (1 Acción — Selección de Compañero):** Si el superviviente activo comparte la **misma zona lógica** (`BoardService.getLogicalZoneIds(survivor.zoneId, zones)`) con otro u otros supervivientes vivos, se habilita el botón **"Intercambiar"** en el HUD:
  * **1 único compañero en la zona:** Abre directamente la vista dual de inventario con ese compañero.
  * **2 o más compañeros en la zona:** Muestra primero un selector rápido de compañero (o un desplegable en la cabecera del propio modal de intercambio) listando a todos los supervivientes vivos presentes en esa zona lógica para que el jugador elija con quién intercambiar, consumiendo **1 única acción** del superviviente activo al confirmar.
* **Deshacer Acciones (Undo paso a paso):** Durante la **Fase de Jugadores**, el jugador dispone de un botón **"Deshacer Acción"** en el HUD que revierte las acciones realizadas **una a una en orden inverso** (LIFO) dentro del turno actual (movimientos, apertura de puertas, ataques, reorganización de inventario, búsquedas, ruido). El historial de deshacer se limpia automáticamente al finalizar la Fase de Jugadores e iniciar la Fase de Zombis.
* **Coste de Movimiento y Escape:** Moverse a una zona adyacente ortogonal cuesta **1 acción base**, más **1 acción adicional por cada zombi presente en la zona de origen** (ej. salir de una casilla con 2 zombis cuesta `1 + 2 = 3 acciones`). Si el superviviente no tiene `actionsLeft` suficientes para cubrir el coste total, no puede abandonar la zona.
* **Reorganizar Inventario e Inspección de Equipo (1 Acción):**
  * Abre un modal o panel en el HUD que permite intercambiar libremente armas entre los 2 huecos de mano (`equipped`) y los 3 huecos de mochila (`backpack`), así como descartar objetos. Toda la reorganización realizada en esa ventana consume **1 única acción** al confirmar.
  * **Tooltip de Armas/Objetos:** Tanto en los huecos equipados como al hacer hover/posicionarse sobre cualquier objeto de la mochila (`backpack`), se debe mostrar un tooltip o panel de detalle con todas sus estadísticas (`range`, `dice`, `accuracy`, `damage`, `isNoisy`, `canOpenDoors`).
* **Reglas de Combate y Prioridad de Blancos:**
  * **Habilidad Suerte (`LUCKY_REROLL`):** Cuando un superviviente con `LUCKY_REROLL` realiza un ataque (cuerpo a cuerpo o a distancia), el `CombatService` evalúa los dados iniciales contra `effectiveAccuracy`. Si existen dados fallidos (`roll < effectiveAccuracy`), vuelve a lanzar automáticamente una única vez todos los dados fallidos, suma los nuevos éxitos al total de impactos y registra tanto la tirada inicial como la repetición por Suerte en el `combatLog`.
* **Armas a 1 Mano vs. 2 Manos (`handsRequired`) y Par Conjuntado (`Dual Wield`):**
    * **Clasificación de Manos (`handsRequired: 1 | 2`):** Cada arma/objeto indica cuántas manos requiere para ser equipada:
      * **Armas de 1 Mano (`handsRequired: 1`):** *Sartén, Palanca, Bate de Béisbol, Machete, Katana, Kukri, Pistola, Pistola Silenciada, Revólver, Subfusil, Escopeta Recortada, Cóctel Molotov, Evil Twins, Nico's Special, Zantetsuken, Nailbat*. Permiten equipar **2 objetos de 1 mano simultáneamente** (uno en `equipped[0]` y otro en `equipped[1]`).
      * **Armas de 2 Manos (`handsRequired: 2`):** *Hacha de Bombero, Motosierra, Escopeta, Rifle, Rifle de Francotirador, Ballesta, Golden AK-47, Pa's Gun, Ma's Shotgun, Concrete Saw*. Ocupan **ambas manos (`equipped[0]` y `equipped[1]`)** al equiparse: si el superviviente equipa un arma de 2 manos, la otra mano queda automáticamente bloqueada/ocupada como ranura secundaria (enviando cualquier objeto previo de esa mano a la mochila `backpack` o impidiendo equipar si no hay espacio).
    * **Par Conjuntado / Armas Emparejadas (`Dual Wield` — Exclusivo de 1 Mano):** Únicamente cuando un superviviente lleva **dos armas idénticas de 1 mano (`handsRequired === 1` y `dualWieldable === true`)** equipadas simultáneamente en `equipped[0]` y `equipped[1]` (ej. 2 *Pistolas*, 2 *Pistolas Silenciadas*, 2 *Subfusiles*, 2 *Escopetas Recortadas*, 2 *Machetes*, 2 *Kukris*), el ataque se resuelve como una **única acción de combate conjuntada** lanzando el **doble de dados base del arma (`weapon.dice * 2`)** por **1 única acción** y generando ruido una sola vez. Nunca aplica a armas de 2 manos.

  * **Cálculo de Daño Efectivo (`effectiveDamage`):** Antes de resolver los impactos en `CombatService`, se calcula `effectiveDamage = weapon.damage + (hasSkill('PLUS_ONE_DAMAGE') ? 1 : 0)`. Para eliminar a un objetivo debe cumplirse `effectiveDamage >= ZOMBIE_CATALOG[zombie.type].minDamageRequired` (1 para Walker/Runner, 2 para Fatty, 3 para Abomination).
  * **1 Dado Exitoso = Máximo 1 Objetivo Eliminado:** Cada dado que iguale o supere `effectiveAccuracy` genera **1 único golpe** capaz de eliminar como máximo a **1 sola entidad objetivo**. El exceso de daño de un arma (ej. Daño 2 contra Caminantes de 1 HP) nunca se reparte ni elimina a un segundo zombi.
  * **No acumulación entre dados:** Si `effectiveDamage < minDamageRequired` (ej. Daño 2 contra una Abominación que requiere 3), el objetivo no muere ni pierde HP residual entre turnos, pero en combate a distancia absorbe los impactos y detiene el daño hacia objetivos de menor prioridad.
  * **Alcance (Rango):** Al seleccionar un arma equipada y pulsar "Atacar", el tablero resalta las zonas válidas ortogonales según el `range: [min, max]` del arma y la Línea de Visión (LoS).
    * **Combate Cuerpo a Cuerpo (`range: [0, 0]` — Reparto de Todos los Éxitos en la Zona Lógica):** Al pulsar atacar con un arma cuerpo a cuerpo (`weapon.range[1] === 0`), **nunca se activa el selector de zona del tablero**. La zona objetivo es automáticamente toda la agrupación lógica del superviviente (`logicalZoneIds = BoardService.getLogicalZoneIds(survivor.zoneId, zones)`):
    * **Auto-selección si hay 1 único tipo:** Si todos los zombis de `logicalZoneIds` pertenecen al **mismo tipo/variante** (`catalogId ?? type`), se ejecuta el ataque al instante sin pedir selección de objetivo.
    * **Selector por Tipo/Prioridad si hay varios tipos:** Si existen **2 o más tipos distintos** en `logicalZoneIds` (ej. un Gordo y 3 Caminantes), el jugador elige **qué tipo de zombi priorizar primero** (no una ficha individual) antes de tirar los dados.
    * **Consumo de Todos los Dados Exitosos (`successfulHits`):** Cada dado exitoso (`roll >= effectiveAccuracy`) elimina **1 enemigo eliminable (`effectiveDamage >= minDamageRequired`)** en `logicalZoneIds`: primero abate todas las unidades posibles del **tipo priorizado** y, si aún quedan impactos sobrantes y existen otros enemigos eliminables en esa misma zona lógica, continúa abatiendo el resto hasta agotar los `successfulHits` o despejar la sala.
  * **Combate a Distancia (`maxRange >= 1` — Selección Directa de Zona y Baja Múltiple por Impactos):** Al pulsar atacar con un arma a distancia, el jugador hace clic **directamente sobre la zona objetivo válida en el tablero** (sin pedir un segundo clic sobre una ficha individual dentro de esa casilla, incluso si solo hay 1 tipo de enemigo). Los `successfulHits` obtenidos se asignan uno a uno eliminando hasta `N` objetivos dentro de `logicalZoneIds` siguiendo el orden estricto de prioridad clásica:
    1. **Otros Supervivientes** en la zona objetivo (fuego amigo; reciben 1 herida por impacto).
    2. **Caminantes (`WALKER` y variantes)**.
    3. **Gordos (`FATTY`) / Abominaciones (`ABOMINATION`)** (si el arma no tiene `effectiveDamage` suficiente, absorbe el impacto sin morir y detiene el daño a objetivos de menor prioridad).
    4. **Corredores (`RUNNER`)** (y variantes con `LOW_TARGET_PRIORITY`).
  * **Aislamiento de Zona en Combate (Sin desbordamiento entre zonas):** Todos los impactos generados en una acción de ataque se aplican **exclusivamente** a los objetivos situados dentro de la `targetZoneId` seleccionada. Si los impactos superan los objetivos válidos en esa zona, **los impactos sobrantes se pierden** y nunca afectan a otras casillas.
  * **Resolución Especial del Cóctel Molotov (`isMolotov: true`):** El Cóctel Molotov **no tira dados ni requiere tirada de precisión**. Al lanzarlo sobre una zona válida en rango `0–1` (y Línea de Visión):
    1. Elimina **automáticamente e instantáneamente a TODOS los zombis** (`WALKER`, `RUNNER`, `FATTY` y **`ABOMINATION`**) situados en cualquier celda de la zona lógica objetivo (`BoardService.getLogicalZoneIds(targetZoneId, zones)`), otorgando la **XP completa** de todos ellos al superviviente lanzador.
    2. Elimina también a **cualquier superviviente** que se encuentre dentro de esa zona lógica objetivo (incluido el propio lanzador si se lanza en rango `0`, provocando `DEFEAT`).
    3. Tras detonar, el Cóctel Molotov se elimina del inventario (`equipped` / `backpack`) del superviviente y se envía a `discardPile`. Si el superviviente sigue con vida y tiene objetos en su mochila (`backpack.some(item => item !== null)`), se abre automáticamente el modal de inventario en modo **Reorganización Gratuita (`0 acciones`)** para que pueda equipar libremente en la mano recién liberada un arma de su mochila.

1. **Fase de Jugadores (Orden Configurable y Avance Automático de Turno):**
   * **Orden de Activación Configurable (`turnOrder`):** En el panel lateral **01 EQUIPO**, el jugador puede reordenar libremente el orden de activación de los supervivientes mediante botones de subir/bajar (`↑` / `↓`) o arrastrar y soltar (*drag & drop*), tanto al inicio de la ronda como entre turnos individuales (manteniendo fijos a los que ya finalizaron su turno).
   * **Estado de Turno por Superviviente (`hasEndedTurn`):** Cada superviviente posee un indicador de turno completado en la ronda actual (`hasEndedTurn: boolean`, reiniciado a `false` al comenzar cada nueva Fase de Jugadores).
   * **Botón "Fin del Turno" del Superviviente:** En el panel **02 ACTIVO**, el jugador dispone del botón **"Fin del Turno"** para dar por finalizada manualmente la activación del superviviente actual aunque aún le queden acciones sobrantes.
   * **Paso Automático al Siguiente Superviviente:** Cuando el superviviente activo **agota todas sus acciones disponibles y bonificaciones gratuitas utilizables** (o cuando no tiene ninguna acción efectuable restante, o al pulsar **"Fin del Turno"**), se marca `hasEndedTurn = true` y el foco (`activeSurvivorId`) salta automáticamente al **siguiente superviviente vivo en el orden configurado** que aún tenga `!hasEndedTurn`.
   * **Habilitación de la Fase de Zombis:** El botón **"Activar Fase de Zombis"** permanece **deshabilitado** mientras quede algún superviviente vivo con `!hasEndedTurn` y acciones disponibles. Únicamente cuando **todos los supervivientes vivos hayan completado su turno** (por agotar acciones o pulsar *"Fin del Turno"*), se habilita y destaca el botón **"Activar Fase de Zombis"**.
   * *Acciones disponibles:* Moverse (coste `1 + zombis en zona`), Buscar (solo en cofres cerrados sin zombis), Abrir Puerta, Combate Cuerpo a Cuerpo, Combate a Distancia, Reorganizar Inventario, Hacer Ruido, Interactuar con Objetivo / Interruptor, Fin del Turno.

2. **Fase de Zombis:**
   * **Cálculo de Ruido Total por Zona:** El nivel de ruido efectivo de cualquier casilla es la suma de sus fichas de ruido acumuladas más **1 punto de ruido por cada superviviente vivo presente en esa casilla** (`totalNoise(zone) = zone.noiseTokens + aliveSurvivorsInZone.length`).
   * **Activación:** Todos los zombis realizan primero su **1.ª Activación** (atacan si comparten zona con un superviviente, o se mueven 1 zona ortogonal hacia el superviviente visible con más ruido o, si no ven a ninguno, hacia la zona del tablero con mayor `totalNoise`). A continuación, **únicamente los zombis de tipo `RUNNER` (Corredor)** realizan una **2.ª Activación individual** (volviendo a evaluar si atacan en su nueva zona o se mueven 1 zona más), sin arrastrar ni reactivar a otros zombis (`WALKER`, `FATTY`, `ABOMINATION`) que compartan casilla con ellos. *Nota: Si un grupo de zombis tiene dos caminos iguales, se dividen.*
  * **Activación y Límite de Daño por Zombi:** Cada instancia individual de zombi (`zombie.id`) inflige exactamente **1 única herida por activación** si comparte zona lógica (`areSameLogicalZone`) con al menos un superviviente vivo:
    * En la **1.ª Activación**, cada zombi vivo (`WALKER`, `RUNNER`, `FATTY`, `ABOMINATION`) se procesa **una sola vez por su `zombie.id`** (nunca iterando por celda de una agrupación `roomGroupId` que duplique el ataque): si hay supervivientes vivos en su zona lógica, genera **1 herida** para esa zona lógica y finaliza su activación; si no los hay, se mueve 1 zona lógica.
    * En la **2.ª Activación**, **únicamente los zombis de tipo `RUNNER`** se procesan una segunda vez (pudiendo infligir una 2.ª herida si ya estaban o acaban de entrar en zona con supervivientes). Un `WALKER`, `FATTY` o `ABOMINATION` **jamás** puede causar más de **1 herida por turno completo**.
   * **Aparición (Spawn):** Por cada `SPAWN_ZONE`, se roba una carta de aparición que genera zombis según el color del nivel de peligro más alto del equipo.
   * **Reparto de Heridas entre Múltiples Supervivientes:**
     * Cuando uno o varios zombis atacan en una zona donde solo hay **1 superviviente vivo**, las heridas se aplican automáticamente a ese superviviente.
     * Cuando se producen heridas en una zona donde hay **2 o más supervivientes vivos** (ya sea durante la **Fase de Zombis** o por fuego amigo en combate a distancia) y la suma total de heridas no supera la salud combinada de todos los presentes (en cuyo caso todos mueren directamente sin necesidad de elegir), el juego pausa la secuencia y abre un **Modal de Asignación de Daño (`PendingDamageAssignment`)**.
     * En este modal, el jugador puede distribuir libremente cada punto de daño (`1` a `totalDamage`) entre los supervivientes vivos de esa zona mediante botones `+` / `-` hasta asignar el 100% del daño pendiente. Al confirmar, se aplican las heridas, se actualiza `stats.damageTaken`, se verifica si alguno muere (`hp <= 0` -> `DEFEAT` en modo hardcore) y se reanuda el flujo de la Fase de Zombis y la sincronización con Supabase.
3. **Fase Final:** Se limpian las fichas de ruido (`zone.noiseTokens = 0`), manteniendo intacto el ruido inherente (+1 por superviviente vivo) de cada casilla, y comienza el siguiente turno.

### Fase 3.5: Gestión de Inventario, Reglas Tácticas de Movimiento/Combate e Inspección
* **Objetivo:** Implementar las restricciones tácticas de movimiento, prioridad de blancos a distancia, ortogonalidad estricta e inspección de items/zombis.
* **Tareas:**
  1. **Ortogonalidad y Coste de Escape (`BoardService`):** Asegurar que `getValidMoveZones`, `getValidAttackZones`, `hasLineOfSight` y el pathfinding solo evalúen conexiones ortogonales (`dx === 0 || dy === 0`). Calcular el coste de movimiento como `1 + zombiesInCurrentZone` y bloquear el movimiento si `survivor.actionsLeft < moveCost`.
  2. **Prioridad de Blancos a Distancia (`CombatService`):** En ataques con `range[1] > 0`, resolver los impactos automáticamente en el orden: `Survivor` -> `WALKER` -> `FATTY` / `ABOMINATION` -> `RUNNER`. Mantener la selección manual de zombi solo para ataques cuerpo a cuerpo (`range[1] === 0`).
  3. **Inventario y Tooltips de Armas (`features/hud/`):** Implementar el modal de reorganización (1 acción al confirmar) y añadir tooltips detallados al pasar el cursor sobre cualquier arma en `equipped` o `backpack` mostrando rango, dados, precisión, daño, ruido y apertura de puertas.
  4. **Agrupación Visual e Info de Zombis (`BoardComponent`):** Agrupar los zombis de cada zona por `ZombieType` (renderizando una sola ficha/icono por tipo presente con su contador `xN`, trackeado por `group.type` en el `@for`) y habilitar el tooltip/panel leyendo `ZOMBIE_CATALOG`.

### Fase 3.6: Auto-equipamiento en Búsqueda e Historial de Deshacer (Undo)
* **Objetivo:** Agilizar la gestión de equipo tras buscar y permitir revertir errores tácticos paso a paso durante el turno del jugador.
* **Tareas:**
  1. **Auto-equipamiento y Reorganización Gratuita tras Buscar (`GameStateService` / `features/hud/`):** Al resolver `search()` y encontrar un objeto, colocarlo en el primer hueco libre (`equipped` -> `backpack`) si existe y abrir automáticamente el modal de inventario en modo **Reorganización Gratuita (`freeReorganizeAfterSearch = true`)** (o el modal de inventario lleno si no hay huecos), permitiendo intercambiar objetos entre manos y mochila o descartar sin consumir `actionsLeft` adicionales al confirmar.
  2. **Pila de Deshacer (`GameStateService`):** Mantener un Signal `actionHistory = signal<GameSnapshot[]>([])`. Antes de ejecutar cada acción válida del jugador, clonar de forma inmutable el estado relevante (`structuredClone`) y apilarlo. Implementar `undoLastAction()` para restaurar el último snapshot y actualizar el log. Vaciar `actionHistory` al pasar a la Fase de Zombis.
  3. **Botón en el HUD (`features/hud/`):** Añadir el botón "Deshacer" deshabilitado cuando `actionHistory().length === 0` o fuera de la Fase de Jugadores, mostrando en su tooltip qué acción se va a revertir.

### Fase 3.7: Intercambio entre Supervivientes, Búsqueda Llena y Árbol de Habilidades
* **Objetivo:** Implementar el comercio entre supervivientes adyacentes, la gestión de inventario lleno al buscar y el sistema progresivo de habilidades estilo Zombicide.
* **Tareas:**
  1. **Intercambio entre Supervivientes (`features/hud/` y `GameStateService`):** Detectar mediante un `computed` si hay otro superviviente en la misma `zoneId`. Abrir un modal dual que permita mover items entre `equipped` y `backpack` de ambos personajes gastando 1 acción del personaje activo al guardar.
  2. **Modal de Carta Encontrada con Inventario Lleno:** Si `search()` roba un objeto y no hay huecos `null` en manos ni mochila, guardar temporalmente `pendingFoundItem` en `GameStateService` y abrir el modal para intercambiar/descartar o usar el objeto.
  3. **Árbol de Habilidades y Modal de Nivel (`features/hud/` y `CombatService`):** Definir perfiles distintos de `SurvivorSkillTree` para cada personaje. Al sumar XP, detectar cambio de tier (`BLUE` -> `YELLOW` -> `ORANGE` -> `RED`); desbloquear automáticamente `YELLOW` (+1 acción) y abrir modal obligatorio de elección en `ORANGE` y `RED`. Aplicar los modificadores de `unlockedSkills` (`+1 dado`, `+1 daño`, `+1 precisión`, etc.) en `CombatService`.
  4. **Inspección de Superviviente con Historia y Retrato (`features/hud/`):** Al hacer clic sobre el retrato o ficha de un superviviente (tanto en el tablero `BoardComponent` como en el panel **01 EQUIPO** o **02 ACTIVO**), abrir el panel/modal de inspección mostrando:
     * **Cabecera Biográfica:** Su retrato ampliado (`avatarImage` o inicial), nombre (`name`), título/rol (`roleTitle`), lote (`packId`), puntos de vida (`hp / maxHp`) y XP actual.
     * **Historia / Biografía (`story`):** Si el superviviente tiene historia configurada en el catálogo (o editada por el superusuario), mostrarla en un bloque narrativo estilizado encima de su árbol de habilidades.
     * **Habilidades y Progresión:** Sus rasgos pasivos (`passiveTraits`), habilidades desbloqueadas (`unlockedSkills`) y futuras opciones por nivel (`BLUE`, `YELLOW`, `ORANGE`, `RED`).


### Fase 3.7.1: Implementación Efectiva de Habilidades y 6 Rombos de Acción
* **Objetivo:** Hacer funcionales todas las habilidades iniciales y de subida de nivel, gestionar acciones gratuitas por turno y ampliar el indicador visual a 6 rombos.
* **Tareas:**
  1. **Indicador de 6 Rombos (`features/hud/`):** Actualizar el componente visual de puntos de acción de los supervivientes para renderizar siempre **6 rombos** (`[0, 1, 2, 3, 4, 5]`), iluminando los rombos correspondientes a `actionsLeft` + bonificaciones gratuitas disponibles.
  2. **Motor de Bonificaciones por Turno (`GameStateService`):** Al iniciar la partida, inicializar `unlockedSkills` con la habilidad `BLUE` por defecto y aplicar su efecto inmediato (ej. `START_WITH_WEAPON`). Al iniciar cada `PLAYER_PHASE`, calcular `maxActions` según habilidades (`3` base + `PLUS_ONE_ACTION`) y resetear `turnBonuses` a `false`.
  3. **Consumo Prioritario de Acciones Gratuitas:** En `move()`, `search()` y `attack()`, verificar si el superviviente tiene desbloqueada y sin usar una habilidad gratuita aplicable (`FREE_MOVE_ACTION`, `FREE_SEARCH`, `FREE_COMBAT_ACTION`, `FREE_MELEE_ACTION`, `FREE_RANGED_ACTION`). Si es así, marcar `turnBonuses.<tipo>Used = true` sin restar `actionsLeft`. Mostrar etiqueta `(GRATIS)` en los botones del HUD cuando aplique.
  4. **Modificadores de Combate (`CombatService`):** Leer `survivor.unlockedSkills` al calcular la tirada: sumar `+1` dado por `PLUS_ONE_DICE`, reducir en `1` el umbral de `accuracy` (mínimo `2`) por `PLUS_ONE_TO_HIT`, sumar `+1` al daño del arma por `PLUS_ONE_DAMAGE` y permitir repetir 1 vez los dados fallidos si posee `LUCKY_REROLL`.


### 3.8. Multijugador Cooperativo, Seguridad RLS y Sincronización (Supabase)
* **Autenticación obligatoria:** Cada jugador debe tener una sesión Supabase Auth. `auth.uid()` identifica al propietario real de la acción. La clave pública del proyecto puede existir en el navegador, pero nunca una clave `service_role`.
* **Pertenencia real a la sala:** Las cabeceras personalizadas no son autenticación. La tabla `game_players` relaciona `game_id` con `auth.uid()` y permite que las políticas RLS autoricen lectura y escritura.
* **Salas y Lobby Cooperativo:**
  * Antes de entrar al tablero, el jugador pasa por un **Lobby** donde introduce su nombre y elige entre **Crear Sala** (genera código de 6 caracteres mediante RPC) o **Unirse a Sala** (introduce un código existente).
  * Dentro de la sala de espera (o desde el panel superior en partida), se muestran los jugadores conectados y la lista de supervivientes disponibles para que cada jugador reclame o ceda el control de los supervivientes que manejará.
* **Control por Jugador:** Cada jugador tiene un `playerId` único guardado en `sessionStorage` asociado a sus `controlledSurvivorIds`. En el tablero y el HUD, solo se pueden ejecutar acciones con los supervivientes asignados al `playerId` local.
* **Guardado y Sincronización Continua:**
  1. **Escritura Optimista Atómica:** Tras cada acción válida, `supabase-sync.service.ts` invoca `update_game_state(game_id, expected_version, state)`. La función RPC comprueba `auth.uid()`, pertenencia a la sala y actualiza `version = version + 1` en una única transacción. Si falla por versión obsoleta, descarga el estado remoto, marca conflicto y vuelve a aplicar o rechaza la acción según la operación.
  2. **Sincronización Realtime:** La aplicación se suscribe al canal de Postgres Changes de la sala (`games.id=eq.<uuid>`). Al recibir una revisión superior, aplica el estado remoto a los Signals. Como respaldo se mantiene Smart Polling cada `1500ms`.
  3. **Presencia:** Supabase Realtime Presence mantiene jugadores conectados de forma inmediata. La tabla `game_players.last_seen_at` conserva la pertenencia persistente.
* **Esquema SQL requerido en Supabase:**
  ```sql
  create table public.games (
    id uuid primary key default gen_random_uuid(),
    room_code text not null unique,
    version bigint not null default 1,
    state jsonb not null,
    created_by uuid not null references auth.users(id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint games_room_code_format
      check (room_code ~ '^[A-Z0-9]{6}$')
  );

  create table public.game_players (
    game_id uuid not null references public.games(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    player_name text not null,
    controlled_survivor_ids text[] not null default '{}',
    last_seen_at timestamptz not null default now(),
    primary key (game_id, user_id)
  );

  alter table public.games enable row level security;
  alter table public.game_players enable row level security;

  create policy games_select_member on public.games
    for select to authenticated
    using (exists (
      select 1 from public.game_players gp
      where gp.game_id = games.id and gp.user_id = auth.uid()
    ));

  create policy game_players_select_member on public.game_players
    for select to authenticated
    using (exists (
      select 1 from public.game_players own
      where own.game_id = game_players.game_id
        and own.user_id = auth.uid()
    ));

  create or replace function public.update_game_state(
    p_game_id uuid,
    p_expected_version bigint,
    p_state jsonb
  ) returns table(id uuid, room_code text, version bigint, state jsonb, updated_at timestamptz)
  language plpgsql security invoker set search_path = public as $$
  begin
    return query
    update public.games g
    set state = p_state,
        version = g.version + 1,
        updated_at = now()
    where g.id = p_game_id
      and g.version = p_expected_version
      and exists (
        select 1 from public.game_players gp
        where gp.game_id = g.id and gp.user_id = auth.uid()
      )
    returning g.id, g.room_code, g.version, g.state, g.updated_at;

    if not found then
      raise exception 'conflict_or_forbidden';
    end if;
  end;
  $$;

  revoke all on function public.update_game_state(uuid, bigint, jsonb) from public;
  grant execute on function public.update_game_state(uuid, bigint, jsonb) to authenticated;

  alter publication supabase_realtime add table public.games;
  ```

  También se deben crear RPC `create_game(p_room_code, p_state)`, `join_game(p_room_code, p_player_name)`, `claim_survivor(p_game_id, p_survivor_id, p_claim)` y `leave_game(p_game_id)`. Todas deben ejecutar dentro de una transacción, validar autenticación y revisar miembros y asignaciones. Las operaciones directas `INSERT`, `UPDATE` y `DELETE` sobre `games` y `game_players` deben quedar prohibidas fuera de RPC; no hay políticas abiertas de escritura para el cliente.

* **Toma de Control Temporal por Inactividad (`> 60s`):**
  * Cada cliente conectado actualiza su presencia en Realtime Presence y envía un heartbeat ligero a `game_players.last_seen_at` cada `20 segundos`.
  * Si un jugador se desconecta o lleva **más de 60 segundos inactivo** (`now() - last_seen_at > interval '60 seconds'` y ausente en Presence), en el HUD y en el **Panel 01 EQUIPO** aparece un badge **"⚠️ Desconectado"** junto a sus supervivientes y se habilita el botón **"🎮 Tomar Control"** para los compañeros activos.
  * Al pulsarlo, se invoca la RPC atómica `takeover_inactive_survivor(p_game_id, p_survivor_id)` en PostgreSQL:
    1. Comprueba que el solicitante (`auth.uid()`) sea miembro de la sala.
    2. Verifica en servidor que el propietario actual del superviviente tenga `last_seen_at < now() - interval '60 seconds'` (evitando robos de personaje a jugadores activos).
    3. Reasigna el `survivor_id` de `controlled_survivor_ids` del jugador ausente al jugador solicitante, permitiendo continuar la partida sin bloqueos. Si el jugador original reconecta más tarde, puede reclamar de nuevo su personaje desde el selector de equipo.
  ```sql
  create or replace function public.takeover_inactive_survivor(
    p_game_id uuid,
    p_survivor_id text
  ) returns void
  language plpgsql security invoker set search_path = public as \[ declare v_owner_id uuid; v_last_seen timestamptz; begin if not exists ( select 1 from public.game_players where game_id = p_game_id and user_id = auth.uid() ) then raise exception 'forbidden'; end if;      select user_id, last_seen_at into v_owner_id, v_last_seen from public.game_players where game_id = p_game_id and p_survivor_id = any(controlled_survivor_ids) limit 1;      if v_owner_id is not null and v_owner_id <> auth.uid() then if v_last_seen > now() - interval '60 seconds' then raise exception 'owner_still_active'; end if;        update public.game_players set controlled_survivor_ids = array_remove(controlled_survivor_ids, p_survivor_id) where game_id = p_game_id and user_id = v_owner_id; end if;      update public.game_players set controlled_survivor_ids = array_append( array_remove(controlled_survivor_ids, p_survivor_id), p_survivor_id ), last_seen_at = now() where game_id = p_game_id and user_id = auth.uid(); end; \];

  revoke all on function public.takeover_inactive_survivor(uuid, text) from public;
  grant execute on function public.takeover_inactive_survivor(uuid, text) to authenticated;
  ```

* **Limpieza al Finalizar Misión (`VICTORY` / `DEFEAT`) con Confirmación:** Cuando una partida alcanza el estado `VICTORY` o `DEFEAT` y un jugador pulsa **"Volver al Menú Principal"** desde la pantalla de resumen final:
  1. **Comprobación de Jugadores Activos / Confirmación:** Antes de borrar la partida de la nube, se muestra un diálogo de confirmación advirtiendo al usuario (ej. *"¿Seguro que quieres volver al menú principal? La partida finalizada se eliminará para todos los jugadores"* — indicando explícitamente si aún hay otros jugadores conectados viendo las estadísticas mediante Realtime Presence).
  2. **Opciones del Diálogo:**
     * **Confirmar y Cerrar Partida:** Invoca la RPC atómica `delete_finished_game(p_game_id)` en Supabase (eliminando el registro en `public.games` y en cascada `public.game_players`), limpia el estado local (`localStorage` / `sessionStorage`) y vuelve al Lobby.
     * **Salir sin Borrar (si hay otros compañeros):** Ejecuta `leave_game(p_game_id)` para que el jugador salga al menú principal dejando la pantalla final visible para sus compañeros, borrando la sala automáticamente cuando salga el último jugador.
     * **Historial de Partidas y Ranking Global (`match_history`):** Antes de borrar una partida finalizada (`VICTORY` / `DEFEAT`), se registra su resumen en `public.match_history` mediante una RPC segura (`record_match_history`) para conservar estadísticas históricas sin mantener la sala activa en `games`:
  ```sql
  create table public.match_history (
    id uuid primary key default gen_random_uuid(),
    game_id uuid not null unique,
    room_code text not null,
    mission_name text not null default 'Sector 01',
    outcome text not null check (outcome in ('VICTORY', 'DEFEAT')),
    turns_played int not null,
    total_zombies_killed int not null,
    mvp_survivor_name text not null,
    summary jsonb not null, -- Array con stats de cada superviviente y jugadores participantes
    recorded_by uuid not null references auth.users(id),
    completed_at timestamptz not null default now()
  );

  alter table public.match_history enable row level security;

  -- Cualquier usuario autenticado puede consultar el historial/ranking
  create policy match_history_select_authenticated on public.match_history
    for select to authenticated
    using (true);

  create or replace function public.record_match_history(
    p_game_id uuid,
    p_mission_name text,
    p_outcome text,
    p_turns_played int,
    p_total_zombies_killed int,
    p_mvp_survivor_name text,
    p_summary jsonb
  ) returns void
  language plpgsql security invoker set search_path = public as \[ declare v_room_code text; begin select g.room_code into v_room_code from public.games g where g.id = p_game_id and exists ( select 1 from public.game_players gp where gp.game_id = g.id and gp.user_id = auth.uid() );      if v_room_code is null then raise exception 'forbidden_or_not_found'; end if;      insert into public.match_history ( game_id, room_code, mission_name, outcome, turns_played, total_zombies_killed, mvp_survivor_name, summary, recorded_by ) values ( p_game_id, v_room_code, p_mission_name, p_outcome, p_turns_played, p_total_zombies_killed, p_mvp_survivor_name, p_summary, auth.uid() ) on conflict (game_id) do nothing; -- Evita duplicados si dos jugadores salen a la vez end; \];

  revoke all on function public.record_match_history(uuid, text, text, int, int, text, jsonb) from public;
  grant execute on function public.record_match_history(uuid, text, text, int, int, text, jsonb) to authenticated;
  ```

  * **Roster Persistente de Supervivientes en la Nube (`player_survivors`):** Cada usuario autenticado guarda el progreso de sus supervivientes (`xp`, `max_actions`, `equipped`, `backpack`, `unlocked_skills`) en PostgreSQL vinculado a su `auth.uid()`, permitiendo continuar la campaña desde cualquier ordenador o navegador:
  ```sql
  create table public.player_survivors (
    user_id uuid not null references auth.users(id) on delete cascade,
    survivor_id text not null,
    survivor_name text not null,
    xp int not null default 0,
    max_actions int not null default 3,
    equipped jsonb not null default '[null, null]'::jsonb,
    backpack jsonb not null default '[null, null, null]'::jsonb,
    unlocked_skills jsonb not null default '[]'::jsonb,
    updated_at timestamptz not null default now(),
    primary key (user_id, survivor_id)
  );

  alter table public.player_survivors enable row level security;

  -- Cada jugador solo puede ver su propio roster guardado
  create policy player_survivors_select_own on public.player_survivors
    for select to authenticated
    using (user_id = auth.uid());

  -- Guarda o actualiza un superviviente tras una victoria
  create or replace function public.upsert_player_survivor(
    p_survivor_id text,
    p_survivor_name text,
    p_xp int,
    p_max_actions int,
    p_equipped jsonb,
    p_backpack jsonb,
    p_unlocked_skills jsonb
  ) returns void
  language plpgsql security invoker set search_path = public as \[ begin insert into public.player_survivors ( user_id, survivor_id, survivor_name, xp, max_actions, equipped, backpack, unlocked_skills, updated_at ) values ( auth.uid(), p_survivor_id, p_survivor_name, p_xp, p_max_actions, p_equipped, p_backpack, p_unlocked_skills, now() ) on conflict (user_id, survivor_id) do update set survivor_name = excluded.survivor_name, xp = excluded.xp, max_actions = excluded.max_actions, equipped = excluded.equipped, backpack = excluded.backpack, unlocked_skills = excluded.unlocked_skills, updated_at = now(); end; \];

  -- Elimina el progreso de un superviviente (si cae en combate o el jugador reinicia su campaña)
  create or replace function public.delete_player_survivor(
    p_survivor_id text
  ) returns void
  language plpgsql security invoker set search_path = public as \[ begin delete from public.player_survivors where user_id = auth.uid() and survivor_id = p_survivor_id; end; \];

  revoke all on function public.upsert_player_survivor(text, text, int, int, jsonb, jsonb, jsonb) from public;
  grant execute on function public.upsert_player_survivor(text, text, int, int, jsonb, jsonb, jsonb) to authenticated;

  revoke all on function public.delete_player_survivor(text) from public;
  grant execute on function public.delete_player_survivor(text) to authenticated;
  ```
* **Misiones Personalizadas por Usuario (`user_missions`):**
  * Las **misiones predefinidas** del sistema (`is_predefined = true`) permanecen en el código fuente del cliente (garantizando el juego 100% local sin conexión) y se asocian automáticamente como copia base en la base de datos la primera vez que un usuario nuevo inicia sesión.
  * Cada misión en base de datos está vinculada al usuario autenticado (`user_id` y `owner_email`). Los usuarios pueden actualizar únicamente sus propias misiones personalizadas; la sincronización oficial puede actualizar sus filas `is_predefined = true`, pero nunca eliminarlas ni cambiar el indicador `is_predefined`. Las misiones personalizadas (`is_predefined = false`) nunca se sobrescriben durante esa sincronización.
  ```sql
  create table public.user_missions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    owner_email text not null,
    mission_key text not null,
    name text not null,
    description text not null default '',
    is_predefined boolean not null default false,
    survivor_count int not null default 4 check (survivor_count between 2 and 6),
    grid_size int not null default 6,
    mission_data jsonb not null, -- Contiene zones, initialSurvivors, objectives, etc.
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, mission_key)
  );

  alter table public.user_missions enable row level security;

  -- Cada usuario solo lee sus propias misiones
  create policy user_missions_select_own on public.user_missions
    for select to authenticated
    using (user_id = auth.uid());

  -- Solo permite insertar misiones vinculadas al propio usuario
  create policy user_missions_insert_own on public.user_missions
    for insert to authenticated
    with check (user_id = auth.uid());

  -- Solo permite editar misiones propias que NO sean predefinidas
  create policy user_missions_update_custom_own on public.user_missions
    for update to authenticated
    using (user_id = auth.uid() and is_predefined = false)
    with check (user_id = auth.uid() and is_predefined = false);

  -- La sincronización puede actualizar las definiciones oficiales propias
  create policy user_missions_update_predefined_own on public.user_missions
    for update to authenticated
    using (user_id = auth.uid() and is_predefined = true)
    with check (user_id = auth.uid() and is_predefined = true);

  -- Impide convertir una misión personalizada en oficial, o viceversa
  create or replace function public.prevent_user_mission_predefined_flag_change()
  returns trigger
  language plpgsql
  set search_path = 'pg_catalog'
  as $$
  begin
    if old.is_predefined is distinct from new.is_predefined then
      raise exception 'user_mission_predefined_flag_is_immutable';
    end if;
    return new;
  end;
  $$;

  create trigger user_missions_predefined_flag_immutable
    before update of is_predefined on public.user_missions
    for each row execute function public.prevent_user_mission_predefined_flag_change();

  -- Solo permite borrar misiones propias que NO sean predefinidas
  create policy user_missions_delete_custom_own on public.user_missions
    for delete to authenticated
    using (user_id = auth.uid() and is_predefined = false);

  grant select, insert, update, delete on table public.user_missions to authenticated;
  ```
* **Rol de Superusuario (`app_admins`) y Edición de Misiones Oficiales:**
  * Para permitir que un usuario administrador concreto pueda editar las misiones oficiales (`is_predefined = true`) y propagar esos cambios a todos los usuarios, se crea la tabla `public.app_admins` (gestionada desde el SQL Editor de Supabase) y la función auxiliar `public.is_super_admin()`:
  ```sql
  create table public.app_admins (
    user_id uuid primary key references auth.users(id) on delete cascade,
    email text not null unique,
    granted_at timestamptz not null default now()
  );

  alter table public.app_admins enable row level security;

  -- Cada usuario autenticado solo puede consultar si él mismo es superusuario
  create policy app_admins_select_self on public.app_admins
    for select to authenticated
    using (user_id = auth.uid());

  grant select on table public.app_admins to authenticated;

  -- Función segura para comprobar en políticas RLS y RPC si auth.uid() es superusuario
  create or replace function public.is_super_admin()
  returns boolean
  language sql stable security definer set search_path = public as \[select exists ( select 1 from public.app_admins where user_id = auth.uid() );\];

  revoke all on function public.is_super_admin() from public;
  grant execute on function public.is_super_admin() to authenticated;

  -- RPC para que el superusuario guarde una misión oficial y la actualice en todos los usuarios
  create or replace function public.admin_upsert_official_mission(
    p_mission_key text,
    p_name text,
    p_description text,
    p_survivor_count int,
    p_grid_size int,
    p_mission_data jsonb
  ) returns void
  language plpgsql security definer set search_path = public as \[ declare v_admin_email text; begin if not public.is_super_admin() then raise exception 'forbidden_super_admin_only'; end if;      select email into v_admin_email from public.app_admins where user_id = auth.uid();      -- 1. Actualiza la copia oficial en todos los usuarios que ya la tengan update public.user_missions set name = p_name, description = p_description, survivor_count = p_survivor_count, grid_size = p_grid_size, mission_data = p_mission_data, updated_at = now() where mission_key = p_mission_key and is_predefined = true;      -- 2. Asegura que el propio superusuario la tenga creada/actualizada insert into public.user_missions ( user_id, owner_email, mission_key, name, description, is_predefined, survivor_count, grid_size, mission_data, updated_at ) values ( auth.uid(), coalesce(v_admin_email, 'admin@deadsector'), p_mission_key, p_name, p_description, true, p_survivor_count, p_grid_size, p_mission_data, now() ) on conflict (user_id, mission_key) do update set name = excluded.name, description = excluded.description, survivor_count = excluded.survivor_count, grid_size = excluded.grid_size, mission_data = excluded.mission_data, updated_at = now(); end; \];

  revoke all on function public.admin_upsert_official_mission(text, text, text, int, int, jsonb) from public;
  grant execute on function public.admin_upsert_official_mission(text, text, text, int, int, jsonb) to authenticated;

  -- Ejemplo para otorgar permisos de superusuario desde el SQL Editor de Supabase:
  -- insert into public.app_admins (user_id, email)
  -- select id, email from auth.users where email = 'tu-correo@ejemplo.com';

    -- RPC para que el superusuario liste TODAS las partidas (activas y finalizadas)
  create or replace function public.admin_list_all_games()
  returns table (
    game_id uuid,
    room_code text,
    mission_name text,
    current_phase text,
    turn_number int,
    total_survivors int,
    claimed_survivors int,
    host_name text,
    player_names text[],
    created_at timestamptz,
    updated_at timestamptz
  )
  language plpgsql security definer set search_path = public as $$
  begin
    if not public.is_super_admin() then
      raise exception 'forbidden_super_admin_only';
    end if;

    return query
    select
      g.id as game_id,
      g.room_code,
      coalesce(g.state -> 'missionMeta' ->> 'name', 'Misión Táctica') as mission_name,
      coalesce(g.state ->> 'currentPhase', 'PLAYER_PHASE') as current_phase,
      coalesce((g.state ->> 'turnNumber')::int, 1) as turn_number,
      jsonb_array_length(coalesce(g.state -> 'survivors', '[]'::jsonb)) as total_survivors,
      coalesce((
        select sum(coalesce(array_length(gp.controlled_survivor_ids, 1), 0))::int
        from public.game_players gp where gp.game_id = g.id
      ), 0) as claimed_survivors,
      coalesce((
        select gp.player_name from public.game_players gp
        where gp.game_id = g.id and gp.user_id = g.created_by limit 1
      ), 'Anfitrión') as host_name,
      coalesce((
        select array_agg(gp.player_name order by gp.player_name)
        from public.game_players gp where gp.game_id = g.id
      ), '{}'::text[]) as player_names,
      g.created_at,
      g.updated_at
    from public.games g
    order by g.updated_at desc
    limit 100;
  end;
  $$;

  -- RPC para que el superusuario elimine cualquier partida (activa o finalizada)
  create or replace function public.admin_delete_game(p_game_id uuid)
  returns void
  language plpgsql security definer set search_path = public as $$
  begin
    if not public.is_super_admin() then
      raise exception 'forbidden_super_admin_only';
    end if;

    delete from public.games where id = p_game_id;
  end;
  $$;

  revoke all on function public.admin_list_all_games() from public;
  grant execute on function public.admin_list_all_games() to authenticated;

  revoke all on function public.admin_delete_game(uuid) from public;
  grant execute on function public.admin_delete_game(uuid) to authenticated;

  -- RPC para que el superusuario entre a cualquier sala (incluso llena, como espectador/supervisor)
  create or replace function public.admin_join_game(
    p_game_id uuid,
    p_player_name text
  ) returns void
  language plpgsql security definer set search_path = public as $$
  begin
    if not public.is_super_admin() then
      raise exception 'forbidden_super_admin_only';
    end if;

    if not exists (select 1 from public.games where id = p_game_id) then
      raise exception 'game_not_found';
    end if;

    insert into public.game_players (
      game_id, user_id, player_name, controlled_survivor_ids, last_seen_at
    ) values (
      p_game_id, auth.uid(), coalesce(nullif(trim(p_player_name), ''), 'Admin'), '{}'::text[], now()
    )
    on conflict (game_id, user_id) do update
      set player_name = excluded.player_name,
          last_seen_at = now();
  end;
  $$;

  revoke all on function public.admin_join_game(uuid, text) from public;
  grant execute on function public.admin_join_game(uuid, text) to authenticated;

  ```
* **Catálogo Global de Supervivientes Editables (`survivor_catalog`):**
  * Todos los usuarios autenticados leen el catálogo global desde `public.survivor_catalog` (si no hay conexión o la tabla está vacía, la app usa automáticamente el catálogo local `SURVIVOR_CATALOG` estático como respaldo offline).
  * Únicamente los usuarios registrados en `public.app_admins` (`is_super_admin() = true`) pueden crear, editar, clonar o eliminar supervivientes en `survivor_catalog`.
  ```sql
  create table public.survivor_catalog (
    id text primary key, -- ej. 'alex', 'cazavampiros', 'custom_survivor_1'
    name text not null,
    role_title text not null default 'Superviviente',
    story text not null default '',
    pack_id text not null default 'STANDARD', -- ej. 'STANDARD', 'HALLOWEEN' o lote personalizado
    max_hp int not null default 3 check (max_hp between 1 and 6),
    avatar_image text, -- Data URL comprimido (WebP/JPEG < 80 KB) para ficha del tablero y tarjeta
    starting_weapon_id text,
    passive_traits jsonb not null default '[]'::jsonb,
    skill_tree jsonb not null, -- Objeto SurvivorSkillTree { BLUE, YELLOW, ORANGE, RED }
    is_built_in boolean not null default false,
    updated_by uuid references auth.users(id),
    updated_at timestamptz not null default now()
  );

  alter table public.survivor_catalog enable row level security;

  -- Todos los usuarios autenticados pueden leer el catálogo global de supervivientes
  create policy survivor_catalog_select_authenticated on public.survivor_catalog
    for select to authenticated
    using (true);

  -- Solo el superusuario puede insertar, actualizar o eliminar supervivientes
  create policy survivor_catalog_admin_insert on public.survivor_catalog
    for insert to authenticated
    with check (public.is_super_admin());

  create policy survivor_catalog_admin_update on public.survivor_catalog
    for update to authenticated
    using (public.is_super_admin())
    with check (public.is_super_admin());

  create policy survivor_catalog_admin_delete on public.survivor_catalog
    for delete to authenticated
    using (public.is_super_admin() and is_built_in = false);

  grant select, insert, update, delete on table public.survivor_catalog to authenticated;
  ```
* **Catálogo Global de Enemigos Editables (`zombie_catalog`):**
  * Todos los usuarios autenticados leen el catálogo global desde `public.zombie_catalog` (si no hay conexión o la tabla está vacía, la app utiliza automáticamente el catálogo local `ZOMBIE_CATALOG` estático como respaldo offline).
  * Únicamente los usuarios registrados en `public.app_admins` (`is_super_admin() = true`) pueden crear, editar, clonar o eliminar variantes de enemigos en `zombie_catalog`.
  ```sql
  create table public.zombie_catalog (
    id text primary key, -- ej. 'WALKER', 'TOXIC_WALKER', 'ZOMBIE_DOG', 'MURDER_CROWS'
    base_type text not null check (base_type in ('WALKER', 'RUNNER', 'FATTY', 'ABOMINATION')),
    name text not null,
    description text not null default '',
    max_hp int not null default 1 check (max_hp between 1 and 10),
    actions_per_turn int not null default 1 check (actions_per_turn between 1 and 4),
    min_damage_required int not null default 1 check (min_damage_required between 1 and 5),
    xp_reward int not null default 1 check (xp_reward between 0 and 20),
    spawn_weight int not null default 10 check (spawn_weight between 0 and 100),
    special_abilities jsonb not null default '[]'::jsonb, -- Array de ZombieAbilityId
    avatar_image text, -- Icono/retrato comprimido (WebP/JPEG < 60 KB)
    badge_color text not null default '#ef4444',
    is_built_in boolean not null default false,
    updated_by uuid references auth.users(id),
    updated_at timestamptz not null default now()
  );

  alter table public.zombie_catalog enable row level security;

  -- Todos los usuarios autenticados pueden leer el catálogo global de enemigos
  create policy zombie_catalog_select_authenticated on public.zombie_catalog
    for select to authenticated
    using (true);

  -- Solo el superusuario puede insertar, actualizar o eliminar enemigos
  create policy zombie_catalog_admin_insert on public.zombie_catalog
    for insert to authenticated
    with check (public.is_super_admin());

  create policy zombie_catalog_admin_update on public.zombie_catalog
    for update to authenticated
    using (public.is_super_admin())
    with check (public.is_super_admin());

  create policy zombie_catalog_admin_delete on public.zombie_catalog
    for delete to authenticated
    using (public.is_super_admin() and is_built_in = false);

  grant select, insert, update, delete on table public.zombie_catalog to authenticated;
  ```

  3. **SQL de la RPC de borrado seguro (añadir en Supabase):**
     ```sql
     create or replace function public.record_match_history(
        p_game_id uuid,
        p_mission_name text,
        p_outcome text,
        p_turns_played int,
        p_total_zombies_killed int,
        p_mvp_survivor_name text,
        p_summary jsonb
      ) returns void
      language plpgsql security invoker set search_path = public as $$
      declare
        v_room_code text;
      begin
        select g.room_code into v_room_code
        from public.games g
        where g.id = p_game_id
          and exists (
            select 1 from public.game_players gp
            where gp.game_id = g.id and gp.user_id = auth.uid()
          );

        if v_room_code is null then
          raise exception 'forbidden_or_not_found';
        end if;

        insert into public.match_history (
          game_id, room_code, mission_name, outcome, turns_played,
          total_zombies_killed, mvp_survivor_name, summary, recorded_by
        ) values (
          p_game_id, v_room_code, p_mission_name, p_outcome, p_turns_played,
          p_total_zombies_killed, p_mvp_survivor_name, p_summary, auth.uid()
        )
        on conflict (game_id) do nothing;
      end;
      $$;

      revoke all on function public.record_match_history(uuid, text, text, int, int, text, jsonb) from public;
      grant execute on function public.record_match_history(uuid, text, text, int, int, text, jsonb) to authenticated;

      create or replace function public.delete_finished_game(
        p_game_id uuid
      ) returns void
      language plpgsql security invoker set search_path = public as $$
      begin
        delete from public.games g
        where g.id = p_game_id
          and (g.state ->> 'currentPhase') in ('VICTORY', 'DEFEAT')
          and exists (
            select 1 from public.game_players gp
            where gp.game_id = g.id and gp.user_id = auth.uid()
          );
      end;
      $$;

      revoke all on function public.delete_finished_game(uuid) from public;
      grant execute on function public.delete_finished_game(uuid) to authenticated;

     ```
  * **Explorador de Salas Públicas con Plazas Libres (`list_open_games`):**
  * Para que cualquier usuario autenticado pueda descubrir partidas activas que aún tengan supervivientes sin reclamar sin relajar el RLS de `public.games`, se expone la RPC `list_open_games()` (`SECURITY DEFINER`), que devuelve exclusivamente salas activas (`currentPhase` en `'PLAYER_PHASE'` o `'ZOMBIE_PHASE'`) donde el número de supervivientes reclamados sea menor que el total de supervivientes de la misión:
  ```sql
  create or replace function public.list_open_games()
  returns table (
    game_id uuid,
    room_code text,
    mission_name text,
    turn_number int,
    total_survivors int,
    claimed_survivors int,
    available_slots int,
    host_name text,
    updated_at timestamptz
  )
  language plpgsql security definer set search_path = public as \[ begin if auth.uid() is null then raise exception 'not_authenticated'; end if;      return query select g.id as game_id, g.room_code, coalesce(g.state -> 'missionMeta' ->> 'name', 'Misión Táctica') as mission_name, coalesce((g.state ->> 'turnNumber')::int, 1) as turn_number, jsonb_array_length(coalesce(g.state -> 'survivors', '[]'::jsonb)) as total_survivors, coalesce(( select sum(coalesce(array_length(gp.controlled_survivor_ids, 1), 0))::int from public.game_players gp where gp.game_id = g.id ), 0) as claimed_survivors, ( jsonb_array_length(coalesce(g.state -> 'survivors', '[]'::jsonb)) - coalesce(( select sum(coalesce(array_length(gp.controlled_survivor_ids, 1), 0))::int from public.game_players gp where gp.game_id = g.id ), 0) )::int as available_slots, coalesce(( select gp.player_name from public.game_players gp where gp.game_id = g.id and gp.user_id = g.created_by limit 1 ), 'Anfitrión') as host_name, g.updated_at from public.games g where coalesce(g.state ->> 'currentPhase', 'PLAYER_PHASE') in ('PLAYER_PHASE', 'ZOMBIE_PHASE') and ( jsonb_array_length(coalesce(g.state -> 'survivors', '[]'::jsonb)) - coalesce(( select sum(coalesce(array_length(gp.controlled_survivor_ids, 1), 0))::int from public.game_players gp where gp.game_id = g.id ), 0) ) > 0 order by g.updated_at desc limit 20; end; \];

  revoke all on function public.list_open_games() from public;
  grant execute on function public.list_open_games() to authenticated;
  ```

  * **Selección Restringida al Unirse a una Partida ya Iniciada:**
  * Cuando un jugador entra en una sala cuya partida ya ha comenzado (`state.survivors.length > 0` y la sala ya pasó la fase de configuración inicial), el selector de supervivientes del Lobby **renderiza exclusivamente los supervivientes presentes en `state.survivors`**, ocultando por completo el resto del catálogo (`SurvivorCatalogService`) y desactivando/ocultando las pestañas de lotes (`STANDARD`, `HALLOWEEN`, etc.).
  * Dentro de esa lista cerrada, cada tarjeta refleja su estado real en `game_players`:
    * **Disponible (sin dueño):** Permite pulsar **Reclamar**.
    * **Controlado por otro jugador activo:** Se muestra como ocupado con el nombre del jugador propietario (bloqueado para reclamar).
    * **Controlado por un jugador inactivo (`> 60s`):** Muestra el aviso de desconexión y el botón **Tomar Control** (`takeover_inactive_survivor`).
  * No se permite añadir nuevos personajes del catálogo ni superar la plantilla fijada en `state.survivors`.

---

## 4. Modelos de Datos Base (TypeScript)
Copilot debe usar estas interfaces como base estricta:

```typescript
export type DangerLevel = 'BLUE' | 'YELLOW' | 'ORANGE' | 'RED';
export type ZombieType = 'WALKER' | 'RUNNER' | 'FATTY' | 'ABOMINATION';
export type ZoneType = 'STREET' | 'BUILDING' | 'EXIT' | 'VOID';

export type WeaponCategory = 'MELEE' | 'RANGED' | 'CONSUMABLE' | 'UTILITY';
export type AmmoType = 'BULLETS' | 'SHELLS' | 'NONE';

export interface Weapon {
  id: string;
  name: string;
  category?: WeaponCategory;
  handsRequired: 1 | 2;           // 1 = arma de una mano, 2 = ocupa ambas ranuras de mano
  range: [number, number]; // [min, max] ej. [0, 0] melee, [1, 3] rifle
  dice: number;
  accuracy: number;        // Valor mínimo en d6 (ej. 4 significa 4+)
  damage: number;
  isNoisy: boolean;
  canOpenDoors: boolean;
  isPimpWeapon?: boolean;         // true para armas del mazo Macarra (Cajas de Arma Macarra)
  dualWieldable?: boolean;        // Permite llevar dos iguales en ambas manos
  ignoreTargetPriority?: boolean; // Rifle de Francotirador / Pa's Gun (elige blanco a distancia)
  isConsumable?: boolean;         // Molotov, Comida, Agua, Arroz
  isMolotov?: boolean;            // Elimina todo en la zona objetivo (incl. Abominación)
  xpOnConsume?: number;           // +3 XP para Agua / Comida / Arroz
  ammoType?: AmmoType;            // Para sinergia con Munición Abundante / Cartuchos
  utilityEffect?: 'EXTRA_SEARCH_CARD' | 'REROLL_BULLETS' | 'REROLL_SHELLS' | 'COMBINE_GASOLINE' | 'COMBINE_BOTTLE';
}

export interface AdminGameSummary {
  game_id: string;
  room_code: string;
  mission_name: string;
  current_phase: 'PLAYER_PHASE' | 'ZOMBIE_PHASE' | 'VICTORY' | 'DEFEAT';
  turn_number: number;
  total_survivors: number;
  claimed_survivors: number;
  host_name: string;
  player_names: string[];
  created_at: string;
  updated_at: string;
}

export interface OpenGameSummary {
  game_id: string;
  room_code: string;
  mission_name: string;
  turn_number: number;
  total_survivors: number;
  claimed_survivors: number;
  available_slots: number;
  host_name: string;
  updated_at: string;
}

export type SurvivorPackId = 'STANDARD' | 'HALLOWEEN';

export type SkillId =
  | 'START_WITH_WEAPON'
  | 'FREE_SEARCH'
  | 'PLUS_ONE_ACTION'
  | 'PLUS_ONE_DICE'
  | 'PLUS_ONE_TO_HIT'
  | 'PLUS_ONE_DAMAGE'
  | 'FREE_COMBAT_ACTION'
  | 'FREE_MELEE_ACTION'
  | 'FREE_RANGED_ACTION'
  | 'FREE_MOVE_ACTION'
  | 'SPRINT'
  | 'LUCKY_REROLL'
  // Habilidades Lote Halloween:
  | 'HALLOWEEN_HUNTER'
  | 'SLAYER_MELEE_ABOM'
  | 'FINAL_TWIST'
  | 'SHOVE'
  | 'SUPER_STRENGTH'
  | 'CHARGE'
  | 'IS_THAT_ALL_YOU_VE_GOT'
  | 'BAT_FORM'
  | 'REGENERATION'
  | 'LOW_PROFILE'
  | 'TAUNT'
  | 'NOISE_MASTER'
  | 'SLIPPERY'
  | 'BLOODLUST_MELEE'
  | 'TOTALLY_BAKED'
  | 'HOARD'
  | 'POINT_BLANK'
  // Nuevas habilidades Lote Halloween (6–9):
  | 'NOT_UP_THE_STAIRS'
  | 'SMELL_MY_FINGER'
  | 'SNIPER'
  | 'HIT_AND_RUN'
  | 'HIDE_AND_SEEK'
  | 'TOUGH'
  | 'INTO_THE_BEYOND'
  | 'MEDIC'
  | 'BORN_LEADER'
  | 'LIFESAVER';

export interface SurvivorTurnBonuses {
  freeSearchUsed: boolean;
  freeCombatUsed: boolean;
  freeMeleeUsed: boolean;
  freeRangedUsed: boolean;
  freeMoveUsed: boolean;
}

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
  maxActions: number; // Base 3, sube a 4 en Amarillo (y 5 si elige +1 Acción adicional)
  zoneId: string;
  equipped: [Weapon | null, Weapon | null];
  backpack: (Weapon | null)[];
  hasSearchedThisTurn: boolean;
  turnBonuses: SurvivorTurnBonuses; // Se reinicia al inicio de cada Fase de Jugadores
  skillTree: SurvivorSkillTree;
  unlockedSkills: Skill[];
  pendingLevelUpTier: DangerLevel | null;
  stats: SurvivorMatchStats;
  hasEndedTurn?: boolean; // true cuando el superviviente ha finalizado su turno en la ronda actual
  packId?: SurvivorPackId;
  passiveTraits?: Skill[];           // Rasgos permanentes como HALLOWEEN_HUNTER o BAT_FORM
  finalTwistUsedThisMatch?: boolean; // Controla uso 1/partida de Giro Final
  finalTwistShieldActive?: boolean;  // true mientras dura la inmunidad en Fase de Zombis
  forcedFirstActionSearch?: boolean; // true cuando El Zampabollos saca 1 en Fumado Perdido
  freeNoiseActionsLeft?: number;     // 3 por turno para Charlatán del Cine
  notUpTheStairsSaveUsed?: boolean; // 1/partida salva a Reina del Grito con 1 PV
  smellMyFingerUsed?: boolean;      // 1/partida de Agente «Especial»
  isHidden?: boolean;               // true cuando La Novia usa Al escondite (se limpia al hacer cualquier acción)
  isGhost?: boolean;                // true cuando La Médium cae y pasa a forma Fantasma
  ghostGrantedActionUsed?: boolean; // 1/turno del Fantasma para dar +1 acción a un aliado
  roleTitle?: string;                // ej. "Exploradora Ágil", "Cazadora Nocturna"
  story?: string;                    // Historia/biografía editable del superviviente
  avatarImage?: string;              // Imagen/retrato comprimido (Data URL) mostrado en tarjeta y ficha del tablero
  packId?: SurvivorPackId | string;  // Pestaña/lote al que pertenece ('STANDARD', 'HALLOWEEN', etc.)
  passiveTraits?: Skill[];
}

export interface SurvivorMatchStats {
  zombiesKilled: number;
  walkersKilled: number;
  runnersKilled: number;
  fattiesKilled: number;
  abominationsKilled: number;
  xpEarned: number;
  turnsSurvived: number;
  damageTaken: number;
}

export type VehicleType = 'POLICE_CAR' | 'PIMP_MOBILE';

export interface Vehicle {
  id: string;
  type: VehicleType;
  name: string;                    // ej. "Coche de Policía" o "Deportivo Macarra"
  zoneId: string;                  // Zona STREET actual del vehículo
  driverSurvivorId: string | null; // Superviviente al volante
  passengerSurvivorIds: string[];  // Hasta 3 pasajeros adicionales
  hasBeenSearched?: boolean;       // Usado en PIMP_MOBILE para indicar si ya entregó su arma macarra
}



export interface MatchHistorySurvivorSummary {
  survivorId: string;
  survivorName: string;
  controlledByPlayerName: string;
  survived: boolean;
  dangerLevel: DangerLevel;
  stats: SurvivorMatchStats;
}

export interface MatchHistoryRecord {
  id: string;
  game_id: string;
  room_code: string;
  mission_name: string;
  outcome: 'VICTORY' | 'DEFEAT';
  turns_played: number;
  total_zombies_killed: number;
  mvp_survivor_name: string;
  summary: MatchHistorySurvivorSummary[];
  completed_at: string;
}

export type AchievementId =
  | 'FIRST_VICTORY'
  | 'ZOMBIE_SLAYER_100'
  | 'ABOMINATION_HUNTER'
  | 'UNTOUCHABLE_SURVIVOR'
  | 'TEAM_MVP_3'
  | 'VETERAN_10';

export interface AchievementBadge {
  id: AchievementId;
  name: string;
  description: string;
  icon: string;
}

export const ACHIEVEMENT_CATALOG: AchievementBadge[] = [
  { id: 'FIRST_VICTORY', name: 'Primera Extracción', description: 'Completa con éxito tu primera misión.', icon: '🚁' },
  { id: 'ZOMBIE_SLAYER_100', name: 'Exterminador', description: 'Elimina 100 o más zombis acumulados.', icon: '💀' },
  { id: 'ABOMINATION_HUNTER', name: 'Cazador de Abominaciones', description: 'Abate al menos una Abominación.', icon: '👹' },
  { id: 'UNTOUCHABLE_SURVIVOR', name: 'Superviviente Intocable', description: 'Gana una misión completa sin recibir ningún punto de daño.', icon: '🛡️' },
  { id: 'TEAM_MVP_3', name: 'Leyenda del Sector', description: 'Sé elegido MVP del equipo en 3 o más partidas.', icon: '🏆' },
  { id: 'VETERAN_10', name: 'Veterano de Guerra', description: 'Participa en 10 o más misiones.', icon: '🎖️' }
];

export interface PlayerLeaderboardEntry {
  playerName: string;
  matchesPlayed: number;
  victories: number;
  defeats: number;
  winRate: number;
  totalZombiesKilled: number;
  abominationsKilled: number;
  totalXpEarned: number;
  mvpCount: number;
  untouchableVictories: number;
  unlockedAchievements: AchievementBadge[];
}

export interface InitialZombiePlacement {
  zoneId: string;
  catalogId: string; // ID de variante en ZombieCatalogService (ej. 'ABOMINATION', 'ZOMBIE_DOG', 'TOXIC_WALKER')
  count: number;     // Cantidad de unidades de esa variante en esa casilla (ej. 1 a 6)
}

export interface MissionDefinition {
  id: string;
  missionKey: string;
  name: string;
  description: string; // Resumen corto
  story?: string;      // Historia narrativa completa / briefing táctico de la misión
  isPredefined: boolean;
  ownerEmail?: string;
  survivorCount: number;
  gridSize: number;
  boardBackgroundImage?: string;
  victoryRules?: MissionVictoryRules;
  zones: Zone[];
  initialSurvivors: Survivor[];
  updatedAt?: string;
  exitStartsLocked?: boolean;
  notes?: MissionNote[];
  initialVehicles?: Vehicle[];
  allowedEnemyIds?: string[]; // IDs de variantes de ZombieCatalogService permitidas en esta misión (vacío/undefined = todas las variantes con spawnWeight > 0)
  initialZombies?: InitialZombiePlacement[]; // Enemigos precolocados en casillas desde el inicio de la partida
}

export interface Zombie {
  id: string;
  type: ZombieType;
  catalogId?: string;              // Enlaza con la variante exacta en ZombieCatalogService (ej. 'ZOMBIE_DOG')
  zoneId: string;
  hp: number;
  isGameMaster?: boolean;
  linkedTrapId?: string;
  uniqueBossId?: string;   // Identificador único de jefe reincidente (ej. 'killer_abomination')
  bossDisplayName?: string;
  stunnedTurnsRemaining?: number;   // Aturdimiento individual (ej. Abominación aturdida por ¡Huele mi dedo!)
}

export type ZombieAbilityId =
  | 'TOXIC_SPLASH'          // Caminante Tóxico: inflige 1 herida al atacante al morir cuerpo a cuerpo
  | 'RANGED_IMMUNE'         // Caminante Descarnado: inmune a ataques a distancia (maxRange >= 1)
  | 'ARMORED_RANGED'        // Caminante Blindado: ignora impactos a distancia de Daño 1
  | 'IGNORE_WALLS_MOVEMENT' // Cuervos Zombi: mueven ignorando muros y puertas cerradas
  | 'LOW_TARGET_PRIORITY'   // Se sitúa después de Corredores en prioridad de blancos a distancia
  | 'REGENERATE_ROUND_END'  // Recupera 1 PV al final de la Fase de Zombis si sigue vivo
  | 'MOLOTOV_RESISTANT';    // Sobrevive al Cóctel Molotov recibiendo solo 2 puntos de daño

// Añadir debajo de la interfaz Zombie en la Sección 4:
export interface ZombieStats {
  id?: string;                     // ID único de variante (ej. 'WALKER', 'TOXIC_WALKER', 'ZOMBIE_DOG', 'ZOMBIE_CROWS')
  type: ZombieType;                // Arquetipo base ('WALKER' | 'RUNNER' | 'FATTY' | 'ABOMINATION')
  name: string;
  maxHp: number;
  actionsPerTurn: number;
  minDamageRequired: number;
  xpReward: number;
  description: string;
  spawnWeight?: number;            // Peso relativo de aparición (0 = solo manual/evento, 10 = estándar)
  specialAbilities?: ZombieAbilityId[];
  avatarImage?: string;            // Retrato/icono personalizado comprimido
  badgeColor?: string;             // Color distintivo del badge en el tablero
  isBuiltIn?: boolean;
}

export const ZOMBIE_CATALOG: Record<ZombieType, ZombieStats> = {
  WALKER: { type: 'WALKER', name: 'Caminante', maxHp: 1, actionsPerTurn: 1, minDamageRequired: 1, xpReward: 1, description: 'Zombi estándar lento.' },
  RUNNER: { type: 'RUNNER', name: 'Corredor', maxHp: 1, actionsPerTurn: 2, minDamageRequired: 1, xpReward: 1, description: 'Se activa dos veces por turno.' },
  FATTY: { type: 'FATTY', name: 'Gordo', maxHp: 2, actionsPerTurn: 1, minDamageRequired: 2, xpReward: 1, description: 'Requiere armas de daño 2 o superior.' },
  ABOMINATION: { type: 'ABOMINATION', name: 'Abominación', maxHp: 3, actionsPerTurn: 1, minDamageRequired: 3, xpReward: 5, description: 'Monstruo imparable. Requiere daño 3 o Molotov.' }
};

export type TacticalColor = 'RED' | 'BLUE' | 'GREEN';

export type NoteTriggerType =
  | 'ON_ZONE_INTERACT'
  | 'ON_ALL_OBJECTIVES_COLLECTED'
  | 'ON_COLOR_UNLOCKED'
  | 'ON_STATION_WITH_ZOMBIE'; // Se dispara al instante cuando una estación activa (ej. TV) comparte zona con un zombi

export type NoteEffectType =
  | 'UNLOCK_EXIT'
  | 'UNLOCK_COLOR_BLUE'
  | 'UNLOCK_COLOR_GREEN'
  | 'SPAWN_ABOMINATION'
  | 'SPAWN_HORDE'
  | 'CLOSE_ALL_DOORS'
  | 'SPAWN_GAME_MASTER'
  | 'WIN_ON_GAME_MASTER_KILLED'
  | 'TRIGGER_TRAP'
  | 'START_COUNTDOWN_DIE'     // Inicia contador de turnos (1..6, derrota al pasar de 6)
  | 'SPAWN_UNIQUE_BOSS_OR_ACTIVATE'; // Genera jefe único en Spawn #1 o le da 1 activación extra si ya existe


export type TrapMechanismType =
  | 'DISCARD_OR_WOUND'      // Carta #08: descartar N cartas o recibir 1 herida por cada faltante
  | 'ALLY_ACTIONS_RESCUE'   // Carta #01: víctima sin acciones; aliados gastan N acciones para liberar
  | 'SELF_ROLL_LOCKS'       // Carta #04: sin movimiento hasta sacar N éxitos (4+) en 1d6
  | 'ZONE_ACTIONS_RISK'     // Carta #06: gastar N acciones; cada acción tira 1d6 (1 = 1 herida)
  | 'ZONE_ROLL_KEY_RISK'    // Carta #07: aliados en zona tiran 1d6 (5+ = resuelto, 1 = 1 herida)
  | 'KILL_LINKED_FATTY';    // Carta #05: genera 1 Gordo; al matarlo se resuelve la trampa

export interface NoteTrapConfig {
  mechanism: TrapMechanismType;
  targetCount: number;        // ej. 4 cartas (#08), 4 acciones (#01), 3 cerrojos (#04), 3 acciones (#06)
  successRollMin?: number;    // ej. 4 para 4+ (#04), 5 para 5+ (#07)
  woundOnRollOne?: boolean;   // true para #06 y #07 (sacar 1 inflige 1 herida)
  blocksMovement?: boolean;   // true para #04 y #01
  blocksAllActions?: boolean; // true para #01
}

export interface ActiveTrapChallenge {
  id: string;
  noteId: string;
  title: string;
  description: string;
  zoneId: string;
  victimSurvivorId: string;
  config: NoteTrapConfig;
  progress: number;           // Acciones gastadas o cerrojos abiertos actuales
  linkedZombieId?: string;    // ID del Gordo en #05
  isSolved: boolean;
}  

export interface MissionNote {
  id: string;
  noteNumber: number;          // 1, 2, 3...
  title: string;               // ej. "NOTA #1"
  storyText: string;           // Texto narrativo que aparece en el modal al activarse
  noteImage?: string;          // Imagen opcional subida desde local (Data URL comprimido WebP/JPEG)
  triggerType: NoteTriggerType;
  targetZoneId?: string;       // Casilla donde aparece el icono NOTE (si triggerType === 'ON_ZONE_INTERACT')
  effects: NoteEffectType[];   // Efectos mecánicos al leerla (ej. ['UNLOCK_EXIT'])
  isTriggered?: boolean;       // true una vez leída en partida
  trapConfig?: NoteTrapConfig;
}

export interface ObjectiveChoiceOption {
  label: string;               // ej. "Conservar la Cinta VHS" o "Destruirla (Aturde al Jefe 3 turnos)"
  actionType: 'KEEP_KEY_ITEM' | 'STUN_BOSS_3_TURNS' | 'UNLOCK_EXIT';
}

export interface ZoneObjectiveConfig {
  label: string;
  icon?: string;
  color: TacticalColor;
  xpReward: number;
  rewardWeaponId?: string;
  countsTowardVictory: boolean;
  emitsNoiseEachTurn?: boolean;
  // Propiedades de ruido remoto y jefe único (Cartas #08 y #05):
  remoteNoiseTokensToPlace?: number;      // ej. 5 (permite poner 5 fichas de ruido en cualquier zona)
  spawnsUniqueBossId?: string;            // ej. 'killer_abomination' (crea en Spawn #1 o activa si ya existe)
  spawnsUniqueBossName?: string;          // ej. 'La Abominación Asesina'
  // Propiedades para escenarios narrativos tipo The Ring:
  grantsKeyItemId?: string;
  grantsKeyItemName?: string;
  isFixedStation?: boolean;
  requiredKeyItemIdToActivate?: string;
  triggersNoteNumberOnZombie?: number;
  choices?: [ObjectiveChoiceOption, ObjectiveChoiceOption];
}

export interface DroppedKeyItem {
  itemId: string;
  itemName: string;
  zoneId: string;
}

export interface MissionVictoryRules {
  collectAllObjectives: boolean;
  activateAllSwitches?: boolean;
  requireAllSurvivorsAtExit: boolean;
  allowPartialExitVictory?: boolean;
  evaluateExitAtEndOfPlayerPhase?: boolean; // Evalúa victoria en EXIT al finalizar la Fase de Jugadores
  randomizeBlueAndGreenObjectives?: boolean;
}

export interface Zone {
  id: string;
  x: number;
  y: number;
  type: ZoneType;
  roomGroupId?: string;
  noiseTokens: number;
  hasObjective: boolean;
  objectiveConfig?: ZoneObjectiveConfig; // Configuración detallada del objetivo en esta casilla
  isSpawnZone: boolean;
  spawnOrder?: number;
  spawnColor?: TacticalColor;
  switchColor?: 'BLUE' | 'GREEN';
  switchActivated?: boolean;
  hasSearchChest?: boolean;
  isChestSearched?: boolean;
  isRevealed?: boolean;
  hasSpawned?: boolean;
  connections: {
    targetZoneId: string;
    hasDoor: boolean;
    isDoorOpen: boolean;
    doorColor?: TacticalColor;
  }[];
  noteNumber?: number; // Muestra el icono gráfico NOTE #N en el tablero
}

export interface GameSnapshot {
  survivors: Survivor[];
  zombies: Zombie[];
  zones: Zone[];
  equipmentDeck: Weapon[];
  combatLog: string[];
  actionDescription: string;
  boardBackgroundImage?: string;
  missionMeta?: {
    name: string;
    description: string;
    story?: string;
    survivorCount: number;
    victoryRules?: MissionVictoryRules;
  };
  unlockedColors: {
    BLUE: boolean;
    GREEN: boolean;
  };
  equipmentDeck: Weapon[];
  discardPile?: Weapon[];
  isExitUnlocked: boolean;
  notes: MissionNote[];
  activeNoteModal: MissionNote | null; // Nota recién activada pendiente de leer/cerrar por los jugadores
  vehicles: Vehicle[];
  activeTraps: ActiveTrapChallenge[];
  survivorKeyItems: Record<string, string[]>; // survivorId -> array de keyItemIds que porta
  droppedKeyItems: DroppedKeyItem[];          // Objetos clave caídos en el suelo si muere su portador
  activeStations: Record<string, boolean>;    // zoneId -> true si la estación (ej. TV) está reproduciendo
  bossStunnedTurns: number;                   // Turnos restantes de aturdimiento del Jefe/Abominación
  countdownTurnRemaining: number | null;      // Contador activo (ej. 7 turnos) tras START_COUNTDOWN_DIE
  pendingRemoteNoiseAmount: number | null; // > 0 mientras el jugador elige casilla para colocar ruido remoto
  missionMeta?: {
    name: string;
    description: string;
    story?: string;
    survivorCount: number;
    victoryRules?: MissionVictoryRules;
    allowedEnemyIds?: string[]; // Se sincroniza con todos los jugadores de la sala
  };
}

export interface PlayerAssignment {
  playerId: string;
  playerName: string;
  controlledSurvivorIds: string[];
  lastSeenAt: string;
}

export interface SavedSurvivorProfile {
  survivorId: string;
  survivorName: string;
  xp: number;
  maxActions: number;
  equipped: [Weapon | null, Weapon | null];
  backpack: (Weapon | null)[];
  unlockedSkills: Skill[];
  updatedAt: string;
}

export interface PersistedGameState extends GameSnapshot {
  currentPhase: 'PLAYER_PHASE' | 'ZOMBIE_PHASE' | 'VICTORY' | 'DEFEAT';
  turnNumber: number;
  activeSurvivorId: string;
  turnOrder?: string[]; // Array ordenado de survivorIds para la secuencia de activación
  defeatReason?: string;
}

export interface PendingDamageAssignment {
  zoneId: string;
  totalDamage: number;
  sourceDescription: string; // ej. "Ataque de 2 Caminantes en Zona B2"
  eligibleSurvivorIds: string[];
  allocations: Record<string, number>; // survivorId -> heridas asignadas
}

export interface SupabaseGameRow {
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
* **Escalado Dinámico por Ocupación de Casilla (`BoardComponent`):** Si `survivorsInZone.length >= 2`, aplicar una escala compacta a las fichas de los supervivientes de esa zona (ej. reduciendo dimensiones, fuente e icono un ~25-35%, y usando iniciales o nombre abreviado si hay 3-4 juntos) para mantener la legibilidad completa de todos los actores en la celda.
* **Iconografía Gráfica del Tablero y Cofres (`BoardComponent`, `GameStateService` y `AiDirectorService`):**
    * Renderizar mediante iconos/SVGs limpios las **puertas abiertas/cerradas** en las aristas de las casillas (manteniendo visibles las puertas exteriores por encima de la niebla de guerra), las **zonas de aparición numeradas (`spawnOrder`)**, la **zona de salida (`EXIT`)**, los **objetivos (`hasObjective`)** y los **cofres cerrados/abiertos (`hasSearchChest` / `isChestSearched`)**.
    * Actualizar `AiDirectorService` para procesar los `SPAWN_ZONE` ordenados ascendentemente por `spawnOrder`.
    * Actualizar `GameStateService.search()` según las reglas oficiales de Zombicide 2.ª Edición: permitir buscar en **cualquier casilla `BUILDING` sin zombis** (sin exigir `hasSearchChest`), bloqueando únicamente si `survivor.hasSearchedThisTurn === true` o si hay zombis en la zona lógica; reservar los cofres (`hasSearchChest && !isChestSearched`) como **Cajas de Arma Macarra** activables mediante la acción de interactuar/abrir caja sin consumir `hasSearchedThisTurn`.
    * **Generador de Misiones Aleatorias (`MissionGeneratorService` y `LobbyComponent`):** Implementar un generador de misiones parametrizable (tamaño **`3×3`, `6×6`, `8×8` o `9×9`**, dificultad/cantidad de spawns `2-6`, número de objetivos `1-6` y número de supervivientes `2-6`) que coloque automáticamente edificios con puertas perimetrales/interiores, cofres cerrados, zonas de aparición numeradas y salida. Añadir en el selector de **Misión** del Lobby la opción **"🎲 Misión Aleatoria (Generada)"** para crear partidas infinitas.
* **Zoom Real de Tablero y Scroll Bidireccional (`BoardComponent`):**
  * El contenedor de scroll (`.board-viewport`) debe tener `display: flex; overflow: auto; width: 100%; height: 100%;` **sin `justify-content: center` ni `align-items: center`** (para no recortar los bordes izquierdo y superior al hacer zoom).
  * El tablero interior (`.board-grid`) debe usar `margin: auto; width: max-content; height: max-content;` y calcular el tamaño en píxeles de cada celda multiplicando una base (ej. `96px`) por el factor de zoom actual (`--cell-size: calc(96px * var(--board-zoom, 1))`), aplicando `grid-template-columns: repeat(var(--grid-size), var(--cell-size))` y `grid-template-rows: repeat(var(--grid-size), var(--cell-size))`.
  * De esta forma, al pulsar **Zoom +** o **Zoom -**, crece o se reduce el tamaño físico completo del tablero (incluyendo la imagen de fondo `boardBackgroundImage`, las casillas, puertas, zombis y supervivientes) y los scrollbars horizontal y vertical permiten desplazarse libremente por las 4 esquinas.
  * **Control de Opacidad de Casillas en Partida (`BoardComponent`):** Añadir en la barra de controles del tablero (junto a los botones de Zoom `+` / `-`, visible especialmente cuando exista `boardBackgroundImage` o de forma permanente) un slider compacto **"Opacidad Mapa"** (`0.05` a `0.90`, paso `0.05`) vinculado a la variable CSS `--cell-bg-opacity` y guardado en `localStorage` (`dead_sector_board_cell_opacity`), modificando únicamente la transparencia del fondo (`rgba(...)`) de las casillas reveladas y nunca la de los personajes, iconos o niebla de guerra.


### Fase 3: Sistema de Combate y Búsqueda
* **Objetivo:** Implementar `CombatService` y el mazo de cartas de equipo.
* **Mecánica:**
  * Botón de ataque que lanza `N` dados de 6 caras (`Math.floor(Math.random() * 6) + 1`).
  * Aplicar prioridad de objetivos en combate a distancia (en Zombicide, los disparos impactan primero a otros supervivientes en la zona, luego Caminantes, Gordos, Corredores y Abominación).
  * Implementar acción "Buscar" en edificios para obtener armas del mazo.

### Fase 4: Inteligencia Artificial de Zombis y Spawn
* **Objetivo:** Implementar `AiDirectorService` para ejecutar la Fase de Zombis automáticamente con animaciones/retardos (`async/await` de 500ms entre pasos para legibilidad).
* **Mecánica:**
  * Algoritmo BFS (Breadth-First Search) para calcular la ruta más corta hacia la zona con línea de visión a un superviviente o mayor cantidad de **ruido total (`zone.noiseTokens + supervivientes vivos en esa zona`)**, de modo que cada ficha de superviviente actúe siempre como fuente base de ruido (+1).
  * Lógica de división de hordas si hay empate de rutas.
  * Generador de oleadas en los `SPAWN_ZONE` leyendo el `DangerLevel` global.
* **Niebla de Guerra y Spawn de Edificios (`BoardComponent`, `BoardService` y `AiDirectorService`):**
  * Renderizar niebla de guerra visual sobre las zonas `BUILDING` con `!zone.isRevealed` ocultando zombis y objetivos internos hasta que se abra una puerta hacia ellas.
  * Al abrir una puerta perimetral, marcar `isRevealed = true` en todas las casillas del edificio completo; al abrir una puerta interior, marcar `isRevealed = true` en las salas conectadas al otro lado. En ambos casos, generar zombis en cada habitación conectada por paso abierto o puerta abierta (`isDoorOpen === true`) que tenga `!zone.hasSpawned` y marcar `hasSpawned = true`.
* **Reparto Interactivo de Heridas (`AiDirectorService`, `GameStateService` y `features/hud/`):**
    * Durante la ejecución de `AiDirectorService` (usando promesas `await waitForDamageAllocation(...)`), si una zona con `>= 2` supervivientes vivos recibe `D` heridas y `D < sum(hp)` de esos supervivientes, activar el Signal `pendingDamage = signal<PendingDamageAssignment | null>(null)` en `GameStateService`.
    * Renderizar un modal táctico mostrando los supervivientes de esa casilla, sus puntos de vida actuales (`hp / maxHp`), controles `+` / `-` para repartir exactamente `D` heridas y un botón **Confirmar Daño** (habilitado solo cuando `asignadas === D`) que resuelva la promesa y continúe la activación de zombis.


### Fase 5: Condiciones de Victoria/Derrota y Persistencia
* **Objetivo:** Añadir pantalla de inicio, selector de misiones (JSON estáticos) y guardado automático en `localStorage`.
* **Mecánica:**
  * **Victoria:** Recoger todos los objetivos y llevar a todos los supervivientes vivos a la zona `EXIT`.
  * **Derrota y Motivo Explícito (`defeatReason`):**
    * La derrota (`currentPhase = 'DEFEAT'`) se declara **únicamente** cuando muere cualquier superviviente (`survivors().some(s => s.hp <= 0)`).
    * **Sin derrota por falta de miniaturas:** Si durante el Spawn se alcanza el límite de figuras de un tipo de zombi, **no se declara derrota**; en su lugar, siguiendo las reglas oficiales de Zombicide, todos los zombis de ese tipo presentes en el tablero reciben una **activación extra inmediata** (y se registra en el `combatLog`).
    * **Registro Obligatorio de Causa de Derrota:** Siempre que `currentPhase` cambie a `'DEFEAT'`, guardar en el estado (`defeatReason`) y registrar en el `combatLog` el motivo exacto (ej. *"Derrota: [Nombre del Superviviente] ha caído en combate en [Zona]"*), mostrándolo en la pantalla de resumen final.
  * **Pantalla de Resumen Final y Estadísticas por Superviviente:** Al alcanzar `VICTORY` o `DEFEAT`, antes del botón **"Volver al Menú Principal"**, mostrar un panel resumen de la misión con:
  * **Datos globales:** Resultado (*Misión Completada* / *Equipo Caído*), turnos totales jugados y total de zombis eliminados por el equipo.
  * **Tabla / Tarjetas por Superviviente:** Mostrar para cada integrante del equipo su estado final (*Vivo* / *Caído*), nivel alcanzado (*Azul / Amarillo / Naranja / Rojo*), **Zombis Eliminados** (con desglose opcional por tipo), **XP Ganada**, **Turnos Sobrevividos** y **Daño Recibido**, destacando al **MVP de la partida** (mayor número de bajas o XP).
  * **Tracking Automático (`CombatService` y `GameStateService`):** Incrementar `stats.zombiesKilled` (y su contador específico por `ZombieType`) y `stats.xpEarned` cada vez que un superviviente elimine zombis; incrementar `stats.turnsSurvived` al completar cada ronda mientras siga vivo (`hp > 0`), y `stats.damageTaken` cuando reciba heridas. Al incluirse dentro de `Survivor`, el sistema de **Deshacer (`Undo`)** revertirá automáticamente estas estadísticas si se deshace un ataque.


### Fase 6: Multijugador Cooperativo 100% Frontend con Supabase
* **Objetivo:** Permitir partidas compartidas entre distintos ordenadores sin servidor backend propio, persistiendo el estado en PostgreSQL (Supabase) mediante Auth, PostgREST/RPC, Realtime y sincronización con respaldo cada 1.5 segundos.
* **Tareas:**
  1. **Configuración y Modelos (`environment.ts` y `multiplayer.models.ts`):** Instalar `@supabase/supabase-js`, configurar `supabaseUrl` y `supabaseAnonKey`, y crear `SupabaseGameRow`, `PlayerAssignment` y `PersistedGameState`.
  2. **Servicio de Sincronización (`SupabaseSyncService`):** Implementar `createGame()`, `joinGame(roomCode)`, `claimSurvivor()`, `pushStateUpdate()` y suscripciones Realtime. Cada actualización se realizará mediante RPC atómica con `expectedVersion`.
  3. **Lobby Multijugador (`features/lobby/`):** Pantalla inicial donde el usuario inicia sesión, introduce su nombre y elige **Crear Nueva Partida** (muestra el código de sala generado con botón de copiar) o **Unirse con Código**, además de seleccionar qué superviviente(s) controla cada jugador.
    * **Roster de Supervivientes Seleccionables (`LobbySurvivorCardComponent`):** Permitir que, al reclamar supervivientes en la sala o configurar el equipo de la misión, el jugador pueda elegir entre cualquiera de los supervivientes disponibles en las pestañas de lotes (evitando duplicados en la misma partida). Dentro del desplegable de detalle de cada tarjeta (**"▶ Biografía y evolución"**), mostrar tanto la **historia / biografía (`story`)** del personaje como su árbol de habilidades completo (`passiveTraits`, `BLUE`, `YELLOW`, `ORANGE`, `RED`) antes de reclamarlo.
    * **Persistencia del Nombre del Jugador:** Al crear o unirse a una sala, guardar automáticamente el nombre introducido en `localStorage` (clave `dead_sector_last_player_name`, y opcionalmente por usuario `dead_sector_player_name_${userId}` o en `user_metadata` de Supabase Auth). Al cargar el Lobby o completar el inicio de sesión, precargar automáticamente el campo **"Tu Nombre"** con el último nombre guardado (o la parte anterior al `@` del email si aún no tiene nombre guardado).
    * **Información de Supervivientes en Selector de Misión:** En el desplegable de selección de **Misión** del Lobby, cada opción (tanto oficial como personalizada) debe mostrar un formato compacto y homogéneo sin desbordar el ancho del `<select>`: **`{{ mission.name }} · {{ shortObjectiveSummary }} ({{ mission.survivorCount }} supervivientes)`** (ej. `La Fábrica Química · 4 objetivos + salida (5 supervivientes)`), reservando `mission.description` y `mission.story` para el modal **Detalle de Misión**.
    * **Filtrado Estricto de Supervivientes al Iniciar Partida (Tarea 3):** Al pulsar **"Entrar al Tablero"** desde la sala de espera, el estado activo (`state.survivors` y `state.turnOrder`) debe contener **exclusivamente los supervivientes reclamados/asignados al equipo de la misión** (máximo `mission.survivorCount`, ej. 2 supervivientes), descartando por completo el resto del catálogo (`17` personajes) para que nunca aparezcan en el tablero ni en el orden de turnos.
    * **Bloqueo de Catálogo al Unirse a Partida en Curso:** Diferenciar en `LobbyComponent` entre la creación/configuración inicial de sala (donde se muestran las pestañas de lotes del catálogo completo) y la incorporación a una partida ya empezada (`isJoiningStartedMatch()`). Cuando `isJoiningStartedMatch()` es `true`, el `computed` de tarjetas visibles devuelve únicamente `session.state.survivors` (ordenados según `turnOrder` si existe), impidiendo visualizar o reclamar cualquier personaje ajeno a la partida.



  4. **Restricción de Turno y UI Cooperativa:** Bloquear los controles de acción cuando el superviviente seleccionado pertenezca a otro jugador conectado y mostrar en el HUD quién controla cada superviviente y el indicador de estado de sincronización con la nube.
  5. **Layout y Cabecera Superior (UI):** La barra superior de cabecera debe tener altura suficiente (`min-height: 76px` o superior) y evitar `overflow: hidden` en sus contenedores de estado/sincronización, garantizando que el indicador de estado (`SINCRONIZADO`), el código de sala (`roomCode`) y el botón de volver al Lobby se muestren completos, sin recortes ni solapamientos respecto al tablero y los paneles laterales.
  6. **Diseño Responsivo y Visibilidad Permanente del Panel 02 (`ACTIVO`):** En cualquier resolución de pantalla (escritorio, tablet, ventanas reducidas o móvil), el panel lateral derecho **02 ACTIVO** (superviviente seleccionado, equipo equipado, mochila y botones de acción) **nunca debe ocultarse (`display: none`)**. En pantallas estrechas o puntos de ruptura `@media`, la cuadrícula principal debe apilarse verticalmente (`grid-template-columns: 1fr` o `flex-direction: column`) manteniendo visibles el panel **01 EQUIPO**, el **Tablero** y el panel **02 ACTIVO** con scroll fluido y botones táctiles accesibles.
  7. **Eliminación Confirmada de Partida al Completar Misión:** En la pantalla de resumen final (`VICTORY` / `DEFEAT`), al pulsar **"Volver al Menú Principal"**, abrir un modal de confirmación que indique si hay otros jugadores aún conectados viendo las estadísticas. Permitir **"Eliminar partida y salir"** (llama a `deleteFinishedGame()` y limpia `localStorage`) o **"Solo salir"** (llama a `leaveGame()` si hay compañeros conectados). Si el canal Realtime recibe el evento `DELETE` de la sala, mostrar notificación a los demás jugadores y devolverlos al Lobby.
  8. **Historial de Partidas y Ranking en el Lobby (`match_history`):**
     * Al alcanzar `VICTORY` o `DEFEAT`, invocar automáticamente `SupabaseSyncService.recordMatchHistory()` (protegido con `ON CONFLICT (game_id) DO NOTHING` en PostgreSQL para evitar duplicados entre jugadores) y guardar también una copia local en `localStorage` (`dead_sector_match_history`).
     * Añadir una pestaña o sección **"Historial / Ranking"** en `LobbyComponent` que muestre las últimas partidas completadas, porcentaje de victorias, total de zombis eliminados y el MVP de cada misión.
     * Calcular un `computed` Signal `playerLeaderboard` agrupando los resúmenes de `match_history` por `controlledByPlayerName` (partidas, victorias, `%` victoria, zombis totales, abominaciones, XP, veces MVP y partidas ganadas sin daño) y evaluando las insignias de `ACHIEVEMENT_CATALOG`.
     * En `LobbyComponent`, mostrar dos pestañas: **"Últimas Misiones"** (historial cronológico) y **"Ranking de Supervivientes"** (clasificación ordenada por victorias y bajas, mostrando las insignias desbloqueadas y detalle de logros al hacer clic en un jugador).
    9. **Roster Persistente en Supabase y Selector de Progreso en el Lobby (`player_survivors`):**
     * **Carga al Entrar al Lobby:** `SupabaseSyncService.loadPlayerSurvivors()` consulta `public.player_survivors` filtrado por el usuario autenticado (`auth.uid()`) y cachea una copia en `localStorage` (`dead_sector_survivor_roster`) para respuesta inmediata.
     * **Guardado al Finalizar Misión:** Cuando una partida termina en `VICTORY`, invocar `upsert_player_survivor` para cada superviviente controlado por el jugador local que haya sobrevivido (`hp > 0`). Si termina en `DEFEAT` (o un superviviente muere), invocar `delete_player_survivor` para reiniciar su progreso (modo hardcore).
     * **Selector en `LobbyComponent`:** En cada tarjeta de superviviente reclamado por el jugador, si existe un registro en `player_survivors`, mostrar un selector con dos opciones:
       * **🆕 Empezar de 0** (`0 XP`, equipo inicial).
       * **⭐ Conservar Progreso** (muestra su XP, nivel, habilidades y armas guardadas desde la nube).
     * **Sincronización en Sala:** Al elegir una opción, aplicar los datos al `Survivor` correspondiente y sincronizar el estado de la sala (`update_game_state`) para que el resto de jugadores vea su nivel real antes de empezar.
  10. **Barra de Progreso de Experiencia en Panel 01 (`features/hud/`):** En la lista de supervivientes del panel **01 EQUIPO**, añadir debajo o junto a la barra de salud (`health-track`) una barra de experiencia (`xp-track`) que muestre numéricamente `XP actual / XP siguiente nivel` y rellene dinámicamente su ancho y color CSS según el `DangerLevel` actual del superviviente (`BLUE`, `YELLOW`, `ORANGE`, `RED`).
  11. **Modal de Registro Completo de Acciones (`03 Registro`):** En la cabecera del módulo **03 Registro** (que en vista compacta muestra solo las últimas 3 entradas de `state.combatLog()`), añadir un botón **"Ver historial completo"** (o icono de expandir). Al pulsarlo, abrir un modal táctico con scroll que liste **todas las entradas registradas en `state.combatLog()`** ordenadas cronológicamente (con su número de turno `T{{ entry.turn }}` y mensaje), permitiendo filtrar opcionalmente por turno o buscar texto y cerrar el modal fácilmente.
  12. **Separación de Misiones Predefinidas/Nube y Editor Visual de Misiones (`MissionService` & `MissionEditorComponent`):**
      * **Modo Local vs. Usuario Autenticado:** En modo local (sin sesión), el juego carga únicamente las **misiones predefinidas** estáticas. Cuando un usuario autenticado entra al Lobby por primera vez (`user_missions` vacío para su `auth.uid()`), `MissionService` siembra automáticamente en Supabase una copia de las misiones predefinidas asociadas a su `user_id` y `email` (`is_predefined = true`).
      * **Catálogo de Operaciones por Pestañas y Lista con Scroll en el Lobby (`LobbyComponent`):**
        * Dividir la selección de misiones del Lobby en **dos pestañas claras** mediante un Signal (`missionTab = signal<'OFFICIAL' | 'CUSTOM'>('OFFICIAL')`):
          1. **Oficiales (`isPredefined === true`):** Misiones predefinidas del sistema (incluyendo la opción de misión aleatoria si aplica), con el botón **"Clonar y Editar"** para crear una copia personalizable.
          2. **Personalizadas (`isPredefined === false`):** Misiones creadas, clonadas o importadas por el usuario, con los botones **"Editar Misión"** y **"Nueva Misión"**.
        * **Altura Fija de 4 Registros con Scroll Vertical:** Renderizar la lista de misiones de la pestaña activa dentro de un contenedor desplazable (`overflow-y: auto`) con altura máxima ajustada para mostrar **exactamente 4 misiones visibles** a la vez, permitiendo hacer scroll vertical fluido para explorar el resto de operaciones sin alargar la pantalla inicial.
        * **Buscador Rápido de Misiones (`missionSearchQuery`):** Encima de las pestañas **Oficiales / Personalizadas**, añadir un campo de búsqueda compacto (`<input type="search" placeholder="Buscar misión por nombre...">`) vinculado a un Signal `missionSearchQuery = signal('')` (con botón rápido `✕` para limpiar). Filtrar reactivamente mediante `computed` las misiones de ambas pestañas (ignorando mayúsculas y tildes) y actualizar los contadores de cada pestaña con los resultados coincidentes.
      * **Agrupación de Zonas (`roomGroupId`) en el Editor y el Motor:** Añadir en `MissionEditorComponent` una herramienta **"Agrupar / Desagrupar Zonas"** que permita seleccionar 2 o más casillas contiguas del mismo tipo y asignarles un `roomGroupId` común (eliminando automáticamente muros interiores entre ellas y mostrando un marco unificado), o desagruparlas. Actualizar `BoardService`, `CombatService`, `AiDirectorService` y `GameStateService` mediante el helper `BoardService.getLogicalZoneIds(zoneId)` para que movimiento, escape, combate, búsqueda, intercambio, reparto de daño, ruido y spawn traten al grupo completo como una sola zona.
      * **Herramienta Editora de Misiones (`features/mission-editor/`):** Reutilizar el grid visual del tablero y `MissionGeneratorService` para permitir:
        1. Configurar nombre, descripción, tamaño de cuadrícula (**`3×3`, `6×6`, `8×8` o `9×9`**) y número de supervivientes (`2–6`).
        2. **Edición de Casillas, Conexiones y Puertas (`MissionEditorComponent`):**
          * Pintar/alternar el tipo de cada casilla (`STREET`, `BUILDING`, `EXIT` y **`VOID` — Zona Inaccesible**). Al marcar una casilla como `VOID`, eliminar automáticamente cualquier conexión (`connections`), puerta, cofre, objetivo, spawn o superviviente que tuviera asignado, y bloquear la creación de puertas/pasos hacia sus casillas vecinas. Marcar **Zonas de Aparición** (auto-numeradas), colocar **Cofres de Búsqueda**, **Objetivos** y **Puntos de Inicio de Supervivientes**.    
          * **Configuración Manual del Orden de Aparición (`spawnOrder`):** En `MissionEditorComponent`, al seleccionar una casilla marcada como Zona de Aparición (`isSpawnZone: true`) o desde una lista de spawns en el panel lateral, permitir definir o modificar manualmente su **número de orden de aparición (`spawnOrder`: `1, 2, 3...`)** mediante un control numérico o botones de subir/bajar prioridad (`↑` / `↓`). Si el usuario asigna un número ya ocupado por otro spawn, intercambiar o renumerar correlativamente los demás spawns (`1..N`) sin duplicados, y actualizar `MissionGeneratorService.hydrateMapMarkers()` para respetar cualquier `spawnOrder` explícito ya asignado y numerar automáticamente solo los que estén sin definir (`undefined`).
           * **Gestión de Aristas (Unir Zonas / Puertas / Muros):** Permitir hacer clic directamente sobre la **arista/borde compartida** entre dos casillas ortogonales adyacentes (Norte, Sur, Este, Oeste) para ciclar o elegir su estado de conexión bidireccional (`connections` en ambas zonas):
             * **Paso Abierto (`Conectar / Unir zonas`):** Añade la conexión mutua sin puerta (`hasDoor: false, isDoorOpen: true`), permitiendo unir dos habitaciones contiguas en una sala más grande o abrir paso entre calles.
             * **Puerta Cerrada (`Colocar puerta`):** Añade la conexión con puerta cerrada (`hasDoor: true, isDoorOpen: false`).
             * **Muro Cerrado (`Quitar puerta / Separar zonas`):** Elimina la conexión de `connections` en ambas casillas, cerrando el paso y quitando cualquier puerta existente en esa arista.
        3. Validar jugabilidad en tiempo real mediante BFS (`MissionGeneratorService`) antes de permitir guardar en Supabase (`user_missions`) o en `localStorage`.
        4. **Exportar e Importar Misiones en JSON (`MissionService` & `MissionEditorComponent`):**
           * **Exportar JSON:** Botón **"Exportar JSON"** en la barra superior del editor que serializa la misión actual (`name`, `description`, `survivorCount`, `gridSize`, `zones`, `initialSurvivors`) limpiando datos privados de cuenta (`user_id`, `owner_email`, `id`) y descarga un archivo `.json` (ej. `mision-sector-personalizado.json`).
           * **Importar JSON:** Botón **"Importar JSON"** (`<input type="file" accept=".json">`) que lee y valida estrictamente la estructura del archivo subido (tipos de zona, conexiones ortogonales, número de supervivientes y validación BFS mediante `MissionGeneratorService`), fuerza `isPredefined = false` con un nuevo `missionKey` único y carga el mapa directamente en el editor listo para jugar o guardar en la cuenta del usuario.
        5. **Eliminar Misión Personalizada (`MissionService` & `MissionEditorComponent`):**
           * Mostrar un botón **"Eliminar Misión"** (en color rojo/destructivo) en la barra superior del editor **únicamente cuando se esté editando una misión personalizada ya guardada** (`!mission.isPredefined && Boolean(mission.id)`).
           * Al pulsarlo, mostrar un diálogo de confirmación (*"¿Seguro que quieres eliminar esta misión? Esta acción no se puede deshacer"*).
           * Al confirmar, invocar `MissionService.deleteCustomMission(mission.id)` (que ejecuta `DELETE` en Supabase `user_missions` protegido por RLS `is_predefined = false`, o la elimina de `localStorage`), actualizar la lista reactiva de misiones disponibles y cerrar el editor volviendo al Lobby.
        6. **Drag & Drop Visual de Elementos en el Tablero (`MissionEditorComponent`):**
           * Permitir arrastrar y soltar (*HTML5 Drag & Drop*) los elementos colocados en el mapa (**Objetivos** con su `objectiveConfig`, **Zonas de Aparición** conservando su `spawnOrder` y `spawnColor`, **Cofres / Cajas de Arma Macarra**, **Notas de Escenario** actualizando `note.targetZoneId`, **Interruptores**, **Vehículos** y **Puntos de Inicio de Supervivientes**) desde una casilla hacia cualquier otra casilla jugable (`type !== 'VOID'`).
           * **Validación y Actualización Automática:** Al soltar sobre una casilla destino válida, transferir el elemento (o intercambiar si ya existe otro del mismo tipo), bloquear el soltado sobre zonas `VOID` o incompatibles (ej. vehículos fuera de `STREET`), actualizar las referencias de zona en `notes` / `initialSurvivors` / `initialVehicles` y re-ejecutar la validación BFS.
      * **Configuración de Horda / Enemigos Permitidos por Misión (`allowedEnemyIds`):**
        * En `MissionEditorComponent` (sección de configuración general de la misión), añadir un selector múltiple de **Variantes de Enemigos Activas** leyendo dinámicamente el catálogo de `ZombieCatalogService` (con botones rápidos **"Todos los enemigos"**, **"Solo Clásicos"** y selección individual mediante checkboxes/píldoras para crear escenarios temáticos, ej. solo *Perros Zombi* y *Cuervos Zombi*, o *Caminantes Tóxicos*).
        * Al iniciar la partida en `GameStateService`, guardar `allowedEnemyIds` dentro de `missionMeta` para que se sincronice en multijugador y se conserve al pulsar *Deshacer*.
        * En `AiDirectorService`, filtrar las variantes elegibles en el **Spawn** (tanto al abrir edificios como en las `SPAWN_ZONE`) utilizando `missionMeta.allowedEnemyIds` (si está definido y no vacío), respetando el `spawnWeight` de cada variante seleccionada.
      * **Imagen de Fondo del Tablero en el Editor y Partida (`boardBackgroundImage`):**
          * Añadir en `MissionEditorComponent` un selector de archivo local (**"Subir Fondo de Mapa"**) y botón **"Quitar Fondo"**, junto con un control deslizante de opacidad de superposición de cuadrícula (`gridOverlayOpacity`) para alinear fácilmente las casillas, muros y puertas sobre la imagen cargada (ej. una loseta 3×3).
          * Comprimir la imagen en cliente con `<canvas>` antes de guardarla en `MissionDefinition.boardBackgroundImage` para que pueda guardarse en `user_missions`, exportarse/importarse en JSON y sincronizarse en `games.state` para todos los navegadores conectados.
      * **Plantillas Rápidas de Losetas 3×3 / 6×6 / 9×9 y Calco de Mapas (`MissionEditorComponent` & `MissionGeneratorService`):**
          * Añadir soporte para tamaño de cuadrícula **`3×3` (1 loseta)**, **`6×6` (2×2 losetas)**, **`8×8`** y **`9×9` (3×3 losetas)**.
          * Incluir un botón **"Plantilla Base (3×3 / 6×6 / 9×9)"** que inicialice el tablero limpio con calles perimetrales conectadas y bloques interiores listos para calcar sobre una imagen de fondo (`boardBackgroundImage`), dibujando líneas guía sutiles cada **3 casillas** para marcar visualmente los límites entre módulos de loseta (tanto en `6×6` como en `9×9`).
          * Ajustar dinámicamente el ancho de celda en `BoardComponent` y `MissionEditorComponent` cuando `gridSize === 9` para que las 81 casillas quepan limpiamente en pantalla sin desbordar los paneles laterales.
          * Añadir un slider de **"Opacidad de celdas sobre fondo"** (`0.15` a `0.85`) en el editor para transparentar las casillas mientras se calcan muros, puertas y habitaciones sobre la foto de una loseta física.
      * **Plantillas de Escenarios Temáticos Completos (`MISSION_SCENARIO_PRESETS`):** Además de las cuadrículas limpias de calco (`3×3`, `6×6`, `9×9`), incluir en el selector de plantillas del editor escenarios preconfigurados completos (listos para jugar, editar o clonar) que combinan edificios, puertas, spawns numerados, objetivos narrativos y notas de evento:
            1. **Escenario 6×6 — "La Casa de la Cinta" (4 supervivientes):** Mansión de 4 losetas (`6×6`) con calle perimetral, entrada bloqueada al inicio (`exitStartsLocked: true`), objetivos de **Cinta VHS Real (#09)**, **Cinta Falsa (#07)** y **El Televisor (#06)** en el salón interior, más **Nota #1** y **Nota #2** con cuenta atrás de 7 turnos y evacuación parcial.
            2. **Escenario 9×9 — "Noche de Halloween" (4–6 supervivientes):** Barrio amplio de 9 losetas (`9×9`) con múltiples edificios agrupados (`roomGroupId`), 3 zonas de aparición numeradas (`#1–#3`), objetivos rojos con sorteo de **Azul y Verde** (incluido **Modulador de Voz #08** y **Máscara Blanca #05**), puertas cerradas por color y **Nota #1** que abre la salida al recoger las llamadas.
      * **Sincronización Diferencial y Botón "Actualizar Misiones Oficiales" (`MissionService` & `LobbyComponent`):**
        * Al iniciar sesión y cargar `user_missions`, comparar el catálogo oficial estático contra los `mission_key` ya guardados en Supabase para ese `auth.uid()` e insertar automáticamente las misiones oficiales nuevas que falten (`upsert` con `onConflict: 'user_id,mission_key'`).
        * Añadir en la cabecera de la pestaña **Oficiales** del catálogo de operaciones en `LobbyComponent` un botón **"🔄 Actualizar Misiones Oficiales"** que invoque `MissionService.syncOfficialMissions(overwriteExisting = true)`, sincronizando en la nube las misiones oficiales nuevas (o actualizando las definiciones oficiales `is_predefined = true` sin tocar jamás las misiones personalizadas `is_predefined = false`) y mostrando un aviso con el número de operaciones sincronizadas.
      * Al cambiar el tipo de una casilla a `'BUILDING'` en `MissionEditorComponent` (o al unir/agrupar una casilla nueva a un edificio existente), asignar explícitamente `isRevealed: false` y `hasSpawned: false` antes de guardar o exportar la misión.


  13. **Objetivos Narrativos, Recompensas Especiales, Colores (`RED` / `BLUE` / `GREEN`) y Reglas de Victoria:**
      * **Catálogo de Cartas Ultrarrojas / Especiales (`Weapon`):** Añadir en el catálogo de equipo las cartas clásicas de recompensa de objetivo (*Cóctel Molotov*, *Bilis de Dragón*, *Escopeta Ultrarroja*, *Rifle de Francotirador Ultrarrojo*, *Katana Doble* y objetos de provisión).
      * **Panel de Configuración de Objetivos y Victoria en `MissionEditorComponent`:** Al seleccionar o colocar un objetivo en una casilla, permitir definir su **nombre narrativo** (ej. *"Vial de Suero"*, *"Provisiones"*), **XP otorgada**, **carta/arma de recompensa opcional**, si es **obligatorio para la victoria**, y activar el interruptor **"Sortear 1 objetivo Azul y 1 Verde al azar entre los objetivos rojos"**, además de configurar las condiciones de victoria (`collectAllObjectives`, `requireAllSurvivorsAtExit`).
      * **Resolución en `GameStateService`:**
        * Al iniciar partida con `randomizeBlueAndGreenObjectives = true`, asignar aleatoriamente `'BLUE'` a 1 objetivo rojo y `'GREEN'` a otro objetivo rojo (manteniendo todos visualmente como ficha roja boca abajo hasta recogerlos).
        * Al interactuar con un objetivo, sumar su `xpReward` configurable, entregar su `rewardWeaponId` al inventario del superviviente (con reorganización gratuita si está lleno), desbloquear `unlockedColors.BLUE` / `GREEN` si correspondía, mostrar en el `combatLog` el objeto encontrado y evaluar `MissionVictoryRules` para declarar `VICTORY`.
  14. **Modal de Detalle / Briefing de Misión (`MissionBriefingModalComponent`):**
      * **Componente Reutilizable (`features/hud/mission-briefing-modal/`):** Crear un componente standalone (< 200 líneas) que reciba la información de la misión actual (`name`, `description`, `story`, `survivorCount`, lista de objetivos del mapa con sus nombres narrativos/recompensas y `victoryRules`) y el progreso actual si está en partida (objetivos recogidos vs. pendientes).
      * **Contenido y Checklist Dinámico de Progreso del Modal (`MissionBriefingModalComponent`):**
        * Muestra el título de la misión, el trasfondo/historia narrativa (`story` o `description`), el número de supervivientes desplegados (`survivorCount`) y una **barra/contador resumen de progreso** (ej. `2 / 4 objetivos completados`).
        * **Checklist Interactivo en Tiempo Real:** Renderiza una lista con casillas de verificación (`☑` completado en verde / `☐` pendiente) vinculada al estado reactivo de la partida (`zones`, `notes`, `isExitUnlocked`, `survivors`):
          1. **Cada objetivo del escenario:** Muestra su nombre narrativo (`objectiveConfig.label`), recompensa XP/objeto y se marca automáticamente como completado (`☑` y texto tachado sutil) en cuanto `zone.hasObjective === false` (o si es una estación fija `isFixedStation`, cuando `activeStations[zone.id] === true`). *(Si el sorteo Azul/Verde está activo, mantiene oculto el color de los objetivos aún pendientes).*
          2. **Notas / Eventos obligatorios:** Si la misión tiene notas de evento (ej. `NOTE #1`), muestra su estado en el checklist (`☑ Nota #1 leída` vs. `☐ Pendiente`).
          3. **Interruptores y Salida (`EXIT`):** Si `activateAllSwitches` o `requireAllSurvivorsAtExit` están activos, añade al checklist el estado de los interruptores (`☑ Interruptores activados`), el estado de la salida (`☑ Salida desbloqueada` / `🔒 Salida bloqueada`) y el reagrupamiento final en `EXIT` (`☑ Supervivientes vivos en Zona de Salida`).

      * **Accesible desde Lobby y Partida:**
        1. En `LobbyComponent`: Añadir el botón **"📖 Ver Detalle de Misión"** junto al desplegable de selección de misión (y dentro de la sala de espera antes de empezar).
        2. En `GameHeaderComponent` / HUD: Añadir el botón **"📖 Misión"** en la barra superior acompañado de un **badge/indicador compacto en tiempo real (`🎯 X/Y` o `✅ EXIT`)** calculado con `computed` sobre los objetivos obligatorios completados frente al total de la misión. Si además está activa una nota con cuenta atrás (`countdownTurnRemaining() !== null`), renderizar junto a él un **indicador de urgencia (`⏳ {{ countdownTurnRemaining() }} turnos`)** que cambie a estilo de alerta roja pulsante cuando resten `<= 2` turnos.

  15. **Generador de Historia de Misión con IA Gratuita (`MissionStoryAiService` & `MissionEditorComponent`):**
      * **Construcción Narrativa del Prompt (`buildStoryPrompt` — Sin spoilers técnicos del mapa):** Antes de llamar a la IA, extraer **únicamente los elementos narrativos** de la misión (omitiendo por completo detalles técnicos de tablero como coordenadas, cantidad de puertas, interruptores, cofres o zonas de aparición para no arruinar la exploración):
        1. **Título (`name`)** y **Descripción corta (`description`)** de la misión.
        2. **Nombres de los objetivos narrativos** (`objectiveConfig.label`, ej. *"Vial de Suero"*, *"Saco de Arroz"*, *"Provisiones Médicas"*) y mención ambiental si otorgan algún equipo especial.
        3. **Tono seleccionado** (*Supervivencia Tensa*, *Rescate Militar* o *Horror Postapocalíptico*).
        * **Instrucción de extensión y estilo:** Solicitar explícitamente a la IA un relato inmersivo y detallado de **3 a 4 párrafos bien desarrollados (aprox. 180–260 palabras)** en español, estructurado con ambientación del brote, motivo por el que esos objetivos son vitales para la supervivencia del grupo y el peligro creciente de la horda, **prohibiendo** enumerar reglas de juego, puertas, casillas o ubicaciones exactas. Actualizar también el generador offline de respaldo con plantillas ricas de 3 párrafos basadas solo en el título, descripción y nombres de objetivos.
      * **Integración con Google Gemini Free Tier (`MissionStoryAiService`):**
        * Leer la clave API desde `localStorage.getItem('dead_sector_gemini_api_key')` (o `environment.geminiApiKey` si se define localmente sin subirla a Git).
        * Realizar un `POST` directo a `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent` con `temperature: 0.9` para generar relatos únicos de 3–4 párrafos en cada pulsación; enviar la API Key en el encabezado `x-goog-api-key`, no en la URL.
        * Si no hay API Key configurada o ocurre un error de red/cuota, activar un **generador narrativo local con múltiples plantillas aleatorias** y devolver tanto el texto como el origen (`'GEMINI' | 'LOCAL_FALLBACK'`) y el motivo del error si lo hubo.
      * **UI, Configuración de Clave y Vista Previa en `MissionEditorComponent`:**
        * Junto al área de texto **"Historia / Trasfondo"**, añadir selector de tono (*Supervivencia Tensa*, *Rescate Militar*, *Horror Postapocalíptico*), botón **"✨ Generar Historia con IA"**, botón **"🔑 API Key IA"** (popover/modal pequeño para pegar y guardar la clave gratuita de Google AI Studio en `localStorage`) y botón **"👁️ Vista Previa de Briefing"**.
        * Mostrar debajo del campo un indicador transparente indicando si el texto fue redactado por **IA Gemini** o por el **Generador Local** (mostrando el aviso de error HTTP en caso de fallo).
  16. **Orden de Turnos de Supervivientes, Avance Automático y Control de Fase de Zombis (`GameStateService` & HUD):**
      * **Reordenación en Panel 01 EQUIPO:** Añadir controles `↑` / `↓` (o drag & drop) en las tarjetas de supervivientes del panel **01 EQUIPO** para cambiar su posición en `turnOrder()` en cualquier momento de la Fase de Jugadores.
      * **Detección de Fin de Turno Individual (`hasEndedTurn`):**
        * Añadir botón **"Fin del Turno"** en el panel **02 ACTIVO** (junto a las acciones del superviviente).
        * Evaluar tras cada acción (`move`, `attack`, `search`, `openDoor`, `trade`, `reorganize`, `makeNoise`, `interactObjective`): si el superviviente activo tiene `actionsLeft === 0` y no posee ninguna acción gratuita utilizable (o ninguna acción posible válida en su posición), marcar automáticamente `hasEndedTurn = true` y activar al siguiente superviviente pendiente según `turnOrder()`.
      * **Bloqueo/Habilitación de "Activar Fase de Zombis":** Crear un `computed` `allSurvivorsFinished` en `GameStateService` (`survivors().filter(s => s.hp > 0).every(s => s.hasEndedTurn)`). Deshabilitar el botón **"Activar Fase de Zombis"** hasta que `allSurvivorsFinished()` sea `true` (mostrando en su tooltip cuántos supervivientes faltan por actuar).
      * **Sincronización y Feedback en Multijugador:**
        * **Reordenación en Sala (`turnOrder`):** Cualquier jugador puede reordenar supervivientes pendientes que controle (o el creador de la sala puede reordenar la secuencia completa), sincronizando `turnOrder` inmediatamente mediante `update_game_state` para que todos los navegadores vean el mismo orden `#1, #2...`.
        * **Aviso de Cambio de Turno en Tiempo Real:** Cuando el avance automático selecciona como `activeSurvivorId` a un superviviente controlado por otro jugador conectado, mostrar en la cabecera/banner del HUD el nombre del jugador propietario (*"Turno de [NombreJugador] con [NombreSuperviviente]"*) y deshabilitar los controles de acción locales. Si el turno automático pasa a un superviviente controlado por el jugador local, mostrar un destello/aviso breve (*"¡Tu turno con [NombreSuperviviente]!"*) y habilitar sus controles de inmediato.
        * **Activación de Fase de Zombis en Cooperativo:** Una vez que `allSurvivorsFinished()` sea `true`, cualquier jugador conectado puede pulsar **"Activar Fase de Zombis"** (bloqueando el botón durante la ejecución asíncrona para evitar doble disparo simultáneo).
      * **Posponer / Ceder Turno Temporalmente (`deferSurvivorTurn`):**
        * En el **Panel 01 EQUIPO**, añadir un botón compacto **"⏭️ Posponer / Ceder turno"** (visible cuando haya 2 o más supervivientes vivos con `!hasEndedTurn`).
        * A diferencia de *"Fin del Turno"*, esta acción **no marca `hasEndedTurn = true`** ni gasta acciones: simplemente desplaza al superviviente activo al final de la cola de pendientes en `turnOrder` (o activa directamente el siguiente superviviente pendiente con `!hasEndedTurn`), sincronizando el cambio con Supabase para que el equipo pueda actuar con otros personajes si un compañero se ausenta unos segundos y retomarlo más tarde en esa misma ronda.
  17. **Heartbeat de Presencia y Toma de Control por Inactividad (`> 60s`):**
      * Implementar en `SupabaseSyncService` un heartbeat cada `20s` que actualice `last_seen_at` en `game_players` y exponga el método `takeoverInactiveSurvivor(survivorId)` llamando a la RPC `takeover_inactive_survivor`.
      * En el **Panel 01 EQUIPO** y el banner de turno del HUD, detectar si el jugador propietario de un superviviente lleva más de `60s` sin señal (`now - lastSeenAt > 60_000` y fuera de Realtime Presence), mostrando el estado **"Desconectado"** y el botón **"Tomar Control"** para reasignar el personaje al instante.
  18. **Sistema de Notas de Escenario, Salida Bloqueada y Objetivos Ruidosos (`MissionNote`):**
      * **Marcador Visual (`ZoneMarkerComponent`):** Añadir el tipo `'NOTE'` que dibuje una tarjeta táctica amarilla/oscura con el texto `NOTE #N` en las casillas asignadas, y mostrar estado cerrado/abierto en el marcador `'EXIT'` según `isExitUnlocked()`.
      * **Editor de Misiones, Imagen de Nota y Generación con IA (`MissionEditorComponent` & `MissionStoryAiService`):**
        * Añadir una pestaña/sección **"Notas de Escenario"** donde crear notas (`Nota #1`, `Nota #2`...), redactar su relato, elegir su disparador (*Al interactuar en casilla NOTE*, *Al recoger todos los objetivos*, *Al activar color Azul/Verde*), asignar casilla si aplica, marcar efectos (*Abrir Salida EXIT*, *Desbloquear Azul/Verde*, *Generar Abominación*) y activar opcionalmente *"Salida bloqueada hasta leer nota"* o *"Objetivo emite ruido cada turno"*.
        * **Imagen Ilustrada Opcional por Nota (`noteImage`):** Permitir subir una imagen desde el ordenador local (`<input type="file" accept="image/*">`) para cada nota (con botón **"Subir Imagen"** y **"Quitar Imagen"**). La imagen se redimensiona y comprime automáticamente en cliente con `<canvas>` (máximo `700px` de lado, `image/webp` o `image/jpeg` calidad `0.80`, `< 150 KB`) para viajar dentro de `MissionDefinition` y `PersistedGameState` sin saturar Supabase.
        * **Botón "✨ Redactar Nota con IA" en cada Nota:** Incluir junto al área de texto `storyText` un botón **"✨ Generar texto con IA"** que invoque `MissionStoryAiService.generateNoteStory(mission, note)` enviando el título de la misión, la historia principal (`story`), los objetivos y los efectos configurados en esa nota (ej. *"la salida por fin se abre"*, *"aparece una Abominación"*) para generar 1–2 párrafos estilo carta narrativa de Zombicide, con respaldo local automático si no hay conexión o API Key.
      * **Motor y Modal Narrativo en Partida (`GameStateService`, `AiDirectorService` & `features/hud/`):**
        * Evaluar disparadores de notas automáticamente al recoger objetivos o al pulsar **"Leer Nota"** en una casilla `NOTE`.
        * Al activarse una nota, aplicar sus `effects` (`isExitUnlocked = true`, etc.) y abrir un modal táctico (`activeNoteModal`, sincronizado con todos los jugadores) que muestre la **imagen ilustrada (`noteImage`)** en grande si existe, el relato `storyText` y un resumen destacado de los efectos activados (ej. *"La Salida ya está abierta"*), exigiendo `isExitUnlocked === true` para declarar `VICTORY` en `EXIT`.
        * En `AiDirectorService`, al inicio de cada Fase de Zombis, sumar `+1 noiseTokens` en cualquier zona que tenga un objetivo sin recoger con `emitsNoiseEachTurn === true`.
      * **Trampas Interactivas y Game Master en Notas (`MissionNote.trapConfig`):**
        * En `MissionEditorComponent`, permitir añadir a cualquier nota los nuevos efectos (**Cerrar todas las puertas**, **Invocar Game Master**, **Victoria al matar al Game Master**) y configurar opcionalmente una **Trampa / Reto** eligiendo entre los 6 tipos (`DISCARD_OR_WOUND`, `ALLY_ACTIONS_RESCUE`, `SELF_ROLL_LOCKS`, `ZONE_ACTIONS_RISK`, `ZONE_ROLL_KEY_RISK`, `KILL_LINKED_FATTY`) con sus parámetros numéricos (`targetCount`, `successRollMin`, `woundOnRollOne`).
        * En `GameStateService` y el panel de acciones del HUD, mostrar dinámicamente el botón de resolución de trampa cuando el superviviente activo esté afectado o en una zona con trampa sin resolver (ej. *"Forzar Cerrojo (4+)"*, *"Liberar Compañero"*, *"Buscar Llave (5+)"*, *"Cruzar Alambre"*), bloquear movimiento/acciones según corresponda y sincronizar `activeTraps` en Supabase.
        * En `AiDirectorService`, permitir que los zombis con `isGameMaster: true` abran puertas cerradas en su camino (activando el spawn de edificio correspondiente).
      * **Objetos Clave, Estaciones Fijas (TV) y Cuenta Atrás (`MissionNote` & `ZoneObjectiveConfig`):**
        * En `MissionEditorComponent`, permitir configurar en un objetivo: **Otorgar Objeto Clave** (`grantsKeyItemId`/`Name`), **Elección A/B al recoger** (conservar objeto vs. aturdir jefe 3 turnos), **Estación Fija en zona** (`isFixedStation`, requiriendo un objeto clave para activarse y disparando una `NOTE #N` al coincidir con un zombi), y en las notas añadir el efecto **`START_COUNTDOWN_DIE` (Cuenta atrás de 7 turnos)** y la regla **`allowPartialExitVictory`**.
        * En `GameStateService`, `AiDirectorService` y el HUD, gestionar el transporte/caída de objetos clave, el botón **"Reproducir / Activar Estación (1 acción)"**, la detección inmediata cuando un zombi entra en la zona lógica de una estación activa (disparando `NOTE #2`), el congelamiento de jefe durante `bossStunnedTurns > 0` y el widget de cuenta atrás en la cabecera superior.
      * **Ruido Remoto, Jefe Único Reincidente y Victoria al Cierre de Fase (`ZoneObjectiveConfig` & `MissionNote`):**
        * En `MissionEditorComponent`, permitir configurar en un objetivo: **Colocar N Fichas de Ruido Remotas** (`remoteNoiseTokensToPlace`, ej. `5`), **Invocar / Reactivar Jefe Único en Spawn #1** (`spawnsUniqueBossId` / `Name`), y en las reglas de victoria activar **"Evaluar salida al final de la Fase de Jugadores"** (`evaluateExitAtEndOfPlayerPhase`).
        * En `GameStateService` y `AiDirectorService`, activar el selector de casilla del tablero cuando `pendingRemoteNoiseAmount() > 0` para sumar esas fichas de ruido donde haga clic el jugador, y resolver `SPAWN_UNIQUE_BOSS_OR_ACTIVATE` creando la Abominación única en `spawnOrder === 1` o ejecutando su activación inmediata si ya estaba viva.
      * **Plantillas Rápidas de Objetivos y Notas Temáticas en el Editor (`MissionEditorComponent`):**
        * Añadir en el panel de configuración de Objetivos y en el de Notas de Escenario un selector **"⚡ Cargar Plantilla Rápida"** con presets preconfigurados listos para usar:
          * *Plantillas de Objetivo:*
            1. **Estándar (+5 XP):** Objetivo básico obligatorio (`color: 'RED'`, `xpReward: 5`).
            2. **Modulador de Voz (#08):** `+5 XP` y coloca `+5 fichas de ruido` en cualquier zona del tablero (`remoteNoiseTokensToPlace: 5`).
            3. **Máscara Blanca / Jefe Único (#05):** `+5 XP`, invoca a *La Abominación Asesina* en Spawn #1 o le da 1 activación extra (`spawnsUniqueBossId: 'killer_abomination'`).
            4. **Cinta VHS Maldita (#09):** `+5 XP`, elección A/B al recoger (conservar objeto clave `'cursed_tape'` o destruirla para aturdir al jefe 3 turnos).
            5. **Televisor / Estación Fija (#06):** `+5 XP`, estación permanente (`isFixedStation: true`) que requiere `'cursed_tape'` y dispara `NOTE #2` al coincidir con un zombi.
            6. **Suministros con Arma Macarra:** `+5 XP` y entrega un arma aleatoria o concreta del mazo Macarra (`isPimpWeapon: true`).
          * *Plantillas de Nota de Escenario:*
            1. **Apertura de Salida Clásica:** Desbloquea `EXIT` (`UNLOCK_EXIT`) y evalúa victoria al final de la Fase de Jugadores.
            2. **Cuenta Atrás Maldita (7 turnos):** Abre `EXIT` (`UNLOCK_EXIT`), activa dado de cuenta atrás (`START_COUNTDOWN_DIE`) y permite evacuación parcial (`allowPartialExitVictory`).
            3. **Protocolo Game Master:** Cierra todas las puertas (`CLOSE_ALL_DOORS`), invoca al *Game Master* (`SPAWN_GAME_MASTER`) y fija su muerte como victoria (`WIN_ON_GAME_MASTER_KILLED`).
            4. **Trampa de Equipo (La Balanza / Casco / Caja):** Preconfigura la trampa interactiva seleccionada con sus valores estándar.


  19. **Mecánica de Vehículos / Coches (`Vehicle`, `BoardComponent`, `CombatService` & `GameStateService`):**
      * **Editor de Misiones (`MissionEditorComponent`):** Añadir herramienta para colocar **Coche de Policía (`POLICE_CAR`)** o **Deportivo Macarra (`PIMP_MOBILE`)** en cualquier casilla de tipo `STREET`.
      * **Renderizado Visual (`ZoneMarkerComponent` & `BoardComponent`):** Mostrar el icono SVG del coche en su casilla con indicador de ocupación (`Conductor / Pasajeros`) y ocultar/agrupar dentro del vehículo las fichas de los supervivientes que vayan montados.
      * **Acciones en el HUD y Lógica de Juego (`GameStateService` & `CombatService`):**
        * Habilitar **Buscar en Coche** cuando el superviviente esté a pie en una casilla `STREET` con un coche y sin zombis.
        * Habilitar **Subir al Coche**, **Bajar del Coche** y **Cambiar a Conductor** (`1 acción`).
        * Habilitar **Conducir (1–2 zonas)** para el conductor (`1 acción`), moviendo el coche + ocupantes por calles conectadas, resolviendo tiradas de atropello (`4+` elimina zombis excepto Abominación y suma XP al conductor; `4+` hiere supervivientes a pie en la ruta) y generando `+1 ficha de ruido`.
        * En `AiDirectorService`, ignorar a los supervivientes que estén montados dentro de un coche al asignar heridas de zombis (aunque siguen contando como `+1` de ruido para atraer zombis).
  20. **Lista de Partidas Activas con Plazas Libres (`list_open_games` & `LobbyComponent`):**
      * **Servicio (`SupabaseSyncService`):** Implementar `fetchOpenGames()` invocando `supabase.rpc('list_open_games')` y guardando los resultados en un Signal `openGames = signal<OpenGameSummary[]>([])`.
      * **UI en `LobbyComponent`:** En la sección **"Unirse a Sala"** del Lobby (junto al input manual de código de 6 caracteres), mostrar un panel desplegable/lista **"Partidas Abiertas (Plazas Libres)"** con botón de **"Actualizar"**. Cada fila mostrará el código de sala (`room_code`), nombre de la misión, anfitrión, turno actual y plazas disponibles (`available_slots / total_survivors`), con un botón **"Unirse"** que invoque directamente `joinGame(room.room_code)` usando el nombre del jugador local.
    21. **Catálogo Ampliado de Misiones Oficiales (8 Nuevas Operaciones 6×6 y 9×9):**
      * Añadir **8 nuevas misiones oficiales predefinidas** (`isPredefined: true`) en `MissionService` (disponibles tanto en modo local como sembradas automáticamente para usuarios nuevos en Supabase), todas validadas con BFS (`MissionGeneratorService`), con historia narrativa en español (`story`) y aprovechando las distintas mecánicas del motor:
        1. **Operación Puente Roto (`6×6`, 4 supervivientes):** Tablero irregular con zonas inaccesibles (`VOID`) formando un puente estrecho, 2 coches de policía (`POLICE_CAR`) en la avenida y extracción al otro lado tras recoger 3 cajas de munición.
        2. **El Hospital Cuarentena (`6×6`, 4 supervivientes):** Gran complejo médico con salas agrupadas (`roomGroupId`), sorteo aleatorio de objetivo Azul y Verde (`randomizeBlueAndGreenObjectives`), puertas de seguridad Azul/Verde y objetivo narrativo *"Vial de Suero"* (`+10 XP`).
        3. **La Casa de los Juegos (`6×6`, 4 supervivientes):** Mansión llena de habitaciones cerradas con trampas interactivas (`TRAP_SELF_LOCKS`, `TRAP_ALLY_RESCUE`, `TRAP_KILL_SPAWNED_ZOMBIE`) y una **Nota #1** que invoca al *Game Master* (`WIN_ON_GAME_MASTER_KILLED`).
        4. **Última Emisión (`6×6`, 4 supervivientes):** Escenario narrativo con estación fija (*Torre de Radio*), cinta de transmisión, zombis atraídos por ruido y **Nota #2** con cuenta atrás de 7 turnos (`START_COUNTDOWN_DIE`) y evacuación parcial (`allowPartialExitVictory`).
        5. **Autopista del Infierno (`9×9`, 5 supervivientes):** Avenida larga de 9×9 con 2 coches de policía y 1 **Deportivo Macarra (`PIMP_MOBILE`)**, 4 zonas de aparición numeradas (`#1–#4`) y 4 objetivos dispersos en edificios laterales.
        6. **Noche de Halloween en el Suburbio (`9×9`, 6 supervivientes):** Barrio residencial amplio de 9×9 con 5 casas agrupadas (`roomGroupId`), objetivos ruidosos por turno (`emitsNoiseEachTurn`), *Modulador de Voz* (`+5 ruido remoto`), *Máscara Blanca* (Abominación única reincidente) y salida bloqueada hasta leer **Nota #1**.
        7. **El Búnker Subterráneo (`9×9`, 4 supervivientes):** Complejo de alta seguridad con pasillos en L (rodeados de `VOID`), interruptores Azul y Verde (`switchColor`), Cajas de Arma Macarra (`hasSearchChest`) y doble compuerta hacia `EXIT`.
        8. **Éxodo Total (`9×9`, 6 supervivientes):** Misión final épica en 9×9 con 3 plazas/edificios grandes agrupados, 4 spawns numerados, 5 objetivos obligatorios (incluyendo recompensas de *Cóctel Molotov* y *Rifle de Francotirador*) y evacuación masiva.
        9. **El Centro Comercial Abandonado (`6×6`, 4 supervivientes):** Gran galería comercial dividida en 4 tiendas agrupadas (`roomGroupId`), 3 Cajas de Arma Macarra (`hasSearchChest`), 2 spawns numerados y extracción tras saquear 4 cajas de provisiones.
        10. **Convoy Emboscado (`6×6`, 4 supervivientes):** Calle en forma de "L" rodeada de edificios en ruinas (`VOID`), 1 `POLICE_CAR` y 1 `PIMP_MOBILE` bloqueados entre barricadas, 3 objetivos de combustible/repuestos y huida en vehículo hacia `EXIT`.
        11. **La Comisaría Sitiada (`6×6`, 4 supervivientes):** Edificio policial central con armería cerrada por **Puerta Azul**, sorteo de objetivo Azul/Verde, objetivo recompensa *Escopeta Ultrarroja* y resistencia hasta alcanzar la azotea (`EXIT`).
        12. **El Pozo de las Sombras (`6×6`, 4 supervivientes):** Escenario de terror psicológico con trampas de zona (`ZONE_ROLL_KEY_RISK`, `ZONE_ACTIONS_RISK`, `DISCARD_OR_WOUND`), salida bloqueada al inicio y **Nota #1** que abre `EXIT` tras superar las pruebas.
        13. **Frecuencia Maldita (`6×6`, 4 supervivientes):** Laboratorio con 2 cintas señuelo y 1 cinta maestra (`grantsKeyItemId`), **Estación Fija** (`isFixedStation`) que al atraer un zombi dispara **Nota #2** con cuenta atrás de 7 turnos (`START_COUNTDOWN_DIE`) y evacuación parcial.
        14. **La Fábrica Química (`9×9`, 5 supervivientes):** Planta industrial de 9×9 con pasarelas estrechas sobre tanques (`VOID`), interruptores Azul y Verde (`switchColor`), 3 zonas de aparición y 4 viales de antídoto (`+10 XP` cada uno).
        15. **El Campus Universitario (`9×9`, 6 supervivientes):** Cuatro facultades agrupadas (`roomGroupId`) conectadas por patios abiertos, 4 objetivos de investigación con sorteo Azul/Verde, recompensas de *Cóctel Molotov* y *Rifle de Francotirador*, y 4 spawns numerados.
        16. **Noche de los Cuchillos Largos (`9×9`, 5 supervivientes):** Barrio residencial con objetivos ruidosos por turno (`emitsNoiseEachTurn`), *Modulador de Voz* (`+5 ruido remoto`), *Abominación Asesina* reincidente (`spawnsUniqueBossId`) y extracción al final de la Fase de Jugadores.
        17. **El Aeródromo Olvidado (`9×9`, 6 supervivientes):** Pista de aterrizaje despejada de 9×9 con hangares agrupados, 2 `POLICE_CAR` para cruzar la pista atropellando hordas, 4 balizas de navegación y avioneta de escape en `EXIT`.
        18. **La Cárcel de Alta Seguridad (`9×9`, 5 supervivientes):** Módulos de celdas agrupados, puertas de seguridad Azul y Verde controladas por interruptores remotos, trampa de celda cerrada (`ALLY_ACTIONS_RESCUE`), **Nota #1** que cierra todas las puertas (`CLOSE_ALL_DOORS`) e invoca al *Game Master*.
        19. **El Metro Colapsado (`9×9`, 4 supervivientes):** Túneles subterráneos irregulares con muros de derrumbe (`VOID`), andenes agrupados, visibilidad reducida por puertas cerradas, 3 cajas de explosivos y salida a la superficie.
        20. **Apocalipsis en Dead Sector (`9×9`, 6 supervivientes):** Escenario definitivo de 9×9 que combina 2 vehículos (`POLICE_CAR` + `PIMP_MOBILE`), 4 spawns numerados (`#1–#4`), sorteo de objetivos Azul/Verde, Cajas de Arma Macarra, 5 objetivos narrativos y extracción total del escuadrón.
  22. **Rol de Superusuario (`isSuperAdmin`) y Edición de Misiones Oficiales:**
      * **Detección al Iniciar Sesión (`SupabaseSyncService` / `MissionService`):** Al autenticar al usuario, consultar `public.is_super_admin()` (o `select user_id from public.app_admins where user_id = auth.uid()`) y exponer un Signal `isSuperAdmin = signal(false)`.
      * **Permisos en Lobby y Editor (`LobbyComponent` & `MissionEditorComponent`):**
        * Si `isSuperAdmin()` es `true`, mostrar un badge **`👑 SUPERUSUARIO`** en el Lobby y habilitar el botón **"✏️ Editar Oficial"** directamente en cada misión de la pestaña **Oficiales** (manteniendo también **"Clonar"**).
        * Al guardar una misión oficial (`mission.isPredefined === true`) siendo superusuario, invocar la RPC `admin_upsert_official_mission(...)` para actualizar la misión oficial en Supabase para todos los usuarios.
  23. **Pestañas de Lotes de Supervivientes en el Lobby y Mecánicas del Lote Halloween (`LobbyComponent`, `CombatService`, `BoardService` & `GameStateService`):**
      * **Pestañas de Lotes en el Lobby (`STANDARD` / `HALLOWEEN`):** Organizar el catálogo de supervivientes del Lobby en pestañas (`Estándar`, `Halloween`), permitiendo reclamar personajes de distintas pestañas para formar un mismo equipo mixto.
      * **Implementación de Mecánicas Halloween:**
        * **`HALLOWEEN_HUNTER` y `SLAYER_MELEE_ABOM` (`CombatService`):** Sumar `+1` dado si la zona objetivo contiene una Abominación; sumar `+1` daño cuerpo a cuerpo 1/turno con *Cazavampiros* contra zonas con Abominación.
        * **`SLIPPERY` y `BAT_FORM` (`BoardService`):** Con *Escurridizo*, coste de escape `0` por zombis; con *Forma de murciélago*, permitir 1 movimiento gratuito de hasta 2 zonas lógicas por turno ignorando zombis.
        * **`SHOVE`, `TAUNT`, `CHARGE` y `BLOODLUST_MELEE` (`GameStateService`):** Botones de acción en el HUD para empujar zombis de la casilla a una adyacente abierta (`SHOVE`), atraer zombis visibles adyacentes (`TAUNT`), moverse gratis hacia zombis (`CHARGE`) o moverse + atacar cuerpo a cuerpo gratis (`BLOODLUST_MELEE`).
        * **`FINAL_TWIST` y `IS_THAT_ALL_YOU_VE_GOT` (`GameStateService` & `AiDirectorService`):** Activar escudo 1/partida de *Crop-Top Ray* (inmune a ataques en Fase de Zombis) y permitir descartar 1 carta del inventario para prevenir 1 herida.
        * **`NOISE_MASTER` y `TOTALLY_BAKED` (`GameStateService`):** Conceder 3 acciones de ruido gratuitas/turno + desplazamiento de fichas de ruido al *Charlatán del Cine*, y ejecutar la tirada automática `1d6` al iniciar el turno de *El Zampabollos* (`1` = búsqueda obligatoria si es posible; `5+` = `+1` acción gratuita).
        * **`REGENERATION`, `SUPER_STRENGTH`, `LOW_PROFILE`, `HOARD` y `POINT_BLANK`:** Curar `+1 PV` al final de ronda (`REGENERATION`), elevar daño base cuerpo a cuerpo a mínimo 2 (`SUPER_STRENGTH`), ignorar fuego amigo (`LOW_PROFILE`), ampliar mochila a 4 huecos (`HOARD`) y permitir disparo a rango `0` ignorando prioridad de blancos (`POINT_BLANK`).
      * **Ampliación Lote Halloween (Supervivientes 6–9):**
        * **`NOT_UP_THE_STAIRS` (*Reina del Grito*):** Permitir 1 movimiento gratuito/turno siempre que la casilla destino no sea `BUILDING`; si va a morir (`hp <= 0`) y `!notUpTheStairsSaveUsed`, dejarla a `1 PV`, marcar `notUpTheStairsSaveUsed = true` y desplazarla 1 zona válida ignorando zombis.
        * **`SMELL_MY_FINGER`, `SNIPER` y `HIT_AND_RUN` (*Agente «Especial»*):** Botón 1/partida (`1 acción`) para aturdir 1 Abominación de su zona (`stunnedTurnsRemaining = 1` en `AiDirectorService`); permitir elegir blanco a distancia con cualquier arma (`SNIPER`) y otorgar 1 movimiento gratuito tras matar al menos 1 zombi en un ataque (`HIT_AND_RUN`).
        * **`HIDE_AND_SEEK` y `TOUGH` (*La Novia*):** Botón al final de su turno en `BUILDING` sin zombis ni ruido para activar `isHidden = true` (ignorada por `AiDirectorService` hasta que ejecute una acción), y bloqueo automático de la 1.ª herida recibida en cada Fase de Zombis (`TOUGH`).
        * **`INTO_THE_BEYOND`, `MEDIC`, `BORN_LEADER` y `LIFESAVER` (*La Médium*):** Si cae a `0 PV`, transformarla en `isGhost = true` (`maxActions: 3`, sin contar como muerta en la condición de derrota ni en `EXIT`, inmune a zombis, con `SLIPPERY` y acción 1/turno de dar `+1` acción gratuita a un aliado en su zona), además de implementar las acciones de apoyo `MEDIC` (curar 1 PV), `BORN_LEADER` (ceder 1 acción) y `LIFESAVER` (rescate con movimiento).
  24. **Catálogo Global en Nube y Editor de Supervivientes para Superusuario (`SurvivorCatalogService` & `SurvivorEditorComponent`):**
      * **Carga Híbrida (`SurvivorCatalogService`):** Al iniciar sesión, consultar `public.survivor_catalog` y fusionar los registros con el catálogo local estático (priorizando la versión editada en Supabase cuando coincida el `id`). Si no hay conexión o sesión, usar `SURVIVOR_CATALOG` local. Si el superusuario pulsa **"🔄 Sincronizar Catálogo Base a Nube"**, subir los personajes estáticos iniciales a `survivor_catalog`.
      * **Acceso Exclusivo Superusuario (`isSuperAdmin()`):** En el Lobby (junto a la selección de supervivientes), mostrar el botón **"🧬 Editor de Supervivientes"** y un botón **"✏️ Editar"** en cada tarjeta únicamente cuando `isSuperAdmin()` sea `true`.
      * **Funcionalidades de `SurvivorEditorComponent` (< 200 líneas por archivo):**
        1. **Crear / Editar / Clonar:** Permitir editar cualquier superviviente existente o pulsar **"📋 Clonar como plantilla"** para duplicar sus estadísticas, retrato y árbol de habilidades bajo un nuevo `id`.
        2. **Campos Editables y Generación de Biografía con IA (`MissionStoryAiService`):** Nombre (`name`), título/rol (`roleTitle`), historia/biografía (`story`), puntos de vida máximos (`maxHp`), arma inicial (`startingWeaponId`), **Pestaña / Lote** (`packId`: `'STANDARD'`, `'HALLOWEEN'` o etiqueta personalizada) y **Árbol de Habilidades completo** (seleccionando habilidades del catálogo `SKILL_CATALOG` para rasgos pasivos, `BLUE`, `YELLOW`, `ORANGE` y `RED`).
           * Junto al área de texto **"Historia / Biografía (`story`)"**, incluir el botón **"✨ Generar Biografía con IA"** que invoque `MissionStoryAiService.generateSurvivorStory(survivorDraft)` enviando como contexto el nombre, rol, lote temático, arma inicial y habilidades elegidas para redactar 2 párrafos inmersivos en español estilo *Zombicide* (usando `gemini-3.5-flash-lite` desde `localStorage` y respaldo narrativo local).

        3. **Retrato para Ficha de Tablero (`avatarImage`) con Compresión Adaptativa:** Subir una imagen local (`<input type="file" accept="image/*">`), dibujarla en `<canvas>` sobre fondo oscuro (`#0f172a` para evitar pérdida de transparencia al convertir PNG) y aplicar un **bucle de compresión adaptativa** (`image/webp` y respaldo `image/jpeg`, reduciendo progresivamente calidad `0.82 -> 0.45` y dimensiones `160px -> 128px -> 96px` hasta garantizar que el Data URL resultante pese menos de `60 KB`), mostrando vista previa en vivo de la ficha circular.
  25. **Modal de Glosario Completo de Habilidades (`SkillGlossaryModalComponent`):**
      * **Componente Reutilizable (`features/hud/skill-glossary-modal/`):** Crear un componente standalone (< 200 líneas por archivo) que liste **todas las habilidades definidas en `SKILL_CATALOG`** (incluyendo las habilidades base y las del Lote Halloween), con:
        * **Buscador y Filtro por Categoría:** Input rápido de búsqueda por nombre/descripción y filtros por tipo (*Todas*, *Combate*, *Movimiento / Sigilo*, *Acciones Gratuitas*, *Especiales / Halloween*).
        * **Ficha de Habilidad:** Muestra el nombre en español, su identificador técnico sutil y la explicación completa de su efecto mecánico en partida.
      * **Accesible desde Lobby y Editor de Supervivientes:**
        1. En `LobbyComponent` (en la cabecera de selección de supervivientes): Añadir el botón **"📘 Glosario de Habilidades"**.
        2. En `SurvivorEditorComponent` (junto al configurador del árbol de habilidades): Añadir el botón **"📘 Ver Glosario de Habilidades"** para consultar fácilmente qué hace cada habilidad antes de asignarla a un personaje.
  26. **Catálogo Global en Nube y Editor de Enemigos para Superusuario (`ZombieCatalogService` & `ZombieEditorComponent`):**
      * **Carga Híbrida (`ZombieCatalogService`):** Al iniciar sesión, consultar `public.zombie_catalog` y fusionar los registros con el catálogo local estático (incluyendo variantes preconfiguradas de respaldo como *Caminante*, *Caminante Tóxico*, *Caminante Descarnado*, *Caminante Blindado*, *Corredor*, *Gordo*, *Perros Zombi*, *Cuervos Zombi* y *Abominación*). Si no hay conexión o sesión, usar el catálogo local estático. Incluir botón **"🔄 Sincronizar Enemigos Base a Nube"** para el superusuario.
      * **Acceso Exclusivo Superusuario (`isSuperAdmin()`):** En el Lobby (junto al botón de Editor de Supervivientes), mostrar el botón **"🧟 Editor de Enemigos"** únicamente cuando `isSuperAdmin()` sea `true`.
      * **Funcionalidades de `ZombieEditorComponent` (< 200 líneas por archivo):**
        1. **Crear / Editar / Clonar:** Permitir editar cualquier enemigo existente o pulsar **"📋 Clonar como plantilla"** para duplicar su ficha bajo un nuevo `id`.
        2. **Ficha Configurable:** Nombre (`name`), arquetipo base (`type`), descripción (`description`), PV máximos (`maxHp`), acciones por turno (`actionsPerTurn`), daño mínimo requerido (`minDamageRequired`), recompensa XP (`xpReward`), peso de aparición (`spawnWeight`), color de badge, retrato/icono comprimido (`avatarImage` `< 60 KB` con compresión adaptativa) y selector de **Habilidades Especiales (`ZombieAbilityId`)**.
      * **Integración en Motor y Tablero (`AiDirectorService`, `CombatService` & `BoardComponent`):**
        * En `AiDirectorService`, generar enemigos usando las variantes activas de `ZombieCatalogService` (respetando `spawnWeight`), ejecutar hasta `actionsPerTurn` pasos (ej. 3 acciones para *Perros Zombi*) y permitir atravesar muros/puertas cerradas si tiene `IGNORE_WALLS_MOVEMENT` (*Cuervos*).
        * En `CombatService`, aplicar `TOXIC_SPLASH`, `RANGED_IMMUNE`, `ARMORED_RANGED`, `LOW_TARGET_PRIORITY` y `MOLOTOV_RESISTANT`.
        * En `BoardComponent`, agrupar los enemigos por `catalogId ?? type` mostrando su icono/retrato, color y contador `×N`.
      * **Configuración de Horda / Enemigos Permitidos por Misión (`allowedEnemyIds`):**
        * En `MissionEditorComponent` (sección de configuración general de la misión), añadir un selector múltiple de **Variantes de Enemigos Activas** leyendo dinámicamente el catálogo de `ZombieCatalogService` (con botones rápidos **"Todos los enemigos"**, **"Solo Clásicos"** y selección individual mediante checkboxes/píldoras para crear escenarios temáticos, ej. solo *Perros Zombi* y *Cuervos Zombi*, o *Caminantes Tóxicos*).
        * Al iniciar la partida en `GameStateService`, guardar `allowedEnemyIds` dentro de `missionMeta` para que se sincronice en multijugador y se conserve al pulsar *Deshacer*.
        * En `AiDirectorService`, filtrar las variantes elegibles en el **Spawn** (tanto al abrir edificios como en las `SPAWN_ZONE`) utilizando `missionMeta.allowedEnemyIds` (si está definido y no vacío), respetando el `spawnWeight` de cada variante seleccionada.
      * **Colocación Manual de Enemigos Iniciales en Casillas (`initialZombies`):**
        * En `MissionEditorComponent`, permitir añadir, incrementar/reducir cantidad (`+` / `-`) o arrastrar (*Drag & Drop*) **enemigos precolocados (`InitialZombiePlacement`)** elegidos del catálogo `ZombieCatalogService` (ej. `1 Abominación`, `2 Perros Zombi`, `3 Caminantes Tóxicos`) sobre cualquier casilla jugable (`type !== 'VOID'`).
        * Mostrar una badge con el icono/color y cantidad (`×N`) en la casilla del editor. Al iniciar la partida en `GameStateService`, instanciar cada enemigo con `crypto.randomUUID()`, su `hp` según `ZombieCatalogService` y su `catalogId` correspondiente (respetando la niebla de guerra si está dentro de un edificio cerrado).
  27. **Panel de Gestión Global de Partidas para Superusuario (`admin_list_all_games` & `admin_delete_game`):**
      * **Servicio (`SupabaseSyncService`):** Implementar `adminFetchAllGames()` (invocando `supabase.rpc('admin_list_all_games')` y guardando el resultado en un Signal `adminGames = signal<AdminGameSummary[]>([])`) y `adminDeleteGame(gameId)` (invocando `supabase.rpc('admin_delete_game', { p_game_id: gameId })`).
      * **UI Exclusiva Superusuario en el Lobby (`LobbyComponent` o subcomponente `LobbyAdminGamesComponent` < 200 líneas):**
        * Mostrar un botón/panel **"🛡️ Gestionar Todas las Partidas"** visible **únicamente** cuando `isSuperAdmin()` sea `true`.
        * Listar todas las salas registradas en `public.games` con filtro rápido por estado (*Todas*, *En Curso*, *Finalizadas*), mostrando código de sala (`room_code`), misión, estado/fase, turno, jugadores conectados y última actividad.
        * Incluir botón **"🔄 Actualizar"** y botón **"🗑️ Eliminar Sala"** con diálogo de confirmación antes de borrar definitivamente la sala.
        * **Entrar como Espectador / Jugador desde el Panel Admin (`admin_join_game`):** Añadir en cada fila del listado global un botón **"👁️ Entrar / Observar"** que invoque `SupabaseSyncService.adminJoinGame(game.game_id, game.room_code)` (registrando al superusuario en `game_players` con `controlled_survivor_ids = '{}'` para superar las políticas RLS sin expulsar a ningún jugador). Al entrar a la sala, el superusuario visualiza el tablero en tiempo real en **modo espectador** (con banner `"👑 MODO ESPECTADOR ADMIN"`) y puede reclamar libremente cualquier superviviente sin asignar (o tomar el control de uno inactivo) si desea jugar.
        * **Filtrado Estricto de Supervivientes al Iniciar Partida (Tarea 3):** Al pulsar **"Entrar al Tablero"** desde la sala de espera, el estado activo (`state.survivors` y `state.turnOrder`) debe contener **exclusivamente los supervivientes reclamados/asignados al equipo de la misión** (máximo `mission.survivorCount`, ej. 2 supervivientes), descartando por completo el resto del catálogo (`17` personajes) para que nunca aparezcan en el tablero ni en el orden de turnos.
        * **Acceso Directo al Tablero en Modo Espectador y Salida Segura (`admin_join_game`):** Al pulsar **"👁️ Entrar / Observar"** en una partida activa desde el panel de superusuario, navegar **directamente al tablero** (sin detenerse en el lobby de selección de personaje ni exigir reclamar supervivientes). Durante la partida, si el usuario está en modo espectador (`controlledSurvivorIds.length === 0`), mostrar el banner `"👑 MODO ESPECTADOR (SUPERUSUARIO)"` y un botón **"Salir de Observador"** que ejecute `leaveGame()` y vuelva al Lobby sin modificar `games.state` ni afectar a los jugadores activos.
        * **Layout Vertical de Botones en Tarjetas Admin (`LobbyAdminGamesComponent`):** Disponer los botones **"Entrar / Observar"** y **"Eliminar Sala"** en una columna vertical (`display: flex; flex-direction: column; justify-content: space-between; align-self: stretch;`) dentro de cada tarjeta para evitar que desborden el ancho del panel.


---

## 6. Instrucciones para GitHub Copilot
1. Usa **Angular Signals** (`signal`, `computed`, `effect`) para toda la reactividad; evita `BehaviorSubject` innecesarios.
2. Mantén la lógica de reglas pura dentro de los servicios (`BoardService`, `CombatService`) y deja los componentes solo para presentación e interacción UI.
3. Añade comentarios JSDoc en funciones complejas (como cálculo de Línea de Visión y Pathfinding).
4. Escribe toda la interfaz de usuario (textos, botones, logs) en **Español**, pero mantén el código (variables, clases, métodos) en **Inglés**.
5. **Modularidad de Componentes y CSS:** Mantén cada componente HTML/CSS por debajo de **200 líneas**. Divide tanto el HUD (`hud-team-panel`, `hud-active-panel`, `hud-modals`, `game-header`) como el Lobby (`lobby-survivor-card`, `lobby-leaderboard`, `lobby-auth`) en subcomponentes standalone pequeños con estilos propios, y centraliza los botones, badges y variables de color en `src/styles.css` para evitar duplicar CSS.
* `features/board/`: Componentes visuales del tablero (`board.component`), marcadores gráficos SVG (`zone-marker.component`), casillas (zonas), fichas de supervivientes y zombis.

---

## 7. Migración a Supabase y datos necesarios

### Cambios de diseño
* Sustituir llamadas REST manuales y cabecera `x-room-code` por el cliente oficial de Supabase.
* Sustituir el campo `players` JSONB por la tabla relacional `game_players`, vinculada a `auth.uid()` y con clave primaria `(game_id, user_id)`.
* Conservar `games.state` como JSONB para permitir iteración rápida de la simulación, pero controlar las escrituras con RPC atómicas y `version`.
* Sustituir el polling exclusivo por Realtime Postgres Changes; mantener polling solo como mecanismo de resiliencia.
* Sustituir el identificador `sessionStorage` como identidad por Supabase Auth; `playerId` puede ser el `auth.uid()` devuelto por la sesión.
* Mantener prohibida cualquier API, tabla o bucket de administración con la clave `service_role`.

### Dependencias previstas
* Instalar `@supabase/supabase-js` en el proyecto Angular.
* Configurar `src/environments/environment.ts` y, para build de GitHub Pages, variables de entorno o reemplazos de compilación que aporten `supabaseUrl` y la clave pública.
* No introducir la `service_role_key` en código Angular ni variables públicas.

### Configuración requerida en el proyecto Supabase
1. Crear las tablas `games` y `game_players` con el SQL de la sección 3.8.
2. Crear las RPC `create_game`, `join_game`, `claim_survivor`, `leave_game` y `update_game_state`.
3. Habilitar Supabase Auth y al menos un proveedor compatible (Email/Password para una primera versión).
4. Activar Realtime para `public.games` y configurar Presence en el canal de sala.
5. Configurar RLS y desactivar permisos directos de escritura para el usuario `authenticated`, salvo en RPC `SECURITY INVOKER` correctamente protegidas.
6. Añadir una URL permitida en **Authentication > URL Configuration** para `localhost` y el dominio de GitHub Pages.
7. Si se usa Supabase Realtime con Realtime Authorization, habilitar la publicación y las políticas necesarias para que solo miembros autenticados reciban cambios.

### Datos que el usuario debe proporcionar
* URL del proyecto Supabase, por ejemplo `https://<project-ref>.supabase.co`.
* Clave pública `publishable` o `anon` del proyecto.
* Confirmación del método de autenticación inicial: Email/Contraseña, magic link, OAuth o invitación sin autenticación.
* Política de usuario para nombres visibles y baja de salas.

### Qué puede quedar sin datos adicionales
* El esquema y las funciones pueden diseñarse sin nombres reales ni decisiones finales de UI.
* El estado de partida (`state`), las reglas de juego y el árbol de habilidades continúan representándose con los modelos TypeScript actuales.

### Criterios de aceptación
* Un usuario autenticado solo puede crear una sala y convertirse en miembro de ella.
* Solo miembros autenticados pueden leer o modificar una sala.
* Dos jugadores no pueden reclamar el mismo superviviente.
* Dos acciones simultáneas con la misma versión producen un conflicto, no dos escrituras silenciosas.
* Realtime refleja una revisión nueva en los navegadores participantes.
