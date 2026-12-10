import { MOLOTOV, SNIPER_RIFLE } from '../models/card.models';
import type { MissionDefinition } from '../models/multiplayer.models';
import type { MissionGeneratorService } from '../services/mission-generator.service';
import {
  buildOfficialMission,
  cellId,
  defaultVictoryRules,
  makeNote,
  makeObjective,
  narrative,
  type MissionCell,
  type MissionDetails,
  type OfficialGridSize,
} from './official-mission-builder';

export function createOfficialMissionsPackThree(
  generator: MissionGeneratorService,
): MissionDefinition[] {
  return [
    createUniversityCampus(generator),
    createLongKnivesNight(generator),
    createForgottenAirfield(generator),
    createHighSecurityPrison(generator),
    createCollapsedMetro(generator),
    createDeadSectorApocalypse(generator),
  ];
}

function createUniversityCampus(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'campus-universitario',
    missionKey: 'campus-universitario',
    name: 'El Campus Universitario',
    description: narrative(
      'Cuatro facultades rodean los patios abiertos del campus. Los laboratorios conservan informes de investigación, un Cóctel Molotov y un Rifle de Francotirador.',
      'Recuperad los cuatro objetivos, atravesad los patios infestados y reunid al equipo en la salida norte.',
    ),
    story: narrative(
      'El personal universitario intentó documentar la infección antes de que el campus quedara aislado. Sus últimas notas mencionan una muestra resistente y material de combate almacenado en las facultades.',
      'Las alarmas siguen activas en cuatro edificios. El equipo de evacuación no esperará mucho más: registrad cada laboratorio y abandonad la zona antes de que se cierren las rutas.',
    ),
    objective: 'Recupera los cuatro objetivos y evacúa a los seis supervivientes.',
    difficulty: 'ORANGE',
    survivorCount: 6,
    gridSize: 9,
    victoryRules: {
      ...defaultVictoryRules(),
      randomizeBlueAndGreenObjectives: true,
    },
  };
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    rooms: [
      { id: 'campus-facultad-ciencias', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'campus-facultad-artes', cells: [[6, 1], [7, 1], [6, 2], [7, 2]] },
      { id: 'campus-facultad-medicina', cells: [[1, 6], [2, 6], [1, 7], [2, 7]] },
      { id: 'campus-facultad-ingenieria', cells: [[6, 6], [7, 6], [6, 7], [7, 7]] },
    ],
    objectives: [
      {
        cell: [1, 1],
        config: makeObjective('Muestra de investigación', '🧬'),
      },
      {
        cell: [7, 1],
        config: makeObjective('Cóctel Molotov', '🍾', { rewardWeaponId: MOLOTOV.id }),
      },
      {
        cell: [1, 7],
        config: makeObjective('Registro de pacientes', '📋'),
      },
      {
        cell: [7, 7],
        config: makeObjective('Rifle de Francotirador', '🎯', {
          rewardWeaponId: SNIPER_RIFLE.id,
        }),
      },
    ],
    spawns: [
      { cell: [0, 3] },
      { cell: [8, 3] },
      { cell: [0, 6] },
      { cell: [8, 6] },
    ],
  });
}

function createLongKnivesNight(generator: MissionGeneratorService): MissionDefinition {
  const noisyObjective = (
    label: string,
    cell: MissionCell,
    extra: Parameters<typeof makeObjective>[2] = {},
  ) => ({
    cell,
    config: makeObjective(label, '🔪', { emitsNoiseEachTurn: true, ...extra }),
  });
  const details: MissionDetails = {
    id: 'noche-cuchillos-largos',
    missionKey: 'noche-cuchillos-largos',
    name: 'Noche de los Cuchillos Largos',
    description: narrative(
      'El barrio residencial está en silencio, salvo por las llamadas que llegan desde varias casas. Cada objetivo sin recoger emite ruido y conduce a los zombis hacia la avenida.',
      'Recuperad las pruebas, activad el Modulador de Voz si necesitáis desviar a la horda y alcanzad la extracción al final de la Fase de Jugadores.',
    ),
    story: narrative(
      'La Abominación Asesina fue abatida en este mismo vecindario, pero los supervivientes aseguran que ha vuelto a levantarse. La Máscara Blanca aparece en una casa distinta cada noche.',
      'El Modulador de Voz puede colocar cinco fichas de ruido a distancia. Usadlo para sacar a los muertos de vuestra ruta, pero no olvidéis que la evaluación de la salida ocurre al cerrar la fase.',
    ),
    objective: 'Recupera los objetivos y evalúa la evacuación al final de la fase.',
    difficulty: 'RED',
    survivorCount: 5,
    gridSize: 9,
    victoryRules: {
      ...defaultVictoryRules(),
      evaluateExitAtEndOfPlayerPhase: true,
    },
  };
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    rooms: [
      { id: 'cuchillos-casa-norte-oeste', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'cuchillos-casa-norte-este', cells: [[6, 1], [7, 1], [6, 2], [7, 2]] },
      { id: 'cuchillos-casa-central', cells: [[3, 3], [4, 3], [3, 4], [4, 4]] },
      { id: 'cuchillos-casa-sur-oeste', cells: [[1, 6], [2, 6], [1, 7], [2, 7]] },
      { id: 'cuchillos-casa-sur-este', cells: [[6, 6], [7, 6], [6, 7], [7, 7]] },
    ],
    objectives: [
      noisyObjective('Llamada de auxilio norte', [1, 1]),
      noisyObjective('Modulador de Voz (#08)', [7, 1], { remoteNoiseTokensToPlace: 5 }),
      noisyObjective('Máscara Blanca (#05)', [1, 6], {
        spawnsUniqueBossId: 'killer_abomination',
        spawnsUniqueBossName: 'La Abominación Asesina',
      }),
      noisyObjective('Registro de la casa central', [4, 4]),
      noisyObjective('Llamada del barrio sur', [7, 6]),
    ],
    spawns: [{ cell: [0, 4] }, { cell: [8, 4] }, { cell: [4, 7] }],
  });
}

function createForgottenAirfield(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'aerodromo-olvidado',
    missionKey: 'aerodromo-olvidado',
    name: 'El Aeródromo Olvidado',
    description: narrative(
      'La pista despejada atraviesa el aeródromo entre hangares abandonados. Dos coches de policía permanecen en la plataforma y cuatro balizas indican la ruta de escape.',
      'Recuperad las balizas de navegación y cruzad hasta la salida antes de que la pista vuelva a llenarse de zombis.',
    ),
    story: narrative(
      'La avioneta de evacuación tuvo que marcharse sin pasajeros cuando la torre perdió contacto con los hangares. El piloto dejó cuatro balizas para marcar un corredor de aterrizaje seguro.',
      'Los coches patrulla todavía funcionan y pueden servir para despejar la pista. Registrad los hangares, recuperad las señales y no os quedéis expuestos en campo abierto.',
    ),
    objective: 'Recupera las cuatro balizas y alcanza la salida del aeródromo.',
    difficulty: 'ORANGE',
    survivorCount: 6,
    gridSize: 9,
    victoryRules: defaultVictoryRules(),
  };
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    rooms: [
      { id: 'aerodromo-hangar-noroeste', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'aerodromo-hangar-noreste', cells: [[6, 1], [7, 1], [6, 2], [7, 2]] },
      { id: 'aerodromo-hangar-suroeste', cells: [[1, 6], [2, 6], [1, 7], [2, 7]] },
      { id: 'aerodromo-hangar-sureste', cells: [[6, 6], [7, 6], [6, 7], [7, 7]] },
    ],
    objectives: [
      { cell: [1, 1], config: makeObjective('Baliza de navegación norte', '📡') },
      { cell: [7, 1], config: makeObjective('Baliza de navegación este', '📡') },
      { cell: [1, 7], config: makeObjective('Baliza de navegación oeste', '📡') },
      { cell: [7, 7], config: makeObjective('Baliza de navegación sur', '📡') },
    ],
    spawns: [{ cell: [0, 4] }, { cell: [8, 4] }, { cell: [4, 7] }],
    vehicles: [
      { cell: [3, 4], type: 'POLICE_CAR', name: 'Patrulla de pista norte' },
      { cell: [5, 4], type: 'POLICE_CAR', name: 'Patrulla de pista sur' },
    ],
  });
}

function createHighSecurityPrison(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'carcel-alta-seguridad',
    missionKey: 'carcel-alta-seguridad',
    name: 'La Cárcel de Alta Seguridad',
    description: narrative(
      'Los módulos de celdas están agrupados alrededor de pasillos de control. Los interruptores Azul y Verde gobiernan las puertas de seguridad y una nota aguarda en la sala de vigilancia.',
      'Liberad la ruta hasta la salida y sobrevivir al Game Master que protege el complejo.',
    ),
    story: narrative(
      'El protocolo de confinamiento selló cada módulo cuando la prisión perdió la energía. Un mensaje de la sala de vigilancia advierte que alguien sigue controlando las puertas desde dentro.',
      'Al leer la nota, todas las puertas se cerrarán y el Game Master aparecerá en el bloque central. Un compañero atrapado en una celda necesitará que el resto del equipo gaste acciones para rescatarlo.',
    ),
    objective: 'Activa los interruptores, rescata al compañero y derrota al Game Master.',
    difficulty: 'RED',
    survivorCount: 5,
    gridSize: 9,
    victoryRules: {
      ...defaultVictoryRules(),
      activateAllSwitches: true,
    },
  };
  const notes = [
    makeNote(
      'carcel-alta-seguridad-note-1',
      1,
      'Protocolo de cierre total',
      'La prisión entra en cierre absoluto. El Game Master ha aparecido; derrotarlo es la única forma de terminar la partida.',
      'ON_ZONE_INTERACT',
      ['CLOSE_ALL_DOORS', 'SPAWN_GAME_MASTER', 'WIN_ON_GAME_MASTER_KILLED'],
      {
        targetZoneId: cellId([4, 4]),
        trapConfig: {
          mechanism: 'ALLY_ACTIONS_RESCUE',
          targetCount: 4,
          blocksMovement: true,
          blocksAllActions: true,
        },
      },
    ),
  ];
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    rooms: [
      { id: 'prision-modulo-noroeste', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'prision-modulo-noreste', cells: [[6, 1], [7, 1], [6, 2], [7, 2]] },
      { id: 'prision-modulo-suroeste', cells: [[1, 6], [2, 6], [1, 7], [2, 7]] },
      { id: 'prision-modulo-sureste', cells: [[6, 6], [7, 6], [6, 7], [7, 7]] },
    ],
    objectives: [
      { cell: [1, 1], config: makeObjective('Llave del módulo norte', '🗝️') },
      { cell: [7, 1], config: makeObjective('Registro de seguridad', '📋') },
      { cell: [1, 7], config: makeObjective('Llave del módulo sur', '🗝️') },
    ],
    switches: [
      { cell: [2, 4], color: 'BLUE' },
      { cell: [6, 4], color: 'GREEN' },
    ],
    doorColors: [
      { first: [2, 3], second: [2, 2], color: 'BLUE' },
      { first: [6, 3], second: [6, 2], color: 'GREEN' },
    ],
    spawns: [{ cell: [0, 4] }, { cell: [8, 4] }, { cell: [4, 7] }],
    notes,
  });
}

function createCollapsedMetro(generator: MissionGeneratorService): MissionDefinition {
  const tunnels: MissionCell[] = [
    ...Array.from({ length: 9 }, (_, index): MissionCell => [4, index]),
    ...Array.from({ length: 9 }, (_, index): MissionCell => [index, 4]),
    [3, 1], [4, 1], [3, 2], [4, 2],
    [3, 6], [4, 6], [3, 7], [4, 7],
    [1, 3], [2, 3], [1, 4], [2, 4],
    [6, 3], [7, 3], [6, 4], [7, 4],
  ];
  const details: MissionDetails = {
    id: 'metro-colapsado',
    missionKey: 'metro-colapsado',
    name: 'El Metro Colapsado',
    description: narrative(
      'Los túneles se han derrumbado en varios puntos y solo quedan pasillos estrechos entre zonas inaccesibles. Los andenes conservan tres cajas de explosivos detrás de puertas cerradas.',
      'Atraviesa las plataformas, reúne las cargas y sube por la salida de superficie.',
    ),
    story: narrative(
      'El último tren quedó detenido bajo tierra cuando el temblor partió los túneles. Los pasajeros se refugiaron en los andenes, pero las puertas de seguridad se cerraron y la corriente se cortó.',
      'Un equipo de mantenimiento dejó explosivos en las plataformas para despejar los derrumbes. Los accesos están bloqueados; cada puerta que se abra puede atraer a los infectados desde la oscuridad.',
    ),
    objective: 'Recoge las tres cajas de explosivos y alcanza la salida.',
    difficulty: 'ORANGE',
    survivorCount: 4,
    gridSize: 9,
    victoryRules: defaultVictoryRules(),
  };
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    voidCells: voidOutside(9, tunnels),
    rooms: [
      { id: 'metro-anden-norte', cells: [[3, 1], [4, 1], [3, 2], [4, 2]] },
      { id: 'metro-anden-oeste', cells: [[1, 3], [2, 3], [1, 4], [2, 4]] },
      { id: 'metro-anden-este', cells: [[6, 3], [7, 3], [6, 4], [7, 4]] },
      { id: 'metro-anden-sur', cells: [[3, 6], [4, 6], [3, 7], [4, 7]] },
    ],
    objectives: [
      { cell: [3, 1], config: makeObjective('Caja de explosivos norte', '🧨') },
      { cell: [1, 4], config: makeObjective('Caja de explosivos oeste', '🧨') },
      { cell: [7, 4], config: makeObjective('Caja de explosivos este', '🧨') },
    ],
    spawns: [{ cell: [0, 4] }, { cell: [8, 4] }],
  });
}

function createDeadSectorApocalypse(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'apocalipsis-dead-sector',
    missionKey: 'apocalipsis-dead-sector',
    name: 'Apocalipsis en Dead Sector',
    description: narrative(
      'Dead Sector ha caído. Tres complejos conservan objetivos tácticos, cajas de armas macarras y dos vehículos abandonados en las avenidas.',
      'Recuperad los cinco objetivos, despejad la ruta entre los cuatro spawns y evacuad a todo el escuadrón por la salida sur.',
    ),
    story: narrative(
      'El último centro de mando dejó de responder después de transmitir una secuencia de evacuación incompleta. Los patrulleros y el deportivo permanecen en la calle, listos para cruzar la ciudad.',
      'La horda ocupa los accesos y los objetivos están repartidos entre tres edificios. Esta es la última operación de Dead Sector: nadie puede quedarse atrás cuando el equipo llegue a la extracción.',
    ),
    objective: 'Recoge los cinco objetivos y evacúa a los seis supervivientes.',
    difficulty: 'RED',
    survivorCount: 6,
    gridSize: 9,
    victoryRules: {
      ...defaultVictoryRules(),
      randomizeBlueAndGreenObjectives: true,
      requireAllSurvivorsAtExit: true,
    },
  };
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    rooms: [
      { id: 'dead-sector-complejo-oeste', cells: [[1, 1], [2, 1], [1, 2], [2, 2], [1, 3], [2, 3]] },
      { id: 'dead-sector-complejo-este', cells: [[6, 1], [7, 1], [6, 2], [7, 2], [6, 3], [7, 3]] },
      { id: 'dead-sector-complejo-sur', cells: [[3, 5], [4, 5], [5, 5], [3, 6], [4, 6], [5, 6]] },
    ],
    objectives: [
      { cell: [1, 1], config: makeObjective('Mapa de evacuación', '🗺️') },
      { cell: [6, 1], config: makeObjective('Célula de energía', '🔋') },
      { cell: [1, 3], config: makeObjective('Archivo de supervivientes', '📋') },
      { cell: [3, 5], config: makeObjective('Baliza de extracción', '📡') },
      { cell: [5, 6], config: makeObjective('Muestra de contención', '🧬') },
    ],
    searchChests: [[2, 1], [6, 2], [4, 5]],
    spawns: [
      { cell: [0, 2] },
      { cell: [8, 2] },
      { cell: [0, 6] },
      { cell: [8, 6] },
    ],
    vehicles: [
      { cell: [3, 4], type: 'POLICE_CAR', name: 'Patrulla de evacuación' },
      { cell: [5, 4], type: 'PIMP_MOBILE', name: 'Deportivo de Dead Sector' },
    ],
  });
}

function voidOutside(gridSize: OfficialGridSize, accessibleCells: MissionCell[]): MissionCell[] {
  const accessible = new Set(accessibleCells.map(cellId));
  return Array.from({ length: gridSize ** 2 }, (_, index): MissionCell => [
    index % gridSize,
    Math.floor(index / gridSize),
  ]).filter((cell) => !accessible.has(cellId(cell)));
}
