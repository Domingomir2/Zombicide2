import { ULTRARED_SHOTGUN } from '../models/card.models';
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

export function createOfficialMissionsPackTwo(
  generator: MissionGeneratorService,
): MissionDefinition[] {
  return [
    createAbandonedMall(generator),
    createAmbushedConvoy(generator),
    createBesiegedPoliceStation(generator),
    createWellOfShadows(generator),
    createHauntedFrequency(generator),
    createChemicalFactory(generator),
  ];
}

function createAbandonedMall(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'centro-comercial-abandonado',
    missionKey: 'centro-comercial-abandonado',
    name: 'El Centro Comercial Abandonado',
    description: narrative(
      'La galería comercial quedó sellada cuando la evacuación se interrumpió. Cuatro tiendas conservan grupos de provisiones y tres cajas de armas macarras siguen bajo llave.',
      'Recorred los locales, reunid las cuatro cajas de suministros y alcanzad la salida antes de que los accesos queden bloqueados.',
    ),
    story: narrative(
      'La megafonía todavía anuncia ofertas entre chasquidos eléctricos. Detrás de los escaparates, las luces de emergencia iluminan pasillos cubiertos de cristales y manchas antiguas.',
      'El equipo de seguridad guardó armamento en varias tiendas. Cada caja puede marcar la diferencia, pero el ruido de las persianas despierta a los muertos que siguen atrapados en el centro.',
    ),
    objective: 'Recoge las cuatro cajas de provisiones y evacúa al equipo.',
    difficulty: 'ORANGE',
    survivorCount: 4,
    gridSize: 6,
    victoryRules: defaultVictoryRules(),
  };
  return buildOfficialMission(generator, details, {
    gridSize: 6,
    start: [0, 0],
    exit: [5, 5],
    rooms: [
      { id: 'mall-tienda-noroeste', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'mall-tienda-noreste', cells: [[3, 1], [4, 1], [3, 2], [4, 2]] },
      { id: 'mall-tienda-suroeste', cells: [[1, 3], [2, 3], [1, 4], [2, 4]] },
      { id: 'mall-tienda-sureste', cells: [[3, 3], [4, 3], [3, 4], [4, 4]] },
    ],
    objectives: [
      { cell: [1, 1], config: makeObjective('Provisiones de la farmacia', '🩹') },
      { cell: [4, 1], config: makeObjective('Provisiones del mercado', '🥫') },
      { cell: [1, 4], config: makeObjective('Provisiones de la tienda', '📦') },
      { cell: [4, 4], config: makeObjective('Provisiones del almacén', '🎒') },
    ],
    searchChests: [[2, 1], [3, 3], [4, 3]],
    spawns: [{ cell: [0, 3] }, { cell: [5, 2] }],
  });
}

function createAmbushedConvoy(generator: MissionGeneratorService): MissionDefinition {
  const road: MissionCell[] = [
    [1, 1], [2, 1], [1, 2], [2, 2], [1, 3],
    [2, 3], [1, 4], [2, 4], [3, 4], [4, 4],
  ];
  const details: MissionDetails = {
    id: 'convoy-emboscado',
    missionKey: 'convoy-emboscado',
    name: 'Convoy Emboscado',
    description: narrative(
      'Los edificios derruidos han reducido la ruta de escape a una calle en forma de L. Un coche patrulla y un deportivo macarra quedaron atrapados entre los escombros.',
      'Recuperad combustible y repuestos en la avenida, y avanzad hasta la salida del extremo sur sin perder el convoy.',
    ),
    story: narrative(
      'La emboscada empezó cuando el primer camión cruzó el cruce. Las barricadas improvisadas separaron al equipo y los vehículos quedaron abandonados en mitad de la calzada.',
      'Una transmisión rota asegura que la salida todavía está despejada. Las calles laterales han desaparecido bajo los derrumbes: solo queda seguir la curva y no detenerse.',
    ),
    objective: 'Reúne los tres suministros y alcanza la salida.',
    difficulty: 'ORANGE',
    survivorCount: 4,
    gridSize: 6,
    victoryRules: defaultVictoryRules(),
  };
  return buildOfficialMission(generator, details, {
    gridSize: 6,
    start: [1, 1],
    exit: [4, 4],
    voidCells: voidOutside(6, road),
    objectives: [
      { cell: [1, 2], config: makeObjective('Combustible de emergencia', '⛽') },
      { cell: [1, 3], config: makeObjective('Repuestos del convoy', '🧰') },
      { cell: [3, 4], config: makeObjective('Caja de herramientas', '📦') },
    ],
    spawns: [{ cell: [2, 1] }, { cell: [1, 4] }],
    vehicles: [
      { cell: [2, 2], type: 'POLICE_CAR', name: 'Patrulla atrapada' },
      { cell: [2, 4], type: 'PIMP_MOBILE', name: 'Deportivo del convoy' },
    ],
  });
}

function createBesiegedPoliceStation(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'comisaria-sitiada',
    missionKey: 'comisaria-sitiada',
    name: 'La Comisaría Sitiada',
    description: narrative(
      'La comisaría central resiste detrás de una Puerta Azul de seguridad. La armería conserva una Escopeta Ultrarroja y los archivos contienen pruebas necesarias para salir del distrito.',
      'Asegurad el edificio y cruzad hasta la azotea, donde espera la ruta de extracción.',
    ),
    story: narrative(
      'La última agente de guardia activó el cierre magnético antes de que la horda entrara en el vestíbulo. El código de la Puerta Azul se perdió con el equipo de respuesta.',
      'En la armería, una escopeta experimental sigue cargada. Los registros de custodia pueden estar en otra sala: reunid las pruebas y no dejéis que la comisaría se convierta en una tumba.',
    ),
    objective: 'Recupera el armamento y las pruebas antes de llegar a la salida.',
    difficulty: 'RED',
    survivorCount: 4,
    gridSize: 6,
    victoryRules: {
      ...defaultVictoryRules(),
      randomizeBlueAndGreenObjectives: true,
    },
  };
  const buildingWalls: MissionCell[] = [
    [1, 2], [3, 1], [4, 2], [1, 3], [2, 4], [3, 4], [4, 3],
  ];
  return buildOfficialMission(generator, details, {
    gridSize: 6,
    start: [0, 0],
    exit: [5, 5],
    rooms: [
      { id: 'comisaria-central', cells: [[2, 2], [3, 2], [2, 3], [3, 3]] },
    ],
    voidCells: buildingWalls,
    objectives: [
      {
        cell: [2, 2],
        config: makeObjective('Escopeta Ultrarroja', '🔫', {
          rewardWeaponId: ULTRARED_SHOTGUN.id,
        }),
      },
      { cell: [3, 3], config: makeObjective('Expediente de la armería', '📁') },
    ],
    spawns: [{ cell: [0, 3] }, { cell: [5, 2] }],
    doorColors: [{ first: [2, 1], second: [2, 2], color: 'BLUE' }],
  });
}

function createWellOfShadows(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'pozo-de-las-sombras',
    missionKey: 'pozo-de-las-sombras',
    name: 'El Pozo de las Sombras',
    description: narrative(
      'El pozo de mantenimiento conecta cuatro cámaras oscuras llenas de mecanismos. La salida de superficie permanece bloqueada hasta que alguien encuentre la nota de apertura.',
      'Superad las pruebas de las cámaras y regresad con todo el equipo a la escalera de extracción.',
    ),
    story: narrative(
      'Las paredes están cubiertas de mensajes escritos por quienes bajaron antes. Ninguno habla de una ruta de vuelta, solo de llaves, alambre y una caja que no debe abrirse.',
      'Una nota asegura que el cierre de emergencia puede liberarse desde el archivo inferior. Cada mecanismo exige un precio distinto; explorad con cuidado antes de activar la salida.',
    ),
    objective: 'Supera las trampas, abre la salida y evacúa al equipo.',
    difficulty: 'RED',
    survivorCount: 4,
    gridSize: 6,
    victoryRules: defaultVictoryRules(),
    exitStartsLocked: true,
  };
  const trapEffects = ['TRIGGER_TRAP'] as const;
  const notes = [
    makeNote(
      'pozo-sombras-note-1',
      1,
      'La escalera de emergencia',
      'La nota revela el mecanismo manual. La salida de superficie queda desbloqueada.',
      'ON_ZONE_INTERACT',
      ['UNLOCK_EXIT'],
      { targetZoneId: cellId([1, 1]) },
    ),
    makeNote(
      'pozo-sombras-note-2',
      2,
      'La cerradura sumergida',
      'Busca dos llaves entre las sombras. Cada tirada debe alcanzar cinco o más.',
      'ON_ZONE_INTERACT',
      [...trapEffects],
      {
        targetZoneId: cellId([4, 1]),
        trapConfig: {
          mechanism: 'ZONE_ROLL_KEY_RISK',
          targetCount: 2,
          successRollMin: 5,
          woundOnRollOne: true,
          blocksMovement: true,
        },
      },
    ),
    makeNote(
      'pozo-sombras-note-3',
      3,
      'El pasillo de alambre',
      'Cruza la zona de alambre completando tres intentos; cada tirada de uno causa una herida.',
      'ON_ZONE_INTERACT',
      [...trapEffects],
      {
        targetZoneId: cellId([1, 4]),
        trapConfig: {
          mechanism: 'ZONE_ACTIONS_RISK',
          targetCount: 3,
          woundOnRollOne: true,
          blocksMovement: true,
        },
      },
    ),
    makeNote(
      'pozo-sombras-note-4',
      4,
      'La caja de cristal',
      'Descarta dos cartas o recibe una herida por cada carta que no puedas entregar.',
      'ON_ZONE_INTERACT',
      [...trapEffects],
      {
        targetZoneId: cellId([4, 4]),
        trapConfig: {
          mechanism: 'DISCARD_OR_WOUND',
          targetCount: 2,
          blocksMovement: true,
        },
      },
    ),
  ];
  return buildOfficialMission(generator, details, {
    gridSize: 6,
    start: [0, 0],
    exit: [5, 5],
    rooms: [
      { id: 'pozo-camara-noroeste', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'pozo-camara-noreste', cells: [[3, 1], [4, 1], [3, 2], [4, 2]] },
      { id: 'pozo-camara-suroeste', cells: [[1, 3], [2, 3], [1, 4], [2, 4]] },
      { id: 'pozo-camara-sureste', cells: [[3, 3], [4, 3], [3, 4], [4, 4]] },
    ],
    objectives: [
      { cell: [2, 2], config: makeObjective('Llave del mecanismo', '🗝️') },
      { cell: [3, 2], config: makeObjective('Registro de mantenimiento', '📜') },
      { cell: [3, 3], config: makeObjective('Herramientas de rescate', '🧰') },
    ],
    spawns: [{ cell: [0, 2] }, { cell: [5, 3] }],
    notes,
  });
}

function createHauntedFrequency(generator: MissionGeneratorService): MissionDefinition {
  const details: MissionDetails = {
    id: 'frecuencia-maldita',
    missionKey: 'frecuencia-maldita',
    name: 'Frecuencia Maldita',
    description: narrative(
      'El laboratorio de sonido conserva dos cintas señuelo y una cinta maestra. La estación fija puede emitir la señal de evacuación, pero solo acepta la grabación original.',
      'Recuperad la cinta maestra y activad la estación. Cuando un zombi alcance la sala, empezará una cuenta atrás de siete turnos.',
    ),
    story: narrative(
      'Los técnicos probaron una frecuencia capaz de imitar voces humanas. La cinta maestra quedó guardada en el archivo; las otras grabaciones atraen a cualquiera que las escuche.',
      'Una torre de emisión sigue conectada a la salida. Si un zombi llega hasta el equipo, el protocolo de transmisión se pondrá en marcha y el grupo tendrá que evacuar sin demora.',
    ),
    objective: 'Activa la estación con la cinta maestra y evacúa antes de que termine la cuenta atrás.',
    difficulty: 'RED',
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
      { id: 'frecuencia-archivo', cells: [[1, 1], [2, 1], [1, 2], [2, 2]] },
      { id: 'frecuencia-emision', cells: [[3, 1], [4, 1], [3, 2], [4, 2]] },
      { id: 'frecuencia-control', cells: [[1, 3], [2, 3], [1, 4], [2, 4]] },
      { id: 'frecuencia-estudio', cells: [[3, 3], [4, 3], [3, 4], [4, 4]] },
    ],
    objectives: [
      { cell: [1, 1], config: makeObjective('Cinta señuelo 1', '📼') },
      { cell: [4, 1], config: makeObjective('Cinta señuelo 2', '📼') },
      {
        cell: [1, 4],
        config: makeObjective('Cinta maestra', '📼', {
          grantsKeyItemId: 'master_tape',
          grantsKeyItemName: 'Cinta maestra',
        }),
      },
      {
        cell: [4, 4],
        config: makeObjective('Estación fija de transmisión', '📻', {
          isFixedStation: true,
          requiredKeyItemIdToActivate: 'master_tape',
          triggersNoteNumberOnZombie: 2,
        }),
      },
    ],
    spawns: [{ cell: [0, 2] }, { cell: [5, 2] }],
    notes: [
      makeNote(
        'frecuencia-maldita-note-2',
        2,
        'Cuenta atrás de transmisión',
        'Un zombi ha alcanzado la estación. La salida se abre y quedan siete turnos para evacuar.',
        'ON_STATION_WITH_ZOMBIE',
        ['UNLOCK_EXIT', 'START_COUNTDOWN_DIE'],
      ),
    ],
  });
}

function createChemicalFactory(generator: MissionGeneratorService): MissionDefinition {
  const walkway: MissionCell[] = [
    ...Array.from({ length: 9 }, (_, y): MissionCell => [4, y]),
    ...Array.from({ length: 9 }, (_, x): MissionCell => [x, 4]),
    ...Array.from({ length: 5 }, (_, index): MissionCell => [index + 2, 2]),
    ...Array.from({ length: 5 }, (_, index): MissionCell => [index + 2, 6]),
    ...Array.from({ length: 5 }, (_, index): MissionCell => [2, index + 2]),
    ...Array.from({ length: 5 }, (_, index): MissionCell => [6, index + 2]),
  ];
  const details: MissionDetails = {
    id: 'fabrica-quimica',
    missionKey: 'fabrica-quimica',
    name: 'La Fábrica Química',
    description: narrative(
      'Las pasarelas de la planta cruzan por encima de tanques tóxicos y zonas derrumbadas. Dos interruptores de seguridad controlan los accesos a la extracción.',
      'Activa los circuitos Azul y Verde, recoge los cuatro viales de antídoto y conduce al equipo hasta la salida.',
    ),
    story: narrative(
      'La fábrica producía tratamientos experimentales antes de que la contaminación alcanzara el Sector. Los últimos análisis confirman que cuatro viales de antídoto siguen intactos.',
      'Los tanques se han abierto y el suelo desapareció bajo varias secciones de la planta. Las pasarelas vibran con cada paso; los interruptores son la única forma de abrir la ruta de evacuación.',
    ),
    objective: 'Recoge los cuatro viales, activa ambos interruptores y evacúa.',
    difficulty: 'RED',
    survivorCount: 5,
    gridSize: 9,
    victoryRules: {
      ...defaultVictoryRules(),
      activateAllSwitches: true,
    },
  };
  return buildOfficialMission(generator, details, {
    gridSize: 9,
    start: [4, 0],
    exit: [4, 8],
    voidCells: voidOutside(9, walkway),
    objectives: [
      { cell: [2, 2], config: makeObjective('Vial de Antídoto 1', '🧪', { xpReward: 10 }) },
      { cell: [6, 2], config: makeObjective('Vial de Antídoto 2', '🧪', { xpReward: 10 }) },
      { cell: [2, 6], config: makeObjective('Vial de Antídoto 3', '🧪', { xpReward: 10 }) },
      { cell: [6, 6], config: makeObjective('Vial de Antídoto 4', '🧪', { xpReward: 10 }) },
    ],
    switches: [
      { cell: [2, 4], color: 'BLUE' },
      { cell: [6, 4], color: 'GREEN' },
    ],
    spawns: [{ cell: [0, 4] }, { cell: [8, 4] }, { cell: [4, 1] }],
  });
}

function voidOutside(gridSize: OfficialGridSize, accessibleCells: MissionCell[]): MissionCell[] {
  const accessible = new Set(accessibleCells.map(cellId));
  return Array.from({ length: gridSize ** 2 }, (_, index): MissionCell => [
    index % gridSize,
    Math.floor(index / gridSize),
  ]).filter((cell) => !accessible.has(cellId(cell)));
}
