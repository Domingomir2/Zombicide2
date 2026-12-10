import type { NoteTrapConfig, ZoneObjectiveConfig } from '../models/board.models';
import { MOLOTOV, SNIPER_RIFLE } from '../models/card.models';
import type { MissionNote, NoteEffectType } from '../models/game.models';
import type { MissionDefinition } from '../models/multiplayer.models';
import type { MissionGeneratorService } from './mission-generator.service';
import {
  buildOfficialMission,
  cellId,
  defaultVictoryRules,
  makeNote,
  makeObjective,
  narrative,
  type MissionCell,
  type MissionDetails,
  type ObjectivePlacement,
  type OfficialMapPlan,
} from '../data/official-mission-builder';

const bridgeVoidCells = (): MissionCell[] => {
  const passageCells: MissionCell[] = [
    [1, 2], [2, 1], [3, 1], [2, 2], [3, 2],
    [4, 2], [2, 3], [3, 3], [2, 4], [3, 4],
  ];
  const passage = new Set(passageCells.map(cellId));
  return Array.from({ length: 36 }, (_, index): MissionCell => [
    index % 6,
    Math.floor(index / 6),
  ]).filter((cell) => !passage.has(cellId(cell)));
};

export function createAdditionalOfficialMissions(
  generator: MissionGeneratorService,
): MissionDefinition[] {
  const missions = [
    createBrokenBridgeMission(generator),
    createQuarantineHospitalMission(generator),
    createHouseOfGamesMission(generator),
    createLastBroadcastMission(generator),
    createHighwayMission(generator),
    createHalloweenMission(generator),
    createUndergroundBunkerMission(generator),
    createTotalExodusMission(generator),
  ];
  return missions;
}

function createBrokenBridgeMission(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'operacion-puente-roto',
    missionKey: 'operacion-puente-roto',
    name: 'Operación Puente Roto',
    description: narrative(
      'El puente elevado es la única ruta entre el puesto de evacuación y el depósito de suministros. Los derrumbes han dejado el asfalto reducido a una franja estrecha, rodeada por un vacío infranqueable.',
      'Dos coches patrulla siguen abandonados en la avenida. Recuperad las tres cajas y cruzad hasta la salida antes de que la estructura ceda.',
    ),
    story: narrative(
      'La radio del puesto repite una orden entre interferencias: no esperarán a otro convoy. Las cajas de munición del otro lado son la última oportunidad para mantener la línea.',
      'El viento sacude las placas sueltas y los muertos avanzan desde ambas orillas. Nadie puede quedarse atrás cuando el puente empiece a caer.',
    ),
    objective: 'Recupera los tres suministros y evacúa al equipo.',
    difficulty: 'ORANGE',
    survivorCount: 4,
    gridSize: 6,
    victoryRules: defaultVictoryRules(),
  };
  const cells: MissionCell[] = [[2, 1], [3, 1], [2, 3]];
  return buildOfficialMission(generator, details, {
    gridSize: 6,
    start: [1, 2],
    exit: [4, 2],
    voidCells: bridgeVoidCells(),
    objectives: cells.map((cell, index) => ({
      cell,
      config: makeObjective(`Caja de suministros ${index + 1}`, '📦'),
    })),
    spawns: [{ cell: [2, 4] }, { cell: [3, 4] }],
    vehicles: [
      { cell: [2, 2], type: 'POLICE_CAR', name: 'Patrulla del puente 1' },
      { cell: [3, 2], type: 'POLICE_CAR', name: 'Patrulla del puente 2' },
    ],
  });
}

function createQuarantineHospitalMission(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'hospital-cuarentena',
    missionKey: 'hospital-cuarentena',
    name: 'Hospital Cuarentena',
    description: narrative(
      'El hospital quedó aislado después de que la cuarentena se rompiera por dentro. Las salas médicas están conectadas por puertas de seguridad y los generadores de emergencia aún responden a sus códigos de color.',
      'Encontrad el Vial de Suero y reunid las muestras restantes. La salida de ambulancias está al otro lado del complejo.',
    ),
    story: narrative(
      'La doctora Salas dejó un mensaje en el sistema interno: el suero no curará a todo el mundo, pero puede frenar la infección mientras llega ayuda.',
      'Las puertas azules y verdes separan las alas de aislamiento. La energía falla a intervalos y cada alarma atrae más infectados hacia los pasillos.',
    ),
    objective: 'Recupera el Vial de Suero y alcanza la salida.',
    difficulty: 'ORANGE',
    survivorCount: 4,
    gridSize: 6,
    victoryRules: { ...defaultVictoryRules(), randomizeBlueAndGreenObjectives: true },
  };
  return buildOfficialMission(generator, details, {
    gridSize: 6,
    start: [0, 0],
    exit: [5, 5],
    rooms: [
      { id: 'hospital-emergencias', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'hospital-aislamiento-azul', cells: [[3, 1], [4, 1], [3, 2], [4, 2]] },
      { id: 'hospital-laboratorio', cells: [[1, 3], [2, 3], [1, 4], [2, 4]] },
      { id: 'hospital-aislamiento-verde', cells: [[3, 3], [4, 3], [3, 4], [4, 4]] },
    ],
    objectives: [
      { cell: [1, 1], config: makeObjective('Vial de Suero', '🧪', { xpReward: 10 }) },
      { cell: [4, 1], config: makeObjective('Muestra de tejido', '🧫') },
      { cell: [1, 4], config: makeObjective('Antibióticos', '💊') },
    ],
    spawns: [{ cell: [0, 2] }, { cell: [5, 2] }],
    doorColors: [
      { first: [2, 0], second: [2, 1], color: 'BLUE' },
      { first: [3, 5], second: [3, 4], color: 'GREEN' },
    ],
  });
}

function createHouseOfGamesMission(generator: MissionGeneratorService): MissionDefinition {
  const trapEffects: NoteEffectType[] = ['TRIGGER_TRAP'];
  const details: MissionDetails = {
    id: 'la-casa-de-los-juegos',
    missionKey: 'la-casa-de-los-juegos',
    name: 'La Casa de los Juegos',
    description: narrative(
      'La mansión del coleccionista es un laberinto de habitaciones cerradas. Cada sala esconde un mecanismo distinto y las notas del anfitrión convierten la exploración en una partida mortal.',
      'Encontrad las pruebas y despejad la ruta hasta la salida. No todas las puertas conducen a un premio.',
    ),
    story: narrative(
      'El anfitrión transmitió las reglas por los altavoces poco antes de desaparecer: quien llegue al final tendrá una oportunidad de marcharse.',
      'Cuando se active la primera nota, el Game Master entrará en escena. Si cae, la casa reconocerá el final de la partida; hasta entonces, las trampas seguirán activas.',
    ),
    objective: 'Sobrevive a las pruebas y derrota al Game Master.',
    difficulty: 'RED',
    survivorCount: 4,
    gridSize: 6,
    victoryRules: defaultVictoryRules(),
  };
  const notes = [
    makeNote(
      'house-games-note-1', 1, 'La partida comienza',
      'El Game Master ha entrado en la casa. Derrotarlo es la única forma de terminar la partida.',
      'ON_ZONE_INTERACT', ['SPAWN_GAME_MASTER', 'WIN_ON_GAME_MASTER_KILLED'],
      { targetZoneId: cellId([2, 1]) },
    ),
    makeNote(
      'house-games-note-2', 2, 'El casco de cerrojos',
      'Los cerrojos bloquean el paso. Fuerza tres con una tirada de 4 o más.',
      'ON_ZONE_INTERACT', trapEffects,
      {
        targetZoneId: cellId([3, 1]),
        trapConfig: {
          mechanism: 'SELF_ROLL_LOCKS', targetCount: 3, successRollMin: 4, blocksMovement: true,
        },
      },
    ),
    makeNote(
      'house-games-note-3', 3, 'La caja de cristal',
      'Un compañero ha quedado atrapado. Los demás deberán gastar cuatro acciones para liberarlo.',
      'ON_ZONE_INTERACT', trapEffects,
      {
        targetZoneId: cellId([2, 4]),
        trapConfig: {
          mechanism: 'ALLY_ACTIONS_RESCUE', targetCount: 4,
          blocksMovement: true, blocksAllActions: true,
        },
      },
    ),
    makeNote(
      'house-games-note-4', 4, 'El guardián de la casa',
      'El Gordo vinculado a esta trampa no dejará pasar a nadie. Elimínalo para resolverla.',
      'ON_ZONE_INTERACT', trapEffects,
      {
        targetZoneId: cellId([3, 4]),
        trapConfig: { mechanism: 'KILL_LINKED_FATTY', targetCount: 1 },
      },
    ),
  ];
  return buildOfficialMission(generator, details, {
    gridSize: 6,
    start: [0, 0],
    exit: [5, 5],
    rooms: [
      { id: 'juegos-salon', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'juegos-galeria', cells: [[3, 1], [4, 1], [3, 2], [4, 2]] },
      { id: 'juegos-sotano', cells: [[1, 3], [2, 3], [1, 4], [2, 4]] },
      { id: 'juegos-taller', cells: [[3, 3], [4, 3], [3, 4], [4, 4]] },
    ],
    objectives: [
      { cell: [1, 2], config: makeObjective('Premio del salón', '🎲') },
      { cell: [4, 2], config: makeObjective('Premio de la galería', '🎲') },
      { cell: [4, 4], config: makeObjective('Premio del anfitrión', '🎲') },
    ],
    spawns: [{ cell: [0, 2] }, { cell: [5, 2] }],
    notes,
  });
}

function createLastBroadcastMission(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'ultima-emision',
    missionKey: 'ultima-emision',
    name: 'Última Emisión',
    description: narrative(
      'La torre de radio es el único punto con alcance suficiente para pedir una evacuación. El equipo debe recuperar una batería, activar la estación fija y sostener la señal mientras los zombis convergen.',
      'La salida está sellada hasta que la transmisión de emergencia llegue a la frecuencia correcta.',
    ),
    story: narrative(
      'La operadora Vega continúa hablando desde una frecuencia débil. Ha dejado una batería de repuesto cerca del acceso y pide que no se interrumpa la emisión.',
      'Cuando un zombi alcance la torre, el mecanismo de seguridad iniciará una cuenta atrás de siete turnos. La evacuación parcial será la única opción para quienes sigan en pie.',
    ),
    objective: 'Activa la Torre de Radio y evacúa al mayor número posible.',
    difficulty: 'ORANGE',
    survivorCount: 4,
    gridSize: 6,
    victoryRules: {
      ...defaultVictoryRules(),
      allowPartialExitVictory: true,
      evaluateExitAtEndOfPlayerPhase: true,
    },
    exitStartsLocked: true,
  };
  return buildOfficialMission(generator, details, {
    gridSize: 6,
    start: [0, 0],
    exit: [5, 5],
    rooms: [
      { id: 'emision-archivo', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'emision-torre', cells: [[3, 1], [4, 1], [3, 2], [4, 2]] },
      { id: 'emision-generador', cells: [[1, 3], [2, 3], [1, 4], [2, 4]] },
      { id: 'emision-control', cells: [[3, 3], [4, 3], [3, 4], [4, 4]] },
    ],
    objectives: [
      {
        cell: [2, 2],
        config: makeObjective('Batería de transmisión', '🔋', {
          grantsKeyItemId: 'radio_battery',
          grantsKeyItemName: 'Batería de transmisión',
        }),
      },
      {
        cell: [3, 2],
        config: makeObjective('Torre de Radio', '📻', {
          isFixedStation: true,
          requiredKeyItemIdToActivate: 'radio_battery',
          triggersNoteNumberOnZombie: 2,
        }),
      },
    ],
    spawns: [{ cell: [0, 2] }, { cell: [5, 2] }],
    notes: [
      makeNote(
        'ultima-emision-note-2', 2, 'Cuenta atrás de evacuación',
        'La señal está activa, pero el protocolo de emergencia ha comenzado. Quedan siete turnos.',
        'ON_STATION_WITH_ZOMBIE', ['UNLOCK_EXIT', 'START_COUNTDOWN_DIE'],
      ),
    ],
  });
}

function createHighwayMission(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'autopista-del-infierno',
    missionKey: 'autopista-del-infierno',
    name: 'Autopista del Infierno',
    description: narrative(
      'La autopista se extiende entre edificios laterales y vehículos abandonados. Los cuatro accesos están infestados, pero la avenida central aún permite avanzar a pie o en coche.',
      'Recuperad los suministros de los edificios y llegad a la salida del extremo sur antes de que el convoy quede rodeado.',
    ),
    story: narrative(
      'Un mensaje automático anuncia que el túnel se cerrará al anochecer. Dos patrullas y un deportivo macarra permanecen en la calzada, con los depósitos todavía llenos.',
      'El equipo de mantenimiento dejó cajas de herramientas en los locales de la avenida. Cada parada cuesta tiempo, pero abandonar la autopista sin ellas puede ser peor.',
    ),
    objective: 'Recoge los cuatro suministros y alcanza la salida.',
    difficulty: 'ORANGE',
    survivorCount: 5,
    gridSize: 9,
    victoryRules: defaultVictoryRules(),
  };
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    rooms: [
      { id: 'autopista-local-norte', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'autopista-local-sur', cells: [[1, 5], [2, 5], [1, 6], [2, 6]] },
      { id: 'autopista-taller-norte', cells: [[6, 1], [7, 1], [6, 2], [7, 2]] },
      { id: 'autopista-taller-sur', cells: [[6, 5], [7, 5], [6, 6], [7, 6]] },
    ],
    objectives: [
      { cell: [1, 1], config: makeObjective('Caja de repuestos norte', '🧰') },
      { cell: [2, 2], config: makeObjective('Suministros del taller', '📦') },
      { cell: [6, 5], config: makeObjective('Caja de herramientas', '🧰') },
      { cell: [7, 6], config: makeObjective('Suministros de carretera', '📦') },
    ],
    spawns: [
      { cell: [0, 2] },
      { cell: [8, 2] },
      { cell: [0, 6] },
      { cell: [8, 6] },
    ],
    vehicles: [
      { cell: [3, 4], type: 'POLICE_CAR', name: 'Patrulla 1' },
      { cell: [4, 4], type: 'POLICE_CAR', name: 'Patrulla 2' },
      { cell: [5, 4], type: 'PIMP_MOBILE', name: 'Deportivo macarra' },
    ],
  });
}

function createHalloweenMission(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'noche-de-halloween',
    missionKey: 'noche-de-halloween',
    name: 'Noche de Halloween',
    description: narrative(
      'Cinco casas del suburbio siguen transmitiendo llamadas de auxilio. Las calles parecen tranquilas, pero cada objetivo sin recoger atrae a más zombis hacia el vecindario.',
      'La salida de emergencia está bloqueada. Encontrad la nota del receptor y reunid los objetos antes de que la horda alcance el centro del barrio.',
    ),
    story: narrative(
      'Las luces de Halloween continúan parpadeando en las ventanas. Entre las decoraciones, el Modulador de Voz repite los gritos grabados de una familia desaparecida.',
      'La Máscara Blanca ha vuelto a aparecer en una de las casas. Si ya fue abatida, algo la hará regresar; no os detengáis cuando la salida se abra.',
    ),
    objective: 'Resuelve las llamadas, abre la salida y evacúa al equipo.',
    difficulty: 'RED',
    survivorCount: 6,
    gridSize: 9,
    victoryRules: defaultVictoryRules(),
    exitStartsLocked: true,
  };
  const noisyObjective = (
    label: string,
    cell: MissionCell,
    extra: Partial<ZoneObjectiveConfig> = {},
  ): ObjectivePlacement => ({
    cell,
    config: makeObjective(label, '🎃', { emitsNoiseEachTurn: true, ...extra }),
  });
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    rooms: [
      { id: 'halloween-casa-norte-oeste', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'halloween-casa-norte-este', cells: [[6, 1], [7, 1], [6, 2], [7, 2]] },
      { id: 'halloween-casa-central', cells: [[3, 3], [4, 3], [3, 4], [4, 4]] },
      { id: 'halloween-casa-sur-oeste', cells: [[1, 6], [2, 6], [1, 7], [2, 7]] },
      { id: 'halloween-casa-sur-este', cells: [[6, 6], [7, 6], [6, 7], [7, 7]] },
    ],
    objectives: [
      noisyObjective('Llamada de auxilio norte', [1, 1]),
      noisyObjective('Llamada de auxilio este', [7, 1]),
      noisyObjective('Modulador de Voz (#08)', [1, 6], { remoteNoiseTokensToPlace: 5 }),
      noisyObjective('Máscara Blanca (#05)', [7, 6], {
        spawnsUniqueBossId: 'killer_abomination',
        spawnsUniqueBossName: 'La Abominación Asesina',
      }),
      noisyObjective('Llamada de auxilio central', [4, 4]),
    ],
    spawns: [{ cell: [0, 4] }, { cell: [8, 4] }, { cell: [4, 7] }],
    notes: [
      makeNote(
        'halloween-note-1', 1, 'Código de evacuación',
        'El receptor confirma que las llamadas ya han sido atendidas. La salida de emergencia queda desbloqueada.',
        'ON_ZONE_INTERACT', ['UNLOCK_EXIT'], { targetZoneId: cellId([5, 4]) },
      ),
    ],
  });
}

function createUndergroundBunkerMission(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'bunker-subterraneo',
    missionKey: 'bunker-subterraneo',
    name: 'El Búnker Subterráneo',
    description: narrative(
      'El búnker está dividido por pasillos estrechos y sectores clausurados. Las zonas derrumbadas son completamente inaccesibles; las compuertas de seguridad conectan las salas que siguen operativas.',
      'Activa los interruptores Azul y Verde, saquea las cajas de armamento y alcanza el ascensor de extracción.',
    ),
    story: narrative(
      'El protocolo de contención cerró las puertas cuando la energía empezó a fallar. Los últimos registros indican que las armas macarras quedaron almacenadas en tres depósitos.',
      'El ascensor solo responderá cuando ambos circuitos de seguridad estén activos. Las luces de emergencia se apagan una a una detrás del equipo.',
    ),
    objective: 'Activa ambos interruptores, recupera el armamento y evacúa.',
    difficulty: 'RED',
    survivorCount: 4,
    gridSize: 9,
    victoryRules: { ...defaultVictoryRules(), activateAllSwitches: true },
  };
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    rooms: [
      { id: 'bunker-comando', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'bunker-armas-norte', cells: [[6, 1], [7, 1], [6, 2], [7, 2]] },
      { id: 'bunker-refugio', cells: [[1, 6], [2, 6], [1, 7], [2, 7]] },
      { id: 'bunker-armas-sur', cells: [[6, 6], [7, 6], [6, 7], [7, 7]] },
    ],
    voidCells: [
      [0, 0], [1, 0], [7, 0], [8, 0],
      [0, 1], [8, 1], [0, 7], [8, 7],
      [0, 8], [1, 8], [7, 8], [8, 8],
      [3, 1], [5, 1], [3, 7], [5, 7],
    ],
    spawns: [{ cell: [0, 4] }, { cell: [8, 4] }],
    switches: [
      { cell: [2, 2], color: 'BLUE' },
      { cell: [6, 6], color: 'GREEN' },
    ],
    searchChests: [[1, 1], [7, 1], [1, 7]],
    doorColors: [
      { first: [2, 2], second: [3, 2], color: 'BLUE' },
      { first: [5, 6], second: [6, 6], color: 'GREEN' },
    ],
  });
}

function createTotalExodusMission(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'exodo-total',
    missionKey: 'exodo-total',
    name: 'Éxodo Total',
    description: narrative(
      'La evacuación final cruza tres complejos que aún conservan suministros. Cuatro puntos de aparición rodean la zona y la salida está al otro extremo del tablero.',
      'El equipo debe recuperar cinco objetivos, incluidos un Cóctel Molotov y un Rifle de Francotirador, y llevar a todos los supervivientes hasta la extracción.',
    ),
    story: narrative(
      'El mando ha confirmado que no habrá un segundo convoy. Los edificios contienen el equipo necesario para mantener libre la ruta y proteger a quienes todavía esperan en la ciudad.',
      'Las sirenas marcan el último tramo de la operación. Reunid al grupo antes de cruzar la salida: esta vez, nadie se queda atrás.',
    ),
    objective: 'Recoge los cinco objetivos y evacúa a todos los supervivientes.',
    difficulty: 'RED',
    survivorCount: 6,
    gridSize: 9,
    victoryRules: { ...defaultVictoryRules(), requireAllSurvivorsAtExit: true },
  };
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    rooms: [
      {
        id: 'exodo-complejo-oeste',
        cells: [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2], [1, 3], [2, 3], [3, 3]],
      },
      {
        id: 'exodo-complejo-este',
        cells: [[5, 1], [6, 1], [7, 1], [5, 2], [6, 2], [7, 2], [5, 3], [6, 3], [7, 3]],
      },
      {
        id: 'exodo-complejo-sur',
        cells: [[3, 5], [4, 5], [5, 5], [3, 6], [4, 6], [5, 6], [3, 7], [4, 7], [5, 7]],
      },
    ],
    objectives: [
      { cell: [1, 1], config: makeObjective('Botiquín de campaña', '🩹') },
      { cell: [6, 1], config: makeObjective('Cóctel Molotov', '🍾', { rewardWeaponId: MOLOTOV.id }) },
      { cell: [2, 3], config: makeObjective('Munición de reserva', '📦') },
      { cell: [3, 5], config: makeObjective('Rifle de Francotirador', '🎯', { rewardWeaponId: SNIPER_RIFLE.id }) },
      { cell: [5, 7], config: makeObjective('Kit de supervivencia', '🎒') },
    ],
    spawns: [
      { cell: [0, 2] },
      { cell: [8, 2] },
      { cell: [0, 6] },
      { cell: [8, 6] },
    ],
  });
}

