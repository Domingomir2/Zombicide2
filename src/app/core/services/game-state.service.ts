import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type {
  ActiveTrapChallenge,
  DroppedKeyItem,
  NoteTrapConfig,
  TacticalColor,
  TrapMechanismType,
  Zone,
} from '../models/board.models';
import {
  AXE,
  CROWBAR,
  FIRE_AXE,
  MACHETE,
  MOLOTOV,
  PAN,
  PISTOL,
  PIMP_WEAPONS,
  SHOTGUN,
  SHORT_SHOTGUN,
  STANDARD_EQUIPMENT_CARDS,
  STANDARD_EQUIPMENT_DECK,
  WEAPON_CATALOG,
} from '../models/card.models';
import type { Weapon } from '../models/card.models';
import {
  normalizeHandInventory,
  weaponHandsRequired,
} from '../models/weapon-inventory.utils';
import type {
  CombatLogEntry,
  ActiveMissionNote,
  DangerLevel,
  GamePhase,
  GameSnapshot,
  GameStatus,
  InitialZombiePlacement,
  Mission,
  MissionMeta,
  MissionNote,
  NoteEffectType,
  PendingObjectiveChoice,
  PendingDamageAssignment,
  TargetingMode,
  UnlockedColors,
  Vehicle,
  ZombieType,
} from '../models/game.models';
import { DEFAULT_MISSION_VICTORY_RULES } from '../models/game.models';
import {
  SURVIVOR_CATALOG,
  SURVIVOR_SKILL_TREES,
} from '../models/entity.models';
import type {
  FreeAttackBonus,
  Skill,
  SkillId,
  Survivor,
  SurvivorCatalogEntry,
  SurvivorMatchStats,
  SurvivorTurnBonuses,
  Zombie,
} from '../models/entity.models';
import type {
  PersistedGameState,
  PlayerAssignment,
  SavedSurvivorProfile,
} from '../models/multiplayer.models';
import { BoardService } from './board.service';
import { MissionGeneratorService } from './mission-generator.service';
import { ZombieCatalogService } from './zombie-catalog.service';

const createTurnBonuses = (): SurvivorTurnBonuses => ({
  freeSearchUsed: false,
  freeCombatUsed: false,
  freeMeleeUsed: false,
  freeRangedUsed: false,
  freeMoveUsed: false,
  sprintUsed: false,
  batFormUsed: false,
  chargeUsed: false,
  bloodlustUsed: false,
  bloodlustAttackUsed: false,
  freeNoiseShiftUsed: false,
  slayerMeleeAbomUsed: false,
  totallyBakedRolled: false,
  totallyBakedFreeActionAvailable: false,
  totallyBakedFreeActionUsed: false,
  notUpTheStairsMoveUsed: false,
  hitAndRunMoveAvailable: false,
  medicUsed: false,
  bornLeaderUsed: false,
  ghostActionUsed: false,
  lifesaverUsed: false,
});

const shuffleWeapons = (weapons: Weapon[]): Weapon[] => {
  const shuffled = [...weapons];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
};
const standardWeaponIds = new Set(
  STANDARD_EQUIPMENT_CARDS.map(({ weapon }) => weapon.id),
);

const calculateMaxActions = (xp: number, skills: Skill[]): number =>
  3 + skills.filter((skill) =>
    skill.id === 'PLUS_ONE_ACTION' &&
    ((skill.tier === 'YELLOW' && xp >= 7) ||
      (skill.tier === 'ORANGE' && xp >= 19) ||
      (skill.tier === 'RED' && xp >= 43)),
  ).length;

const createSurvivorMatchStats = (): SurvivorMatchStats => ({
  zombiesKilled: 0,
  walkersKilled: 0,
  runnersKilled: 0,
  fattiesKilled: 0,
  abominationsKilled: 0,
  xpEarned: 0,
  turnsSurvived: 0,
  damageTaken: 0,
});

const STARTING_SURVIVOR_LOADOUTS: Record<
  string,
  {
    maxActions: number;
    actionsLeft: number;
    equipped: [Weapon | null, Weapon | null];
    backpack: (Weapon | null)[];
  }
> = {
  'survivor-1': {
    maxActions: 3,
    actionsLeft: 3,
    equipped: [MACHETE, PISTOL],
    backpack: [CROWBAR, null, null],
  },
  'survivor-2': {
    maxActions: 3,
    actionsLeft: 3,
    equipped: [SHOTGUN, null],
    backpack: [PISTOL, PAN, null],
  },
  'survivor-3': {
    maxActions: 3,
    actionsLeft: 3,
    equipped: [FIRE_AXE, null],
    backpack: [CROWBAR, PAN, null],
  },
  'survivor-4': {
    maxActions: 3,
    actionsLeft: 3,
    equipped: [CROWBAR, PAN],
    backpack: [PISTOL, null, null],
  },
  'survivor-5': {
    maxActions: 3,
    actionsLeft: 3,
    equipped: [PISTOL, CROWBAR],
    backpack: [CROWBAR, null, null],
  },
  'survivor-6': {
    maxActions: 3,
    actionsLeft: 3,
    equipped: [AXE, MACHETE],
    backpack: [PAN, null, null],
  },
  'survivor-7': {
    maxActions: 3,
    actionsLeft: 3,
    equipped: [SHORT_SHOTGUN, MACHETE],
    backpack: [CROWBAR, null, null],
  },
  'survivor-8': {
    maxActions: 3,
    actionsLeft: 3,
    equipped: [CROWBAR, PISTOL],
    backpack: [PAN, null, null],
  },
};

const DEFAULT_SURVIVOR_IDS = ['survivor-1', 'survivor-2'];
const STARTING_SURVIVOR_ZONES = ['z-1-1', 'z-2-2'];

const createStartingSurvivors = (
  survivorIds: readonly string[] = DEFAULT_SURVIVOR_IDS,
  catalog: readonly SurvivorCatalogEntry[] = SURVIVOR_CATALOG,
): Survivor[] => survivorIds.map((survivorId, index) => {
  const profile = catalog.find((candidate) => candidate.id === survivorId);
  const defaultLoadout = STARTING_SURVIVOR_LOADOUTS[survivorId] ?? {
    maxActions: 3,
    actionsLeft: 3,
    equipped: [PISTOL, null] as [Weapon | null, Weapon | null],
    backpack: [PAN, null, null],
  };
  const skillTree =
    profile?.skillTree ?? SURVIVOR_SKILL_TREES[survivorId] ?? SURVIVOR_SKILL_TREES['survivor-1'];
  const startingWeapon = profile?.startingWeaponId
    ? WEAPON_CATALOG.find((weapon) => weapon.id === profile.startingWeaponId)
    : undefined;
  const loadout = startingWeapon
    ? {
        ...defaultLoadout,
        equipped: [startingWeapon, null] as [Weapon | null, Weapon | null],
        backpack: [PAN, null, null],
      }
    : defaultLoadout;
  if (!profile || !loadout || !skillTree) {
    throw new Error(`No se pudo crear el perfil inicial de ${survivorId}.`);
  }
  return {
    id: profile.id,
    name: profile.name,
    roleTitle: profile.roleTitle ?? profile.role,
    story: profile.story,
    avatarImage: profile.avatarImage,
    startingWeaponId: profile.startingWeaponId,
    hp: profile.maxHp,
    maxHp: profile.maxHp,
    xp: 0,
    actionsLeft: loadout.actionsLeft,
    maxActions: loadout.maxActions,
    zoneId: STARTING_SURVIVOR_ZONES[index % STARTING_SURVIVOR_ZONES.length],
    equipped: structuredClone(loadout.equipped),
    backpack: structuredClone(loadout.backpack),
    hasSearchedThisTurn: false,
    skillTree,
    unlockedSkills: [...skillTree.BLUE],
    pendingLevelUpTier: null,
    turnBonuses: createTurnBonuses(),
    stats: createSurvivorMatchStats(),
    hasEndedTurn: false,
    packId: profile.packId,
    passiveTraits: structuredClone(profile.passiveTraits ?? []),
    finalTwistUsedThisMatch: false,
    finalTwistShieldActive: false,
    forcedFirstActionSearch: false,
    freeNoiseActionsLeft: skillTree.BLUE.some((skill) => skill.id === 'NOISE_MASTER') ? 3 : 0,
    notUpTheStairsSaveUsed: false,
    smellMyFingerUsedThisMatch: false,
    isHidden: false,
    isGhost: false,
    toughWoundPreventedThisPhase: false,
  };
});

const isStoredWeapon = (value: unknown): value is Weapon | null => {
  if (value === null) return true;
  if (typeof value !== 'object') return false;
  const weapon = value as Partial<Weapon>;
  return (
    typeof weapon.id === 'string' &&
    typeof weapon.name === 'string' &&
    Array.isArray(weapon.range) &&
    weapon.range.length === 2 &&
    weapon.range.every((range) => typeof range === 'number') &&
    typeof weapon.dice === 'number' &&
    typeof weapon.accuracy === 'number' &&
    typeof weapon.damage === 'number' &&
    typeof weapon.isNoisy === 'boolean' &&
    typeof weapon.canOpenDoors === 'boolean'
  );
};

const createZombieId = (usedIds: Set<string> = new Set()): string => {
  let id = crypto.randomUUID();
  while (usedIds.has(id)) id = crypto.randomUUID();
  usedIds.add(id);
  return id;
};

const normalizeZombieIds = (zombies: Zombie[]): Zombie[] => {
  const usedIds = new Set<string>();
  return zombies.map((zombie) => {
    if (!usedIds.has(zombie.id)) {
      usedIds.add(zombie.id);
      return zombie;
    }
    return { ...zombie, id: createZombieId(usedIds) };
  });
};

const createStartingZombies = (): Zombie[] => [
  { id: crypto.randomUUID(), type: 'WALKER', zoneId: 'z-2-1', hp: 1 },
  { id: crypto.randomUUID(), type: 'RUNNER', zoneId: 'z-3-2', hp: 1 },
  { id: crypto.randomUUID(), type: 'FATTY', zoneId: 'z-2-2', hp: 2 },
];

const STARTING_SURVIVOR_BUILDING_ZONE_IDS = new Set(['z-1-1', 'z-2-2']);

const normalizeZoneDiscovery = (zones: Zone[], survivors: Survivor[]): Zone[] => {
  let spawnCount = 0;
  return zones.map((zone) => {
    const isOccupied = survivors.some((survivor) => survivor.zoneId === zone.id);
    const hasSpawned =
      zone.type === 'BUILDING' &&
      (zone.hasSpawned === true || isOccupied);
    const spawnOrder = zone.isSpawnZone
      ? zone.spawnOrder ?? spawnCount + 1
      : zone.spawnOrder;
    if (zone.isSpawnZone) spawnCount = Math.max(spawnCount + 1, spawnOrder ?? 0);

    return {
      ...zone,
      ...(zone.isSpawnZone ? { spawnOrder } : {}),
      ...(zone.type === 'BUILDING'
        ? {
            hasSearchChest: zone.hasSearchChest ?? true,
            isChestSearched: zone.isChestSearched ?? false,
          }
        : {}),
      isRevealed:
        zone.type !== 'BUILDING' ||
        zone.isRevealed === true ||
        hasSpawned,
      hasSpawned,
    };
  });
};

const savedSkillIds = new Set<string>([
  'START_WITH_WEAPON',
  'FREE_SEARCH',
  'PLUS_ONE_ACTION',
  'PLUS_ONE_DICE',
  'PLUS_ONE_TO_HIT',
  'PLUS_ONE_DAMAGE',
  'FREE_COMBAT_ACTION',
  'FREE_MELEE_ACTION',
  'FREE_RANGED_ACTION',
  'FREE_MOVE_ACTION',
  'SPRINT',
  'LUCKY_REROLL',
  'HALLOWEEN_HUNTER',
  'SLAYER_MELEE_ABOM',
  'FINAL_TWIST',
  'SHOVE',
  'SUPER_STRENGTH',
  'CHARGE',
  'IS_THAT_ALL_YOU_VE_GOT',
  'BAT_FORM',
  'REGENERATION',
  'LOW_PROFILE',
  'TAUNT',
  'NOISE_MASTER',
  'SLIPPERY',
  'BLOODLUST_MELEE',
  'TOTALLY_BAKED',
  'HOARD',
  'POINT_BLANK',
  'PLUS_ONE_DICE_MELEE',
  'PLUS_ONE_DICE_RANGED',
  'PLUS_ONE_TO_HIT_MELEE',
]);

const isStoredSkill = (value: unknown): value is Skill => {
  if (typeof value !== 'object' || value === null) return false;
  const skill = value as Partial<Skill>;
  return (
    typeof skill.id === 'string' &&
    savedSkillIds.has(skill.id) &&
    typeof skill.name === 'string' &&
    typeof skill.description === 'string' &&
    (skill.tier === 'BLUE' ||
      skill.tier === 'YELLOW' ||
      skill.tier === 'ORANGE' ||
      skill.tier === 'RED') &&
    (skill.weaponRange === undefined ||
      skill.weaponRange === 'MELEE' ||
      skill.weaponRange === 'RANGED')
  );
};

const isSavedSurvivorProfile = (value: unknown): value is SavedSurvivorProfile => {
  if (typeof value !== 'object' || value === null) return false;
  const profile = value as Partial<SavedSurvivorProfile>;
  return (
    typeof profile.survivorId === 'string' &&
    typeof profile.survivorName === 'string' &&
    typeof profile.xp === 'number' &&
    Number.isFinite(profile.xp) &&
    profile.xp >= 0 &&
    typeof profile.maxActions === 'number' &&
    Number.isFinite(profile.maxActions) &&
    profile.maxActions > 0 &&
    Array.isArray(profile.equipped) &&
    profile.equipped.length === 2 &&
    profile.equipped.every(isStoredWeapon) &&
    Array.isArray(profile.backpack) &&
    profile.backpack.every(isStoredWeapon) &&
    Array.isArray(profile.unlockedSkills) &&
    profile.unlockedSkills.every(isStoredSkill) &&
    typeof profile.updatedAt === 'string'
  );
};

@Injectable({ providedIn: 'root' })
export class GameStateService {
  private readonly survivorCatalog = signal<SurvivorCatalogEntry[]>(
    SURVIVOR_CATALOG.map((entry) => ({
      ...entry,
      roleTitle: entry.roleTitle ?? entry.role,
      skillTree: entry.skillTree ?? SURVIVOR_SKILL_TREES[entry.id],
    })),
  );
  private readonly missionGenerator = inject(MissionGeneratorService);
  private readonly boardService = inject(BoardService);
  private readonly zombieCatalog = inject(ZombieCatalogService);
  readonly turn = signal(1);
  readonly phase = signal<GamePhase>('PLAYERS');
  readonly status = signal<GameStatus>('START');
  readonly defeatReason = signal<string | null>(null);
  readonly mission = signal<Mission | null>(null);
  readonly missionMeta = signal<MissionMeta | null>(null);
  readonly objectiveCollected = signal(false);
  readonly unlockedColors = signal<UnlockedColors>({ BLUE: false, GREEN: false });
  readonly isExitUnlocked = signal(true);
  readonly notes = signal<MissionNote[]>([]);
  readonly activeNoteModal = signal<ActiveMissionNote | null>(null);
  readonly pendingNoteModals = signal<ActiveMissionNote[]>([]);
  readonly activeTraps = signal<ActiveTrapChallenge[]>([]);
  readonly survivorKeyItems = signal<Record<string, string[]>>({});
  readonly droppedKeyItems = signal<DroppedKeyItem[]>([]);
  readonly activeStations = signal<Record<string, boolean>>({});
  readonly collectedStationObjectiveZoneIds = signal<string[]>([]);
  readonly bossStunnedTurns = signal(0);
  readonly countdownTurnRemaining = signal<number | null>(null);
  readonly pendingObjectiveChoice = signal<PendingObjectiveChoice | null>(null);
  readonly pendingRemoteNoiseAmount = signal<number | null>(null);
  readonly noiseShiftSourceZoneId = signal<string | null>(null);
  readonly zombieStock = signal<Record<ZombieType, number>>({
    WALKER: 20,
    RUNNER: 12,
    FATTY: 8,
    ABOMINATION: 4,
  });
  readonly zones = signal<Zone[]>(this.createMap());
  readonly survivors = signal<Survivor[]>(createStartingSurvivors());
  readonly zombies = signal<Zombie[]>(createStartingZombies());
  readonly vehicles = signal<Vehicle[]>([]);
  readonly equipmentDeck = signal<Weapon[]>([...STANDARD_EQUIPMENT_DECK]);
  readonly discardPile = signal<Weapon[]>([]);
  readonly activeSurvivorId = signal('survivor-1');
  readonly turnOrder = signal<string[]>(this.survivors().map((survivor) => survivor.id));
  readonly targetingMode = signal<TargetingMode | null>(null);
  readonly pendingFoundItem = signal<Weapon | null>(null);
  readonly pendingFoundChoices = signal<Weapon[]>([]);
  readonly isFreeInventoryReorg = signal(false);
  readonly pendingDamage = signal<PendingDamageAssignment | null>(null);
  readonly actionHistory = signal<GameSnapshot[]>([]);
  readonly actionRevision = signal(0);
  readonly localPlayerId = signal<string | null>(null);
  readonly playerAssignments = signal<PlayerAssignment[]>([]);
  readonly savedSurvivorProfiles = signal<SavedSurvivorProfile[]>([]);
  readonly survivorRosterError = signal('');
  readonly combatLog = signal<CombatLogEntry[]>([
    { id: 1, turn: 1, message: 'El equipo ha entrado en el Sector 4.' },
  ]);
  private lastRosterOutcome: 'VICTORY' | 'DEFEAT' | null = null;
  private pendingDamageResolver: (() => void) | null = null;
  private uniqueBossActivationHandler: ((zombieId: string) => Promise<void>) | null = null;

  constructor() {
    this.loadSavedSurvivorProfiles();

    effect(() => {
      const snapshot = {
        turn: this.turn(),
        phase: this.phase(),
        status: this.status(),
        defeatReason: this.defeatReason(),
        mission: this.mission(),
        missionMeta: this.missionMeta(),
        objectiveCollected: this.objectiveCollected(),
        unlockedColors: this.unlockedColors(),
        isExitUnlocked: this.isExitUnlocked(),
        notes: this.notes(),
        activeNoteModal: this.activeNoteModal(),
        pendingNoteModals: this.pendingNoteModals(),
        activeTraps: this.activeTraps(),
        survivorKeyItems: this.survivorKeyItems(),
        droppedKeyItems: this.droppedKeyItems(),
        activeStations: this.activeStations(),
        collectedStationObjectiveZoneIds: this.collectedStationObjectiveZoneIds(),
        bossStunnedTurns: this.bossStunnedTurns(),
        countdownTurnRemaining: this.countdownTurnRemaining(),
        pendingObjectiveChoice: this.pendingObjectiveChoice(),
        pendingRemoteNoiseAmount: this.pendingRemoteNoiseAmount(),
        zombieStock: this.zombieStock(),
        zones: this.zones(),
        survivors: this.survivors(),
        zombies: this.zombies(),
        vehicles: this.vehicles(),
        equipmentDeck: this.equipmentDeck(),
        discardPile: this.discardPile(),
        activeSurvivorId: this.activeSurvivorId(),
        turnOrder: this.turnOrder(),
        combatLog: this.combatLog(),
        pendingFoundItem: this.pendingFoundItem(),
        pendingFoundChoices: this.pendingFoundChoices(),
        isFreeInventoryReorg: this.isFreeInventoryReorg(),
      };

      if (this.status() !== 'START') {
        localStorage.setItem('dead-sector-save', JSON.stringify(snapshot));
      }
    });

    effect(() => {
      const outcome = this.status();
      if (outcome !== 'VICTORY' && outcome !== 'DEFEAT') {
        this.lastRosterOutcome = null;
        return;
      }
      if (this.lastRosterOutcome === outcome) return;
      this.lastRosterOutcome = outcome;
      untracked(() => this.persistFinishedSurvivorProfiles(outcome));
    });
  }

  hasAvailableBakedFreeAction(survivor: Survivor): boolean {
    return this.hasSurvivorSkill(survivor, 'TOTALLY_BAKED') &&
      survivor.turnBonuses.totallyBakedFreeActionAvailable &&
      !survivor.turnBonuses.totallyBakedFreeActionUsed;
  }

  private actionStateAfterCost(
    survivor: Survivor,
    actionCost = 1,
  ): Pick<Survivor, 'actionsLeft' | 'turnBonuses' | 'isHidden'> {
    const usesBakedFreeAction = actionCost > 0 &&
      this.hasAvailableBakedFreeAction(survivor);
    return {
      isHidden: false,
      actionsLeft: Math.max(
        0,
        survivor.actionsLeft - Math.max(0, actionCost - Number(usesBakedFreeAction)),
      ),
      turnBonuses: {
        ...survivor.turnBonuses,
        totallyBakedFreeActionUsed:
          survivor.turnBonuses.totallyBakedFreeActionUsed || usesBakedFreeAction,
      },
    };
  }

  canReadMissionNote(): boolean {
    const survivor = this.activeSurvivor();
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
    );
    return this.canControlSurvivor(survivor.id) &&
      this.isSurvivorAlive(survivor) &&
      this.pendingRemoteNoiseAmount() === null &&
      (survivor.actionsLeft > 0 || this.hasAvailableBakedFreeAction(survivor)) &&
      survivor.forcedFirstActionSearch !== true &&
      survivor.bloodlustAttackPending !== true &&
      !this.isSurvivorActionBlocked(survivor.id) &&
      this.survivorNeedingLevelUp() === null &&
      !this.hasPendingInventoryReorganization() &&
      this.targetingMode() === null &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      this.activeZoneMissionNote() !== null &&
      !this.zombies().some((zombie) => logicalZoneIds.has(zombie.zoneId));
  }

  readMissionNote(): boolean {
    if (!this.canReadMissionNote()) return false;
    const survivor = this.activeSurvivor();
    const note = this.activeZoneMissionNote();
    if (!note) return false;
    this.recordActionSnapshot(`leer la Nota #${note.noteNumber}`);
    this.survivors.update((survivors) =>
      survivors.map((candidate) =>
        candidate.id === survivor.id
          ? {
              ...candidate,
              ...this.actionStateAfterCost(candidate),
            }
          : candidate,
      ),
    );
    this.triggerMissionNote(note.id, note.targetZoneId);
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  dismissActiveNoteModal(): void {
    if (!this.activeNoteModal()) return;
    const [next, ...remaining] = this.pendingNoteModals();
    this.activeNoteModal.set(next ?? null);
    this.pendingNoteModals.set(remaining);
    this.markLocalMutation();
    this.evaluateVictory();
  }

  readonly activeSurvivor = computed(
    () =>
      this.survivors().find((survivor) => survivor.id === this.activeSurvivorId()) ??
      this.survivors()[0],
  );
  readonly activeSurvivorKeyItemIds = computed(
    () => this.survivorKeyItems()[this.activeSurvivorId()] ?? [],
  );
  readonly activeLogicalZoneHasObjective = computed(() => {
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(this.activeSurvivor().zoneId, this.zones()),
    );
    return this.zones().some((zone) => logicalZoneIds.has(zone.id) && zone.hasObjective);
  });
  readonly activeLogicalZoneHasClosedSearchChest = computed(() => {
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(this.activeSurvivor().zoneId, this.zones()),
    );
    return this.zones().some((zone) =>
      logicalZoneIds.has(zone.id) &&
      zone.hasSearchChest === true &&
      zone.isChestSearched !== true,
    );
  });
  readonly canSearchActiveSurvivor = computed(() =>
    this.canSearch(this.activeSurvivor()),
  );
  readonly activeLogicalZoneVehicles = computed(() =>
    this.vehiclesInLogicalZone(this.activeSurvivor().zoneId),
  );
  readonly activeSwitchColor = computed(
    () => this.zones().find((zone) => zone.id === this.activeSurvivor().zoneId)?.switchColor ?? null,
  );
  readonly controlledSurvivorIds = computed(
    () =>
      this.playerAssignments().find(
        (player) => player.playerId === this.localPlayerId(),
      )?.controlledSurvivorIds ?? [],
  );
  readonly canControlActiveSurvivor = computed(() =>
    this.canControlSurvivor(this.activeSurvivorId()),
  );
  readonly allSurvivorsFinished = computed(() =>
    this.survivors()
      .filter((survivor) => this.isSurvivorAlive(survivor))
      .every((survivor) => survivor.hasEndedTurn === true),
  );
  readonly survivorsRemainingTurnCount = computed(() =>
    this.survivors().filter(
      (survivor) => this.isSurvivorAlive(survivor) && survivor.hasEndedTurn !== true,
    ).length,
  );
  readonly canDeferActiveSurvivorTurn = computed(() => {
    const survivor = this.activeSurvivor();
    return this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      this.survivorsRemainingTurnCount() > 1 &&
      this.isSurvivorAlive(survivor) &&
      survivor.hasEndedTurn !== true &&
      this.canControlSurvivor(survivor.id) &&
      this.survivorNeedingLevelUp() === null &&
      !this.hasPendingInventoryReorganization() &&
      this.targetingMode() === null &&
      this.pendingDamage() === null;
  });
  readonly nextUndoAction = computed(
    () => this.actionHistory().at(-1)?.actionDescription ?? null,
  );
  readonly canUndoLastAction = computed(() => {
    const snapshot = this.actionHistory().at(-1);
    return snapshot !== undefined &&
      this.canControlSurvivor(snapshot.activeSurvivorId) &&
      this.canControlActiveSurvivor();
  });
  readonly survivorNeedingLevelUp = computed(
    () => this.survivors().find((survivor) => survivor.pendingLevelUpTier !== null) ?? null,
  );
  readonly tradePartners = computed(() => {
    const activeSurvivor = this.activeSurvivor();
    const zones = this.zones();
    return this.survivors().filter(
      (survivor) =>
        survivor.id !== activeSurvivor.id &&
        this.isSurvivorAlive(survivor) &&
        this.boardService.areSameLogicalZone(
          survivor.zoneId,
          activeSurvivor.zoneId,
          zones,
        ),
    );
  });

  readonly adjacentMoveCosts = computed(() => {
    const survivor = this.activeSurvivor();
    if (!survivor || this.isSurvivorInVehicle(survivor.id)) return [];

    return this.boardService
      .getAdjacentValidZones(this.zones(), survivor)
      .map((zone) => ({
        zoneId: zone.id,
        cost: this.boardService.areSameLogicalZone(survivor.zoneId, zone.id, this.zones())
          ? 0
          : this.boardService.getMoveCost(
              this.zombies(),
              survivor.zoneId,
              this.zones(),
              this.hasSurvivorSkill(survivor, 'SLIPPERY'),
            ),
      }));
  });

  readonly sprintDestinationZoneIds = computed(() =>
    this.getSprintDestinationZoneIds(this.activeSurvivor()),
  );
  readonly batFormDestinationZoneIds = computed(() => {
    const survivor = this.activeSurvivor();
    return this.hasSurvivorSkill(survivor, 'BAT_FORM') &&
        !survivor.turnBonuses.batFormUsed &&
        !this.isSurvivorInVehicle(survivor.id)
      ? this.boardService.getZonesWithinLogicalDistance(
          this.zones(),
          survivor.zoneId,
          2,
        ).map((zone) => zone.id)
      : [];
  });
  readonly chargeDestinationZoneIds = computed(() => {
    const survivor = this.activeSurvivor();
    if (
      !this.hasSurvivorSkill(survivor, 'CHARGE') ||
      survivor.turnBonuses.chargeUsed ||
      this.isSurvivorInVehicle(survivor.id)
    ) return [];
    return this.boardService.getAdjacentValidZones(this.zones(), survivor)
      .filter((zone) => this.hasZombiesInLogicalZone({ ...survivor, zoneId: zone.id }))
      .map((zone) => zone.id);
  });
  readonly shoveDestinationZoneIds = computed(() => {
    const survivor = this.activeSurvivor();
    return this.hasSurvivorSkill(survivor, 'SHOVE') &&
        this.hasZombiesInLogicalZone(survivor)
      ? this.boardService.getAdjacentValidZones(this.zones(), survivor)
          .filter((zone) =>
            !this.boardService.areSameLogicalZone(survivor.zoneId, zone.id, this.zones()),
          )
          .map((zone) => zone.id)
      : [];
  });
  readonly tauntDestinationZoneIds = computed(() => {
    const survivor = this.activeSurvivor();
    return this.boardService.getAdjacentValidZones(this.zones(), survivor)
      .filter((zone) =>
        !this.boardService.areSameLogicalZone(survivor.zoneId, zone.id, this.zones()) &&
        this.boardService.hasLineOfSight(this.zones(), survivor.zoneId, zone.id) &&
        this.zombies().some((zombie) =>
          this.boardService.areSameLogicalZone(zombie.zoneId, zone.id, this.zones()),
        ),
      )
      .map((zone) => zone.id);
  });
  readonly bloodlustDestinationZoneIds = computed(() => {
    const survivor = this.activeSurvivor();
    if (
      !this.hasSurvivorSkill(survivor, 'BLOODLUST_MELEE') ||
      survivor.turnBonuses.bloodlustUsed ||
      !survivor.equipped.some((weapon) => weapon !== null && weapon.range[1] === 0) ||
      this.isSurvivorInVehicle(survivor.id)
    ) return [];
    return this.boardService.getZonesWithinLogicalDistance(this.zones(), survivor.zoneId, 2)
      .filter((zone) => this.hasZombiesInLogicalZone({ ...survivor, zoneId: zone.id }))
      .map((zone) => zone.id);
  });
  readonly notUpTheStairsDestinationZoneIds = computed(() => {
    const survivor = this.activeSurvivor();
    return this.hasSurvivorSkill(survivor, 'NOT_UP_THE_STAIRS') &&
        !survivor.turnBonuses.notUpTheStairsMoveUsed &&
        !this.isSurvivorInVehicle(survivor.id)
      ? this.boardService.getAdjacentValidZones(this.zones(), survivor)
          .filter((zone) => zone.type !== 'BUILDING')
          .map((zone) => zone.id)
      : [];
  });
  readonly smellMyFingerTargets = computed(() => {
    const survivor = this.activeSurvivor();
    if (
      !this.hasSurvivorSkill(survivor, 'SMELL_MY_FINGER') ||
      survivor.smellMyFingerUsedThisMatch === true ||
      !this.canUseTacticalAction()
    ) return [];
    return this.zombies().filter((zombie) =>
      zombie.type === 'ABOMINATION' &&
      (zombie.stunnedTurnsRemaining ?? 0) <= 0 &&
      this.boardService.areSameLogicalZone(survivor.zoneId, zombie.zoneId, this.zones()),
    );
  });
  readonly medicTargets = computed(() => {
    const survivor = this.activeSurvivor();
    return this.hasSurvivorSkill(survivor, 'MEDIC') &&
        !survivor.turnBonuses.medicUsed &&
        this.isCurrentPlayerTurn(survivor)
      ? this.survivors().filter((target) =>
          target.hp > 0 &&
          target.hp < target.maxHp &&
          this.boardService.areSameLogicalZone(survivor.zoneId, target.zoneId, this.zones()),
        )
      : [];
  });
  readonly bornLeaderTargets = computed(() => {
    const survivor = this.activeSurvivor();
    return this.hasSurvivorSkill(survivor, 'BORN_LEADER') &&
        !survivor.turnBonuses.bornLeaderUsed &&
        this.isCurrentPlayerTurn(survivor)
      ? this.survivors().filter((target) =>
          target.id !== survivor.id &&
          target.hp > 0 &&
          target.isGhost !== true &&
          target.hasEndedTurn !== true,
        )
      : [];
  });
  readonly ghostActionTargets = computed(() => {
    const survivor = this.activeSurvivor();
    return survivor.isGhost === true &&
        !survivor.turnBonuses.ghostActionUsed &&
        this.isCurrentPlayerTurn(survivor)
      ? this.survivors().filter((target) =>
          target.id !== survivor.id &&
          target.hp > 0 &&
          target.isGhost !== true &&
          target.hasEndedTurn !== true &&
          this.boardService.areSameLogicalZone(survivor.zoneId, target.zoneId, this.zones()),
        )
      : [];
  });
  readonly lifesaverDestinationZoneIds = computed(() => {
    const survivor = this.activeSurvivor();
    if (
      !this.hasSurvivorSkill(survivor, 'LIFESAVER') ||
      survivor.turnBonuses.lifesaverUsed ||
      this.isSurvivorInVehicle(survivor.id)
    ) return [];
    return this.boardService.getAdjacentValidZones(this.zones(), survivor)
      .filter((zone) =>
        !this.boardService.areSameLogicalZone(survivor.zoneId, zone.id, this.zones()) &&
        this.hasZombiesInLogicalZone({ ...survivor, zoneId: zone.id }),
      )
      .map((zone) => zone.id);
  });

  readonly validMovementZoneIds = computed(() =>
    [
      ...this.adjacentMoveCosts()
        .filter(({ cost }) =>
          cost <= this.activeSurvivor().actionsLeft ||
          this.hasAvailableFreeMove(this.activeSurvivor()) ||
          (this.hasAvailableBakedFreeAction(this.activeSurvivor()) &&
            cost - 1 <= this.activeSurvivor().actionsLeft),
        )
        .map(({ zoneId }) => zoneId),
      ...this.sprintDestinationZoneIds().filter(
        () =>
          this.activeSurvivor().actionsLeft >= 1 ||
          this.hasAvailableFreeMove(this.activeSurvivor()),
      ),
      ...this.batFormDestinationZoneIds(),
      ...this.notUpTheStairsDestinationZoneIds(),
      ...(this.activeSurvivor().turnBonuses.hitAndRunMoveAvailable
        ? this.adjacentMoveCosts().map(({ zoneId }) => zoneId)
        : []),
    ],
  );

  readonly movementCostByZone = computed(
    () => new Map(this.adjacentMoveCosts().map(({ zoneId, cost }) => [zoneId, cost])),
  );

  readonly unaffordableMovementZoneIds = computed(() =>
    this.adjacentMoveCosts()
      .filter(({ cost }) =>
        cost > this.activeSurvivor().actionsLeft &&
        !this.hasAvailableFreeMove(this.activeSurvivor()) &&
        !(this.hasAvailableBakedFreeAction(this.activeSurvivor()) &&
          cost - 1 <= this.activeSurvivor().actionsLeft),
      )
      .map(({ zoneId }) => zoneId),
  );
  readonly zonesWithNoiseTokens = computed(() =>
    this.zones().filter((zone) => zone.type !== 'VOID' && zone.noiseTokens > 0),
  );

  movementCostForZone(zoneId: string): number | null {
    const survivor = this.activeSurvivor();
    if (this.boardService.areSameLogicalZone(survivor.zoneId, zoneId, this.zones())) {
      return 0;
    }
    if (this.batFormDestinationZoneIds().includes(zoneId)) return 0;
    if (
      this.notUpTheStairsDestinationZoneIds().includes(zoneId) ||
      (survivor.turnBonuses.hitAndRunMoveAvailable &&
        this.adjacentMoveCosts().some((zone) => zone.zoneId === zoneId))
    ) return 0;
    if (this.hasAvailableFreeMove(survivor)) return 0;
    if (this.isSprintDestination(zoneId, survivor)) return 1;
    const cost = this.movementCostByZone().get(zoneId);
    if (cost === undefined) return null;
    return this.hasAvailableBakedFreeAction(survivor) && cost > survivor.actionsLeft &&
        cost - 1 <= survivor.actionsLeft
      ? cost - 1
      : cost;
  }

  hasAvailableFreeSearch(survivor: Survivor): boolean {
    return (
      !this.isSurvivorActionBlocked(survivor.id) &&
      survivor.unlockedSkills.some((skill) => skill.id === 'FREE_SEARCH') &&
      !survivor.turnBonuses.freeSearchUsed &&
      !survivor.hasSearchedThisTurn
    );
  }

  hasAvailableFreeMove(survivor: Survivor): boolean {
    return (
      !this.isSurvivorActionBlocked(survivor.id) &&
      survivor.unlockedSkills.some((skill) => skill.id === 'FREE_MOVE_ACTION') &&
      !survivor.turnBonuses.freeMoveUsed
    );
  }

  hasSurvivorSkill(survivor: Survivor, skillId: SkillId): boolean {
    return (survivor.isGhost === true && skillId === 'SLIPPERY') ||
      survivor.unlockedSkills.some((skill) => skill.id === skillId) ||
      survivor.passiveTraits?.some((skill) => skill.id === skillId) === true;
  }

  isSurvivorAlive(survivor: Survivor): boolean {
    return survivor.hp > 0 || survivor.isGhost === true;
  }

  backpackCapacity(survivor: Survivor): number {
    return this.hasSurvivorSkill(survivor, 'HOARD') ? 4 : 3;
  }

  hasAvailableActions(survivor: Survivor): boolean {
    if (
      !this.isSurvivorAlive(survivor) ||
      this.isSurvivorActionBlocked(survivor.id) ||
      survivor.hasEndedTurn === true ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING' ||
      this.pendingObjectiveChoice() !== null ||
      this.hasPendingInventoryReorganization()
    ) return false;

    if (survivor.actionsLeft > 0) return true;

    const zones = this.zones();
    const hasZombiesInRange = (weapon: Weapon) =>
      this.boardService
        .getValidAttackZones(survivor.zoneId, weapon, zones)
        .some((zone) =>
          this.zombies().some((zombie) =>
            this.boardService.areSameLogicalZone(zombie.zoneId, zone.id, zones),
          ),
        );
    const canSearch = this.hasAvailableFreeSearch(survivor) &&
      this.isCurrentLogicalZoneSearchable(survivor);
    const canMove = (this.hasAvailableFreeMove(survivor) ||
      this.batFormDestinationZoneIds().length > 0 ||
      this.notUpTheStairsDestinationZoneIds().length > 0 ||
      survivor.turnBonuses.hitAndRunMoveAvailable ||
      this.lifesaverDestinationZoneIds().length > 0) &&
      !this.isSurvivorInVehicle(survivor.id) &&
      this.boardService
        .getAdjacentValidZones(zones, survivor)
        .some((zone) =>
          !this.boardService.areSameLogicalZone(survivor.zoneId, zone.id, zones),
        );
    const canAttack = survivor.equipped.some(
      (weapon) => weapon !== null &&
        this.availableFreeAttackBonus(survivor, weapon) !== null &&
        hasZombiesInRange(weapon),
    );

    return canSearch || canMove || canAttack ||
      this.chargeDestinationZoneIds().length > 0 ||
      this.bloodlustDestinationZoneIds().length > 0 ||
      this.smellMyFingerTargets().length > 0 ||
      this.medicTargets().length > 0 ||
      this.bornLeaderTargets().length > 0 ||
      this.ghostActionTargets().length > 0 ||
      this.lifesaverDestinationZoneIds().length > 0 ||
      this.canHideAndSeek() ||
      this.hasAvailableBakedFreeAction(survivor) ||
      (this.hasSurvivorSkill(survivor, 'NOISE_MASTER') &&
        (survivor.freeNoiseActionsLeft ?? 0) > 0);
  }

  private canSearch(survivor: Survivor): boolean {
    return this.canControlSurvivor(survivor.id) &&
      this.isSurvivorAlive(survivor) &&
      this.pendingObjectiveChoice() === null &&
      !this.isSurvivorActionBlocked(survivor.id) &&
      survivor.hasEndedTurn !== true &&
      !survivor.hasSearchedThisTurn &&
      (survivor.actionsLeft > 0 ||
        this.hasAvailableFreeSearch(survivor) ||
        this.hasAvailableBakedFreeAction(survivor)) &&
      this.isCurrentLogicalZoneSearchable(survivor) &&
      this.survivorNeedingLevelUp() === null &&
      !this.hasPendingInventoryReorganization() &&
      this.targetingMode() === null &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING';
  }

  private isCurrentLogicalZoneSearchable(survivor: Survivor): boolean {
    const zones = this.zones();
    const zone = zones.find((candidate) => candidate.id === survivor.zoneId);
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, zones),
    );
    const isStreet = zone?.type === 'STREET';
    const hasCarToSearch = zone?.type === 'STREET' &&
      !this.isSurvivorInVehicle(survivor.id) &&
      this.vehicles().some((vehicle) =>
        logicalZoneIds.has(vehicle.zoneId) &&
        (vehicle.type === 'POLICE_CAR' || vehicle.hasBeenSearched !== true),
      );
    return (zone?.type === 'BUILDING' || (isStreet && hasCarToSearch)) &&
      !this.hasZombiesInLogicalZone(survivor);
  }

  vehiclesInLogicalZone(zoneId: string): Vehicle[] {
    if (this.zones().find((zone) => zone.id === zoneId)?.type !== 'STREET') return [];
    const logicalZoneIds = new Set(this.boardService.getLogicalZoneIds(zoneId, this.zones()));
    return this.vehicles().filter((vehicle) => logicalZoneIds.has(vehicle.zoneId));
  }

  vehicleForSurvivor(survivorId: string): Vehicle | null {
    return this.vehicles().find((vehicle) =>
      vehicle.driverSurvivorId === survivorId ||
      vehicle.passengerSurvivorIds.includes(survivorId),
    ) ?? null;
  }

  isSurvivorInVehicle(survivorId: string): boolean {
    return this.vehicleForSurvivor(survivorId) !== null;
  }

  canSearchVehicle(vehicleId: string): boolean {
    const survivor = this.activeSurvivor();
    const vehicle = this.vehicles().find((candidate) => candidate.id === vehicleId);
    const zones = this.zones();
    return this.canSearch(survivor) &&
      vehicle !== undefined &&
      zones.find((zone) => zone.id === survivor.zoneId)?.type === 'STREET' &&
      !this.isSurvivorInVehicle(survivor.id) &&
      this.boardService.areSameLogicalZone(survivor.zoneId, vehicle.zoneId, zones) &&
      !(vehicle.type === 'PIMP_MOBILE' && vehicle.hasBeenSearched === true);
  }

  private canUseVehicleAction(survivorId: string, actionCost = 1): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    return survivor !== undefined &&
      survivor.id === this.activeSurvivorId() &&
      this.canControlSurvivor(survivorId) &&
      this.pendingRemoteNoiseAmount() === null &&
      survivor.hp > 0 &&
      survivor.hasEndedTurn !== true &&
      survivor.actionsLeft + Number(this.hasAvailableBakedFreeAction(survivor)) >= actionCost &&
      survivor.forcedFirstActionSearch !== true &&
      survivor.bloodlustAttackPending !== true &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      this.survivorNeedingLevelUp() === null &&
      !this.hasPendingInventoryReorganization() &&
      this.targetingMode() === null &&
      this.pendingDamage() === null;
  }

  canEnterVehicle(vehicleId: string): boolean {
    const survivor = this.activeSurvivor();
    const vehicle = this.vehicles().find((candidate) => candidate.id === vehicleId);
    return this.canUseVehicleAction(survivor.id) &&
      vehicle !== undefined &&
      !this.isSurvivorInVehicle(survivor.id) &&
      this.zones().find((zone) => zone.id === survivor.zoneId)?.type === 'STREET' &&
      this.boardService.areSameLogicalZone(survivor.zoneId, vehicle.zoneId, this.zones()) &&
      vehicle.passengerSurvivorIds.length + Number(vehicle.driverSurvivorId !== null) < 4;
  }

  enterVehicle(vehicleId: string): boolean {
    if (!this.canEnterVehicle(vehicleId)) return false;
    const survivor = this.activeSurvivor();
    const vehicle = this.vehicles().find((candidate) => candidate.id === vehicleId);
    if (!vehicle) return false;
    if (!this.spendAction(survivor.id, 'subir a un coche')) return false;
    this.vehicles.update((vehicles) => vehicles.map((candidate) =>
      candidate.id !== vehicleId
        ? candidate
        : candidate.driverSurvivorId === null
          ? { ...candidate, driverSurvivorId: survivor.id }
          : { ...candidate, passengerSurvivorIds: [...candidate.passengerSurvivorIds, survivor.id] },
    ));
    this.addCombatLog(
      `${survivor.name} sube al ${vehicle.name} como ${vehicle.driverSurvivorId === null ? 'conductor' : 'pasajero'}.`,
    );
    this.markLocalMutation();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  canTakeDriverSeat(vehicleId: string): boolean {
    const survivor = this.activeSurvivor();
    const vehicle = this.vehicles().find((candidate) => candidate.id === vehicleId);
    return this.canUseVehicleAction(survivor.id) &&
      vehicle !== undefined &&
      vehicle.driverSurvivorId === null &&
      vehicle.passengerSurvivorIds.includes(survivor.id);
  }

  takeDriverSeat(vehicleId: string): boolean {
    if (!this.canTakeDriverSeat(vehicleId)) return false;
    const survivor = this.activeSurvivor();
    if (!this.spendAction(survivor.id, 'ponerse al volante')) return false;
    this.vehicles.update((vehicles) => vehicles.map((vehicle) =>
      vehicle.id !== vehicleId
        ? vehicle
        : {
            ...vehicle,
            driverSurvivorId: survivor.id,
            passengerSurvivorIds: vehicle.passengerSurvivorIds.filter((id) => id !== survivor.id),
          },
    ));
    this.addCombatLog(`${survivor.name} se pone al volante.`);
    this.markLocalMutation();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  canExitVehicle(vehicleId: string): boolean {
    const survivor = this.activeSurvivor();
    const vehicle = this.vehicles().find((candidate) => candidate.id === vehicleId);
    if (!vehicle || this.vehicleForSurvivor(survivor.id)?.id !== vehicleId) return false;
    const zombieEscapeCost = this.zombies().filter((zombie) =>
      this.boardService.areSameLogicalZone(zombie.zoneId, vehicle.zoneId, this.zones()),
    ).length;
    return this.canUseVehicleAction(survivor.id, 1 + zombieEscapeCost);
  }

  exitVehicle(vehicleId: string): boolean {
    if (!this.canExitVehicle(vehicleId)) return false;
    const survivor = this.activeSurvivor();
    const vehicle = this.vehicles().find((candidate) => candidate.id === vehicleId);
    if (!vehicle) return false;
    const zombieEscapeCost = this.zombies().filter((zombie) =>
      this.boardService.areSameLogicalZone(zombie.zoneId, vehicle.zoneId, this.zones()),
    ).length;
    if (!this.spendAction(survivor.id, 'bajar de un coche')) return false;
    if (zombieEscapeCost > 0) {
      this.survivors.update((survivors) => survivors.map((candidate) =>
        candidate.id === survivor.id
          ? { ...candidate, actionsLeft: Math.max(0, candidate.actionsLeft - zombieEscapeCost) }
          : candidate,
      ));
    }
    this.vehicles.update((vehicles) => vehicles.map((candidate) =>
      candidate.id !== vehicleId
        ? candidate
        : {
            ...candidate,
            driverSurvivorId: candidate.driverSurvivorId === survivor.id
              ? null
              : candidate.driverSurvivorId,
            passengerSurvivorIds: candidate.passengerSurvivorIds.filter((id) => id !== survivor.id),
          },
    ));
    this.addCombatLog(`${survivor.name} baja del ${vehicle.name}.`);
    this.markLocalMutation();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  vehicleDriveDestinations(vehicleId: string): string[] {
    const vehicle = this.vehicles().find((candidate) => candidate.id === vehicleId);
    return vehicle
      ? this.boardService.getConnectedStreetPaths(this.zones(), vehicle.zoneId, 2)
        .map((path) => path.at(-1))
        .filter((zoneId): zoneId is string => zoneId !== undefined)
      : [];
  }

  vehicleDriveStepCount(vehicleId: string, targetZoneId: string): number {
    const vehicle = this.vehicles().find((candidate) => candidate.id === vehicleId);
    if (!vehicle) return 0;
    return this.boardService
      .getConnectedStreetPaths(this.zones(), vehicle.zoneId, 2)
      .find((path) => path.at(-1) === targetZoneId)?.length ?? 0;
  }

  canDriveVehicleTo(vehicleId: string, targetZoneId: string): boolean {
    const survivor = this.activeSurvivor();
    const vehicle = this.vehicles().find((candidate) => candidate.id === vehicleId);
    return this.canUseVehicleAction(survivor.id) &&
      vehicle?.driverSurvivorId === survivor.id &&
      this.vehicleDriveStepCount(vehicleId, targetZoneId) > 0;
  }

  driveVehicle(vehicleId: string, targetZoneId: string): boolean {
    if (!this.canDriveVehicleTo(vehicleId, targetZoneId)) return false;
    const survivor = this.activeSurvivor();
    const vehicle = this.vehicles().find((candidate) => candidate.id === vehicleId);
    const path = vehicle
      ? this.boardService
        .getConnectedStreetPaths(this.zones(), vehicle.zoneId, 2)
        .find((candidate) => candidate.at(-1) === targetZoneId)
      : undefined;
    if (!vehicle || !path || !this.spendAction(survivor.id, 'conducir un coche')) return false;

    this.vehicles.update((vehicles) => vehicles.map((candidate) =>
      candidate.id === vehicleId ? { ...candidate, zoneId: targetZoneId } : candidate,
    ));
    const occupantIds = new Set([
      vehicle.driverSurvivorId,
      ...vehicle.passengerSurvivorIds,
    ]);
    this.survivors.update((survivors) => survivors.map((candidate) =>
      occupantIds.has(candidate.id) ? { ...candidate, zoneId: targetZoneId } : candidate,
    ));
    this.zones.update((zones) => zones.map((zone) =>
      zone.id === targetZoneId ? { ...zone, noiseTokens: zone.noiseTokens + 1 } : zone,
    ));

    const killIds = new Set<string>();
    let hitSurvivors = 0;
    for (const zoneId of path) {
      const zombies = this.zombies().filter((zombie) =>
        zombie.zoneId === zoneId && zombie.type !== 'ABOMINATION',
      );
      for (const zombie of zombies) {
        if (Math.floor(Math.random() * 6) + 1 < 4) continue;
        killIds.add(zombie.id);
        this.recordZombieKill(survivor.id, zombie.type);
        const stats = this.zombieCatalog.statsForZombie(zombie);
        const xp = stats.xpReward;
        this.addExperience(survivor.id, xp);
        this.addCombatLog(`${survivor.name} atropella a un ${stats.name} y obtiene ${xp} XP.`);
      }
      for (const pedestrian of this.survivors().filter((candidate) =>
        candidate.hp > 0 &&
        candidate.zoneId === zoneId &&
        !this.isSurvivorInVehicle(candidate.id),
      )) {
        if (Math.floor(Math.random() * 6) + 1 < 4) continue;
        this.damageSurvivor(pedestrian.id, 1, 'atropello de un coche');
        hitSurvivors += 1;
      }
    }
    if (killIds.size > 0) {
      this.zombies.update((zombies) => zombies.filter((zombie) => !killIds.has(zombie.id)));
    }
    this.addCombatLog(
      `${survivor.name} conduce ${vehicle.name} ${path.length} ${path.length === 1 ? 'zona' : 'zonas'} hasta ${targetZoneId.replace('z-', '')}; genera 1 ruido${hitSurvivors ? ` y hiere a ${hitSurvivors} superviviente(s) a pie` : ''}.`,
    );
    this.markLocalMutation();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  private hasZombiesInLogicalZone(survivor: Survivor): boolean {
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
    );
    return this.zombies().some((zombie) => logicalZoneIds.has(zombie.zoneId));
  }

  isSprintDestination(zoneId: string, survivor: Survivor): boolean {
    return this.getSprintDestinationZoneIds(survivor).includes(zoneId);
  }

  availableFreeAttackBonus(survivor: Survivor, weapon: Weapon): FreeAttackBonus | null {
    if (this.isSurvivorActionBlocked(survivor.id)) return null;
    const skills = survivor.unlockedSkills.map((skill) => skill.id);
    if (
      weapon.range[1] === 0 &&
      this.hasSurvivorSkill(survivor, 'BLOODLUST_MELEE') &&
      survivor.turnBonuses.bloodlustUsed &&
      !survivor.turnBonuses.bloodlustAttackUsed
    ) return 'bloodlustAttackUsed';
    if (
      weapon.range[1] === 0 &&
      skills.includes('FREE_MELEE_ACTION') &&
      !survivor.turnBonuses.freeMeleeUsed
    ) return 'freeMeleeUsed';
    if (
      weapon.range[1] >= 1 &&
      skills.includes('FREE_RANGED_ACTION') &&
      !survivor.turnBonuses.freeRangedUsed
    ) return 'freeRangedUsed';
    if (
      skills.includes('FREE_COMBAT_ACTION') &&
      !survivor.turnBonuses.freeCombatUsed
    ) return 'freeCombatUsed';
    return null;
  }

  availableFreeActionCount(survivor: Survivor): number {
    if (this.isSurvivorActionBlocked(survivor.id)) return 0;
    const skills = survivor.unlockedSkills.map((skill) => skill.id);
    const hasWeaponInRange = (isRanged: boolean) =>
      survivor.equipped.some(
        (weapon) => weapon !== null && (weapon.range[1] >= 1) === isRanged,
      );
    return Number(this.hasAvailableFreeSearch(survivor)) +
      Number(this.hasAvailableFreeMove(survivor)) +
      Number(this.hasSurvivorSkill(survivor, 'BAT_FORM') &&
        !survivor.turnBonuses.batFormUsed &&
        !this.isSurvivorInVehicle(survivor.id)) +
      Number(skills.includes('FREE_COMBAT_ACTION') &&
        !survivor.turnBonuses.freeCombatUsed &&
        survivor.equipped.some((weapon) => weapon !== null)) +
      Number(skills.includes('FREE_MELEE_ACTION') &&
        !survivor.turnBonuses.freeMeleeUsed &&
        hasWeaponInRange(false)) +
      Number(skills.includes('FREE_RANGED_ACTION') &&
        !survivor.turnBonuses.freeRangedUsed &&
        hasWeaponInRange(true)) +
      Number(this.hasAvailableBakedFreeAction(survivor)) +
      Math.max(0, survivor.freeNoiseActionsLeft ?? 0);
  }

  private getSprintDestinationZoneIds(survivor: Survivor): string[] {
    if (
      this.isSurvivorInVehicle(survivor.id) ||
      !survivor.unlockedSkills.some((skill) => skill.id === 'SPRINT') ||
      survivor.turnBonuses.sprintUsed
    ) return [];

    const adjacent = this.boardService.getAdjacentValidZones(this.zones(), survivor);
    const adjacentIds = new Set(adjacent.map((zone) => zone.id));
    const destinations = new Set<string>();
    for (const intermediate of adjacent) {
      const intermediateZoneIds = new Set(
        this.boardService.getLogicalZoneIds(intermediate.id, this.zones()),
      );
      if (this.zombies().some((zombie) => intermediateZoneIds.has(zombie.zoneId))) continue;
      for (const destination of this.boardService.getAdjacentValidZones(
        this.zones(),
        { ...survivor, zoneId: intermediate.id },
      )) {
        if (destination.id !== survivor.zoneId && !adjacentIds.has(destination.id)) {
          destinations.add(destination.id);
        }
      }
    }
    return [...destinations];
  }

  readonly dangerLevel = computed<DangerLevel>(() => {
    const highestXp = Math.max(0, ...this.survivors().map((survivor) => survivor.xp));
    if (highestXp >= 43) return 'RED';
    if (highestXp >= 19) return 'ORANGE';
    if (highestXp >= 7) return 'YELLOW';
    return 'BLUE';
  });

  readonly victoryProgress = computed(() => {
    const rules = this.mission()?.victoryRules ?? DEFAULT_MISSION_VICTORY_RULES;
    const objectiveDone = !rules.collectAllObjectives ||
      !this.zones().some(
        (zone) => zone.hasObjective &&
          zone.objectiveConfig?.isFixedStation !== true &&
          zone.objectiveConfig?.countsTowardVictory !== false,
      );
    const switchesDone = !rules.activateAllSwitches ||
      !this.zones().some((zone) => zone.switchColor && zone.switchActivated !== true);
    const survivorsAtExit = !rules.requireAllSurvivorsAtExit || this.survivors()
      .filter((survivor) => survivor.hp > 0)
      .every((survivor) => {
        const logicalZoneIds = new Set(
          this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
        );
        return this.zones().some(
          (zone) => logicalZoneIds.has(zone.id) && zone.type === 'EXIT',
        );
      });
    return {
      objectiveDone,
      switchesDone,
      survivorsAtExit,
      exitUnlocked: this.isExitUnlocked(),
    };
  });

  readonly activeZoneMissionNote = computed(() => {
    const survivor = this.activeSurvivor();
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
    );
    return this.notes().find((note) =>
      note.triggerType === 'ON_ZONE_INTERACT' &&
      note.isTriggered !== true &&
      note.targetZoneId !== undefined &&
      logicalZoneIds.has(note.targetZoneId),
    ) ?? null;
  });

  readonly activeDroppedKeyItems = computed(() => {
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(this.activeSurvivor().zoneId, this.zones()),
    );
    return this.droppedKeyItems().filter((item) => logicalZoneIds.has(item.zoneId));
  });

  hasMissionKeyItem(survivorId: string, itemId: string): boolean {
    return this.survivorKeyItems()[survivorId]?.includes(itemId) === true;
  }

  registerUniqueBossActivationHandler(
    handler: (zombieId: string) => Promise<void>,
  ): void {
    this.uniqueBossActivationHandler = handler;
  }

  placeRemoteNoise(zoneId: string): boolean {
    const amount = this.pendingRemoteNoiseAmount();
    const zone = this.zones().find((candidate) =>
      candidate.id === zoneId && candidate.type !== 'VOID',
    );
    if (amount === null || amount <= 0 || !zone || !this.canControlActiveSurvivor()) {
      return false;
    }
    this.zones.update((zones) => zones.map((candidate) =>
      candidate.id === zoneId
        ? { ...candidate, noiseTokens: candidate.noiseTokens + amount }
        : candidate,
    ));
    this.pendingRemoteNoiseAmount.set(null);
    this.addCombatLog(`Se colocan ${amount} fichas de ruido en la zona ${zoneId.replace('z-', '')}.`);
    this.markLocalMutation();
    return true;
  }

  readonly activeTrapsForSurvivor = computed(() => {
    const survivor = this.activeSurvivor();
    return this.activeTraps().filter((trap) =>
      !trap.isSolved &&
      (trap.victimSurvivorId === survivor.id ||
        this.boardService.areSameLogicalZone(trap.zoneId, survivor.zoneId, this.zones())),
    );
  });

  isSurvivorMovementBlocked(survivorId: string): boolean {
    return this.activeTraps().some((trap) =>
      !trap.isSolved &&
      trap.victimSurvivorId === survivorId &&
      (trap.config.blocksMovement === true ||
        trap.config.mechanism === 'SELF_ROLL_LOCKS'),
    );
  }

  isSurvivorActionBlocked(survivorId: string): boolean {
    return this.activeTraps().some((trap) =>
      !trap.isSolved &&
      trap.victimSurvivorId === survivorId &&
      (trap.config.blocksAllActions === true ||
        trap.config.mechanism === 'ALLY_ACTIONS_RESCUE'),
    );
  }

  canResolveTrap(trapId: string): boolean {
    const trap = this.activeTraps().find((candidate) =>
      candidate.id === trapId && !candidate.isSolved,
    );
    const survivor = this.activeSurvivor();
    if (
      !trap ||
      !survivor ||
      this.pendingRemoteNoiseAmount() !== null ||
      this.pendingObjectiveChoice() !== null ||
      !this.canControlSurvivor(survivor.id) ||
      !this.isSurvivorAlive(survivor) ||
      (survivor.actionsLeft < 1 && !this.hasAvailableBakedFreeAction(survivor)) ||
      survivor.forcedFirstActionSearch === true ||
      survivor.bloodlustAttackPending === true ||
      survivor.hasEndedTurn === true ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING' ||
      this.survivorNeedingLevelUp() !== null ||
      this.hasPendingInventoryReorganization()
    ) return false;
    const sharesTrapZone = this.boardService.areSameLogicalZone(
      survivor.zoneId,
      trap.zoneId,
      this.zones(),
    );
    switch (trap.config.mechanism) {
      case 'ALLY_ACTIONS_RESCUE':
        return survivor.id !== trap.victimSurvivorId && sharesTrapZone;
      case 'SELF_ROLL_LOCKS':
        return survivor.id === trap.victimSurvivorId && sharesTrapZone;
      case 'ZONE_ACTIONS_RISK':
      case 'ZONE_ROLL_KEY_RISK':
        return sharesTrapZone;
      default:
        return false;
    }
  }

  resolveTrap(trapId: string): boolean {
    const trap = this.activeTraps().find((candidate) =>
      candidate.id === trapId && !candidate.isSolved,
    );
    if (!trap || !this.canResolveTrap(trapId)) return false;
    const survivor = this.activeSurvivor();
    const mechanism = trap.config.mechanism;
    if (!this.spendAction(survivor.id, this.trapActionLabel(mechanism))) return false;

    const roll = mechanism === 'ALLY_ACTIONS_RESCUE'
      ? null
      : Math.floor(Math.random() * 6) + 1;
    let progress = trap.progress;
    let isSolved = false;
    if (mechanism === 'ALLY_ACTIONS_RESCUE') {
      progress += 1;
      isSolved = progress >= trap.config.targetCount;
    } else if (mechanism === 'SELF_ROLL_LOCKS') {
      if (roll !== null && roll >= (trap.config.successRollMin ?? 4)) progress += 1;
      isSolved = progress >= trap.config.targetCount;
    } else if (mechanism === 'ZONE_ACTIONS_RISK') {
      if (roll !== null && roll >= (trap.config.successRollMin ?? 4)) progress += 1;
      isSolved = progress >= trap.config.targetCount;
    } else if (mechanism === 'ZONE_ROLL_KEY_RISK') {
      if (roll !== null && roll >= (trap.config.successRollMin ?? 5)) progress += 1;
      isSolved = progress >= trap.config.targetCount;
    }

    this.activeTraps.update((traps) => traps.map((candidate) =>
      candidate.id === trapId ? { ...candidate, progress, isSolved } : candidate,
    ));
    if (
      (mechanism === 'ZONE_ACTIONS_RISK' || mechanism === 'ZONE_ROLL_KEY_RISK') &&
      trap.config.woundOnRollOne === true &&
      roll === 1
    ) {
      this.damageSurvivor(survivor.id, 1, `la trampa «${trap.title}»`);
    }
    this.addCombatLog(
      `${survivor.name} ${this.trapActionLabel(mechanism).toLowerCase()}${roll === null ? '' : `: dado ${roll}`}, progreso ${progress}/${trap.config.targetCount}${isSolved ? ' — reto resuelto' : ''}.`,
    );
    this.markLocalMutation();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  startMission(mission: Mission): void {
    this.resetGame();
    const hydratedZones = this.missionGenerator.hydrateMapMarkers(
      mission.zones ?? this.zones(),
      { resetBuildingDiscovery: true },
    );
    const victoryRules = {
      ...DEFAULT_MISSION_VICTORY_RULES,
      ...mission.victoryRules,
    };
    let preparedZones = hydratedZones.map((zone) => ({
      ...zone,
      ...(victoryRules.randomizeBlueAndGreenObjectives && zone.hasObjective
        ? { randomizeObjectiveColor: false }
        : {}),
      ...(zone.switchColor ? { switchActivated: false } : { switchActivated: undefined }),
    }));
    if (victoryRules.randomizeBlueAndGreenObjectives) {
      const redObjectives = preparedZones
        .filter((zone) =>
          zone.hasObjective &&
          (zone.objectiveConfig?.color ?? zone.objectiveColor ?? 'RED') === 'RED',
        )
        .map((zone) => zone.id);
      for (let index = redObjectives.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        [redObjectives[index], redObjectives[swapIndex]] = [
          redObjectives[swapIndex],
          redObjectives[index],
        ];
      }
      if (redObjectives.length >= 2) {
        const objectiveColors = new Map([
          [redObjectives[0], 'BLUE' as const],
          [redObjectives[1], 'GREEN' as const],
        ]);
        preparedZones = preparedZones.map((zone) => {
          const color = objectiveColors.get(zone.id);
          return color
            ? {
                ...zone,
                objectiveColor: color,
                ...(zone.objectiveConfig
                  ? { objectiveConfig: { ...zone.objectiveConfig, color } }
                  : {}),
                randomizeObjectiveColor: false,
              }
            : zone;
        });
      }
    } else {
      preparedZones = preparedZones.map((zone) => {
        if (!zone.hasObjective || !zone.randomizeObjectiveColor) return zone;
        const color = Math.random() < 0.5 ? 'BLUE' : 'GREEN';
        return {
          ...zone,
          objectiveColor: color,
          ...(zone.objectiveConfig
            ? { objectiveConfig: { ...zone.objectiveConfig, color } }
            : {}),
          randomizeObjectiveColor: false,
        };
      });
    }
    const initialZombies = this.createInitialMissionZombies(
      mission.initialZombies ?? [],
      preparedZones,
    );
    this.zones.set(preparedZones);
    this.vehicles.set(
      structuredClone(mission.initialVehicles ?? [])
        .filter((vehicle) =>
          preparedZones.some((zone) => zone.id === vehicle.zoneId && zone.type === 'STREET'),
        )
        .map((vehicle) => ({
          ...vehicle,
          driverSurvivorId: null,
          passengerSurvivorIds: [],
        })),
    );
    this.notes.set(
      structuredClone(mission.notes ?? []).map((note) => ({
        ...note,
        isTriggered: false,
      })),
    );
    this.isExitUnlocked.set(!mission.exitStartsLocked);
    this.activeNoteModal.set(null);
    this.pendingNoteModals.set([]);
    this.activeTraps.set([]);
    this.survivorKeyItems.set({});
    this.droppedKeyItems.set([]);
    this.activeStations.set({});
    this.collectedStationObjectiveZoneIds.set([]);
    this.bossStunnedTurns.set(0);
    this.countdownTurnRemaining.set(null);
    this.pendingObjectiveChoice.set(null);
    this.pendingRemoteNoiseAmount.set(null);
    this.objectiveCollected.set(!this.zones().some((zone) =>
      zone.hasObjective && zone.objectiveConfig?.isFixedStation !== true,
    ));
    const playableZoneIds = new Set(
      this.zones()
        .filter((zone) => zone.type !== 'VOID')
        .map((zone) => zone.id),
    );
    const fallbackZoneId = this.zones().find((zone) => zone.type !== 'VOID')?.id;
    if ((mission.zones || mission.startingZoneId) && !fallbackZoneId) {
      throw new Error('La misión debe incluir al menos una casilla accesible.');
    }
    if (
      mission.initialSurvivorPositions?.some((zoneId) => !playableZoneIds.has(zoneId)) &&
      !fallbackZoneId
    ) {
      throw new Error('No se puede ubicar a los supervivientes: el mapa no tiene casillas accesibles.');
    }
    const initialSurvivorPositions = mission.initialSurvivorPositions?.map((zoneId) =>
      playableZoneIds.has(zoneId) ? zoneId : fallbackZoneId ?? '',
    );
    const startingZoneId =
      mission.startingZoneId && playableZoneIds.has(mission.startingZoneId)
        ? mission.startingZoneId
        : initialSurvivorPositions?.[0] ??
          (mission.zones || mission.startingZoneId ? fallbackZoneId : undefined);
    this.mission.set({
      ...mission,
      startingZoneId,
      victoryRules,
      ...(initialSurvivorPositions ? { initialSurvivorPositions } : {}),
    });
    this.missionMeta.set(this.missionMetaFrom(mission, victoryRules));
    if (mission.zones) {
      const safeStreetZoneIds = this.zones()
        .filter(
          (zone) =>
            zone.type === 'STREET' &&
            zone.id !== startingZoneId &&
            !zone.isSpawnZone,
        )
        .map((zone) => zone.id);
      const zombieZoneIds = safeStreetZoneIds.length > 0
        ? safeStreetZoneIds
        : [...playableZoneIds];
      this.zombies.update((zombies) =>
        zombies.map((zombie, index) => ({
          ...zombie,
          zoneId: zombieZoneIds[index % zombieZoneIds.length],
        })),
      );
    }
    if (initialZombies.length > 0) {
      this.zombies.update((zombies) => [...zombies, ...initialZombies]);
    }
    if (startingZoneId) {
      this.survivors.update((survivors) =>
        survivors.map((survivor) => ({ ...survivor, zoneId: startingZoneId })),
      );
    }
    if (mission.survivorCount && mission.survivorCount !== DEFAULT_SURVIVOR_IDS.length) {
      this.survivors.set(
        createStartingSurvivors(
          this.survivorCatalog()
            .slice(0, mission.survivorCount)
            .map((survivor) => survivor.id),
          this.survivorCatalog(),
        ),
      );
    }
    if (initialSurvivorPositions?.length) {
      this.survivors.update((survivors) =>
        survivors.map((survivor, index) => ({
          ...survivor,
          zoneId: initialSurvivorPositions[index % initialSurvivorPositions.length],
          hasEndedTurn: false,
        })),
      );
    }
    this.survivors.update((survivors) =>
      survivors.map((survivor) => ({ ...survivor, hasEndedTurn: false })),
    );
    const initialLogicalZoneIds = new Set(
      this.survivors().flatMap((survivor) =>
        this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
      ),
    );
    this.zones.update((zones) =>
      zones.map((zone) =>
        zone.type === 'BUILDING'
          ? {
              ...zone,
              isRevealed: initialLogicalZoneIds.has(zone.id),
              hasSpawned: initialLogicalZoneIds.has(zone.id),
            }
          : zone,
      ),
    );
    this.turnOrder.set(this.survivors().map((survivor) => survivor.id));
    this.activeSurvivorId.set(this.turnOrder()[0] ?? this.activeSurvivorId());
    this.survivors.update((survivors) => survivors.map((survivor) => ({
      ...survivor,
      hp: survivor.maxHp,
      actionsLeft: survivor.maxActions,
      hasSearchedThisTurn: false,
      hasEndedTurn: false,
      finalTwistUsedThisMatch: false,
      finalTwistShieldActive: false,
      forcedFirstActionSearch: false,
      bloodlustAttackPending: false,
      freeNoiseActionsLeft: this.hasSurvivorSkill(survivor, 'NOISE_MASTER') ? 3 : 0,
      notUpTheStairsSaveUsed: false,
      smellMyFingerUsedThisMatch: false,
      isHidden: false,
      isGhost: false,
      toughWoundPreventedThisPhase: false,
      turnBonuses: createTurnBonuses(),
    })));
    this.beginSurvivorTurn(this.activeSurvivorId());
    this.defeatReason.set(null);
    this.status.set('PLAYING');
    this.objectiveCollected.set(
      !this.zones().some((zone) => zone.hasObjective),
    );
    this.addCombatLog(`Misión iniciada: ${mission.name}.`);
    this.evaluateAutomaticMissionNotes();
    this.evaluateVictory();
  }

  prepareMissionSurvivors(survivorIds: readonly string[]): boolean {
    const requiredCount = this.mission()?.survivorCount ?? DEFAULT_SURVIVOR_IDS.length;
    const survivorsById = new Map(this.survivors().map((survivor) => [survivor.id, survivor]));
    if (
      survivorIds.length !== requiredCount ||
      new Set(survivorIds).size !== survivorIds.length ||
      survivorIds.some((survivorId) =>
        !survivorsById.has(survivorId) &&
        !this.survivorCatalog().some((survivor) => survivor.id === survivorId),
      )
    ) {
      return false;
    }

    const missingSurvivors = createStartingSurvivors(
      survivorIds.filter((survivorId) => !survivorsById.has(survivorId)),
      this.survivorCatalog(),
    );
    for (const survivor of missingSurvivors) {
      survivorsById.set(survivor.id, survivor);
    }
    const selectedSurvivors: Survivor[] = [];
    for (const survivorId of survivorIds) {
      const survivor = survivorsById.get(survivorId);
      if (!survivor) return false;
      selectedSurvivors.push(survivor);
    }

    this.survivors.set(
      selectedSurvivors.map((survivor, index) => ({
        ...survivor,
        hp: survivor.maxHp,
        actionsLeft: survivor.maxActions,
        zoneId: this.mission()?.startingZoneId ??
          STARTING_SURVIVOR_ZONES[index % STARTING_SURVIVOR_ZONES.length],
        hasSearchedThisTurn: false,
        hasEndedTurn: false,
        pendingLevelUpTier: null,
        turnBonuses: createTurnBonuses(),
        notUpTheStairsSaveUsed: false,
        smellMyFingerUsedThisMatch: false,
        isHidden: false,
        isGhost: false,
        toughWoundPreventedThisPhase: false,
        finalTwistUsedThisMatch: false,
        finalTwistShieldActive: false,
        forcedFirstActionSearch: false,
        bloodlustAttackPending: false,
        freeNoiseActionsLeft: this.hasSurvivorSkill(survivor, 'NOISE_MASTER') ? 3 : 0,
        stats: createSurvivorMatchStats(),
      })),
    );
    this.turnOrder.set(selectedSurvivors.map((survivor) => survivor.id));
    this.activeSurvivorId.set(selectedSurvivors[0].id);
    this.beginSurvivorTurn(selectedSurvivors[0].id);
    this.status.set('PLAYING');
    this.markLocalMutation();
    return true;
  }

  filterSurvivorsToMissionTeam(survivorIds: readonly string[]): boolean | null {
    const requiredCount = this.mission()?.survivorCount ?? DEFAULT_SURVIVOR_IDS.length;
    const uniqueIds = new Set(survivorIds);
    const currentById = new Map(this.survivors().map((survivor) => [survivor.id, survivor]));
    if (
      survivorIds.length !== requiredCount ||
      uniqueIds.size !== survivorIds.length ||
      survivorIds.some((survivorId) =>
        !currentById.has(survivorId) &&
        !this.survivorCatalog().some((survivor) => survivor.id === survivorId),
      )
    ) {
      return null;
    }

    const missingSurvivors = createStartingSurvivors(
      survivorIds.filter((survivorId) => !currentById.has(survivorId)),
      this.survivorCatalog(),
    );
    for (const survivor of missingSurvivors) {
      currentById.set(survivor.id, survivor);
    }

    const selectedSurvivors: Survivor[] = [];
    for (const survivorId of survivorIds) {
      const survivor = currentById.get(survivorId);
      if (!survivor) return null;
      selectedSurvivors.push(survivor);
    }
    const selectedIds = new Set(survivorIds);
    const nextTurnOrder = this.turnOrder().filter(
      (survivorId, index, order) =>
        selectedIds.has(survivorId) && order.indexOf(survivorId) === index,
    );
    for (const survivorId of survivorIds) {
      if (!nextTurnOrder.includes(survivorId)) nextTurnOrder.push(survivorId);
    }
    const activeSurvivorId = selectedIds.has(this.activeSurvivorId())
      ? this.activeSurvivorId()
      : nextTurnOrder[0];
    const changed = this.survivors().length !== selectedSurvivors.length ||
      this.survivors().some((survivor, index) => survivor.id !== selectedSurvivors[index].id) ||
      this.turnOrder().some((survivorId, index) => survivorId !== nextTurnOrder[index]) ||
      this.turnOrder().length !== nextTurnOrder.length ||
      this.activeSurvivorId() !== activeSurvivorId;
    if (!changed) return false;

    this.survivors.set(selectedSurvivors);
    this.turnOrder.set(nextTurnOrder);
    this.activeSurvivorId.set(activeSurvivorId);
    this.markLocalMutation();
    return true;
  }

  createLobbySurvivorRoster(): Survivor[] {
    const catalog = this.survivorCatalog();
    const startingZoneId = this.mission()?.startingZoneId;
    return createStartingSurvivors(catalog.map((survivor) => survivor.id), catalog)
      .map((survivor, index) => ({
        ...survivor,
        zoneId: startingZoneId ?? STARTING_SURVIVOR_ZONES[index % STARTING_SURVIVOR_ZONES.length],
      }));
  }

  continueSavedGame(): void {
    if (this.status() !== 'START') return;
    this.restore();
  }

  hasSavedGame(): boolean {
    return localStorage.getItem('dead-sector-save') !== null;
  }

  clearSavedGame(): void {
    localStorage.removeItem('dead-sector-save');
  }

  getSavedSurvivorProfile(survivorId: string): SavedSurvivorProfile | null {
    return this.savedSurvivorProfiles().find((profile) => profile.survivorId === survivorId) ?? null;
  }

  setSurvivorCatalog(catalog: readonly SurvivorCatalogEntry[]): void {
    this.survivorCatalog.set(structuredClone([...catalog]));
  }

  replaceSavedSurvivorProfiles(profiles: unknown): void {
    if (!Array.isArray(profiles)) {
      throw new Error('El roster de supervivientes guardado no es válido.');
    }

    const validatedProfiles: SavedSurvivorProfile[] = [];
    for (const profile of profiles) {
      if (!isSavedSurvivorProfile(profile)) {
        throw new Error('El roster contiene un perfil de superviviente no válido.');
      }
      validatedProfiles.push(profile);
    }
    this.writeSavedSurvivorProfiles(validatedProfiles);
  }

  upsertSavedSurvivorProfile(profile: SavedSurvivorProfile): void {
    if (!isSavedSurvivorProfile(profile)) {
      throw new Error('El perfil de superviviente no es válido.');
    }
    this.writeSavedSurvivorProfiles([
      ...this.savedSurvivorProfiles().filter(
        (savedProfile) => savedProfile.survivorId !== profile.survivorId,
      ),
      profile,
    ]);
  }

  removeSavedSurvivorProfile(survivorId: string): void {
    this.writeSavedSurvivorProfiles(
      this.savedSurvivorProfiles().filter((profile) => profile.survivorId !== survivorId),
    );
  }

  isSavedSurvivorProfileApplied(survivorId: string): boolean {
    const profile = this.getSavedSurvivorProfile(survivorId);
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (!profile || !survivor) return false;

    return (
      profile.xp === survivor.xp &&
      calculateMaxActions(profile.xp, profile.unlockedSkills) === survivor.maxActions &&
      profile.equipped.map((weapon) => weapon?.id ?? null).join('|') ===
        survivor.equipped.map((weapon) => weapon?.id ?? null).join('|') &&
      profile.backpack.map((weapon) => weapon?.id ?? null).join('|') ===
        survivor.backpack.map((weapon) => weapon?.id ?? null).join('|') &&
      profile.unlockedSkills.map((skill) => skill.id).join('|') ===
        survivor.unlockedSkills.map((skill) => skill.id).join('|')
    );
  }

  applySurvivorProgress(survivorId: string, keepProgress: boolean): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (!survivor) return false;

    let updatedSurvivor: Survivor;
    if (keepProgress) {
      const profile = this.getSavedSurvivorProfile(survivorId);
      if (!profile) return false;
      const maxActions = calculateMaxActions(profile.xp, profile.unlockedSkills);
      updatedSurvivor = {
        ...survivor,
        xp: profile.xp,
        maxActions,
        actionsLeft: maxActions,
        equipped: structuredClone(profile.equipped),
        backpack: structuredClone(profile.backpack),
        unlockedSkills: structuredClone(profile.unlockedSkills),
        pendingLevelUpTier: null,
      };
    } else {
      const startingLoadout = STARTING_SURVIVOR_LOADOUTS[survivorId] ?? {
        maxActions: 3,
        actionsLeft: 3,
        equipped: [
          survivor.startingWeaponId
            ? WEAPON_CATALOG.find((weapon) => weapon.id === survivor.startingWeaponId) ?? PISTOL
            : PISTOL,
          null,
        ] as [Weapon | null, Weapon | null],
        backpack: [PAN, null, null],
      };
      const configuredWeapon = survivor.startingWeaponId
        ? WEAPON_CATALOG.find((weapon) => weapon.id === survivor.startingWeaponId)
        : undefined;
      const loadout = configuredWeapon
        ? {
            ...startingLoadout,
            equipped: [configuredWeapon, null] as [Weapon | null, Weapon | null],
            backpack: [PAN, null, null],
          }
        : startingLoadout;
      updatedSurvivor = {
        ...survivor,
        xp: 0,
        maxActions: loadout.maxActions,
        actionsLeft: loadout.actionsLeft,
        equipped: structuredClone(loadout.equipped),
        backpack: structuredClone(loadout.backpack),
        unlockedSkills: [...survivor.skillTree.BLUE],
        pendingLevelUpTier: null,
      };
    }

    this.survivors.update((survivors) =>
      survivors.map((candidate) => candidate.id === survivorId ? updatedSurvivor : candidate),
    );
    this.markLocalMutation();
    return true;
  }

  returnToMenu(): void {
    this.resetGame();
    this.status.set('START');
    this.localPlayerId.set(null);
    this.playerAssignments.set([]);
  }

  activateSurvivor(survivorId: string): void {
    if (
      this.survivorNeedingLevelUp() ||
      this.hasPendingInventoryReorganization() ||
      (this.localPlayerId() !== null && survivorId !== this.activeSurvivorId())
    ) return;
    this.cancelTargeting();
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (
      survivor &&
      this.isSurvivorAlive(survivor) &&
      survivor.hasEndedTurn !== true &&
      this.canControlSurvivor(survivorId)
    ) {
      this.activeSurvivorId.set(survivorId);
      this.beginSurvivorTurn(survivorId);
    }
  }

  moveSurvivorTurnOrder(survivorId: string, direction: 'UP' | 'DOWN'): void {
    if (this.phase() !== 'PLAYERS') return;
    const order = this.normalizedTurnOrder(this.turnOrder());
    const index = order.indexOf(survivorId);
    const nextIndex = index + (direction === 'UP' ? -1 : 1);
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    const neighbor = this.survivors().find(
      (candidate) => candidate.id === order[nextIndex],
    );
    if (
      index < 0 ||
      nextIndex < 0 ||
      nextIndex >= order.length ||
      !survivor ||
      !neighbor ||
      !this.isSurvivorAlive(survivor) ||
      !this.isSurvivorAlive(neighbor) ||
      survivor.hasEndedTurn === true ||
      neighbor.hasEndedTurn === true
    ) return;

    [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
    this.turnOrder.set(order);
    this.markLocalMutation();
  }

  endActiveSurvivorTurn(): void {
    const survivor = this.activeSurvivor();
    if (
      !survivor ||
      !this.isSurvivorAlive(survivor) ||
      this.pendingRemoteNoiseAmount() !== null ||
      this.pendingObjectiveChoice() !== null ||
      survivor.forcedFirstActionSearch === true ||
      survivor.bloodlustAttackPending === true ||
      survivor.hasEndedTurn === true ||
      !this.canControlSurvivor(survivor.id) ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING' ||
      this.survivorNeedingLevelUp() ||
      this.hasPendingInventoryReorganization() ||
      this.targetingMode()
    ) return;

    this.recordActionSnapshot('finalizar el turno');
    this.markSurvivorTurnEnded(survivor.id);
  }

  deferActiveSurvivorTurn(): boolean {
    if (!this.canDeferActiveSurvivorTurn()) return false;
    const survivor = this.activeSurvivor();
    this.recordActionSnapshot('posponer la activación');
    this.addCombatLog(`${survivor.name} pospone su activación.`);
    return this.activateNextPendingSurvivor() !== null;
  }

  completeSurvivorAction(survivorId: string): void {
    if (survivorId !== this.activeSurvivorId()) return;
    this.advanceIfNoActionsRemain(survivorId);
  }

  consumeSlayerMeleeBonus(survivorId: string): void {
    this.survivors.update((survivors) => survivors.map((survivor) =>
      survivor.id === survivorId
        ? {
            ...survivor,
            turnBonuses: { ...survivor.turnBonuses, slayerMeleeAbomUsed: true },
          }
        : survivor,
    ));
  }

  canControlSurvivor(survivorId: string): boolean {
    const localPlayerId = this.localPlayerId();
    if (!localPlayerId) return true;
    const owner = this.playerAssignments().find((player) =>
      player.controlledSurvivorIds.includes(survivorId),
    );
    return owner?.playerId === localPlayerId;
  }

  playerNameForSurvivor(survivorId: string): string | null {
    return this.playerAssignments().find((player) =>
      player.controlledSurvivorIds.includes(survivorId),
    )?.playerName ?? null;
  }

  getAutomaticMeleeTarget(survivor: Survivor): Zombie | null {
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
    );
    const zombiesInLogicalZone = this.zombies().filter((zombie) =>
      logicalZoneIds.has(zombie.zoneId),
    );
    const zombieVariants = new Set(
      zombiesInLogicalZone.map((zombie) => zombie.catalogId ?? zombie.type),
    );

    return zombieVariants.size === 1
      ? zombiesInLogicalZone[0] ?? null
      : null;
  }

  hasMultipleZombieTargetTypes(zoneId: string, isRanged = false): boolean {
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(zoneId, this.zones()),
    );
    return new Set(
      this.zombies()
        .filter((zombie) =>
          logicalZoneIds.has(zombie.zoneId) &&
          (!isRanged ||
            !this.zombieCatalog.statsForZombie(zombie).specialAbilities?.includes('RANGED_IMMUNE')),
        )
        .map((zombie) => zombie.catalogId ?? zombie.type),
    ).size > 1;
  }

  beginTargeting(weapon: Weapon, targetZoneId?: string): boolean {
    const survivor = this.activeSurvivor();
    const isMolotov = weapon.isMolotov === true || weapon.id === 'molotov';
    const isMelee = weapon.range[1] === 0 && !isMolotov;
    const isEquipped = survivor.equipped.some((item) => item?.id === weapon.id);
    const logicalZoneIds = targetZoneId
      ? this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones())
      : [];
    if (
      !isEquipped ||
      (targetZoneId !== undefined &&
        (!isMelee ||
          !logicalZoneIds.includes(targetZoneId) ||
          !this.zombies().some((zombie) => zombie.zoneId === targetZoneId))) ||
      !this.canControlSurvivor(survivor.id) ||
      !this.isSurvivorAlive(survivor) ||
      survivor.forcedFirstActionSearch === true ||
      (survivor.bloodlustAttackPending === true && !isMelee) ||
      this.pendingRemoteNoiseAmount() !== null ||
      this.hasPendingInventoryReorganization() ||
      (
        survivor.actionsLeft < 1 &&
        this.availableFreeAttackBonus(survivor, weapon) === null &&
        !this.hasAvailableBakedFreeAction(survivor)
      ) ||
      this.survivorNeedingLevelUp() !== null ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING'
    ) {
      return false;
    }

    this.targetingMode.set({
      weapon,
      stage: isMelee ? 'ZOMBIE' : 'ZONE',
      zoneId: isMelee ? targetZoneId ?? survivor.zoneId : null,
    });
    return true;
  }

  selectTargetZone(zoneId: string, validZoneIds: string[]): void {
    const mode = this.targetingMode();
    if (mode?.stage !== 'ZONE' || !validZoneIds.includes(zoneId)) return;
    const isMolotov = mode.weapon.isMolotov === true || mode.weapon.id === 'molotov';
    const activeSurvivor = this.activeSurvivor();
    const pointBlank = this.hasSurvivorSkill(this.activeSurvivor(), 'POINT_BLANK') &&
      this.boardService.areSameLogicalZone(
        activeSurvivor.zoneId,
        zoneId,
        this.zones(),
      );
    const canChooseTarget = mode.weapon.ignoreTargetPriority === true ||
      this.hasSurvivorSkill(activeSurvivor, 'SNIPER') ||
      pointBlank;
    this.targetingMode.set({
      ...mode,
      stage: isMolotov
        ? 'RESOLVE'
        : canChooseTarget &&
            this.hasMultipleZombieTargetTypes(zoneId, mode.weapon.range[1] >= 1)
          ? 'ZOMBIE'
          : 'RESOLVE',
      zoneId,
    });
  }

  cancelTargeting(): void {
    this.targetingMode.set(null);
  }

  commitInventory(
    survivorId: string,
    equipped: [Weapon | null, Weapon | null],
    backpack: (Weapon | null)[],
  ): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    const resolvesFreeReorganization =
      this.isFreeInventoryReorg() || this.pendingFoundItem() !== null;
    if (
      !survivor ||
      !this.canControlSurvivor(survivorId) ||
      (!resolvesFreeReorganization && survivor.actionsLeft < 1 &&
        !this.hasAvailableBakedFreeAction(survivor)) ||
      survivor.forcedFirstActionSearch === true ||
      survivor.bloodlustAttackPending === true ||
      (resolvesFreeReorganization && survivorId !== this.activeSurvivorId()) ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING' ||
      this.survivorNeedingLevelUp() !== null ||
      backpack.length !== this.backpackCapacity(survivor)
    ) {
      return false;
    }

    const normalizedInventory = normalizeHandInventory(equipped, backpack);
    if (!normalizedInventory) return false;
    equipped = normalizedInventory.equipped;
    backpack = normalizedInventory.backpack;

    if (!resolvesFreeReorganization) this.recordActionSnapshot('reorganizar el inventario');
    const remainingCounts = new Map<string, number>();
    for (const weapon of [...equipped, ...backpack].filter(
      (item): item is Weapon => item !== null,
    )) {
      remainingCounts.set(weapon.id, (remainingCounts.get(weapon.id) ?? 0) + 1);
    }
    const discarded: Weapon[] = [];
    const pendingCards = this.pendingFoundChoices().length
      ? this.pendingFoundChoices()
      : this.pendingFoundItem()
        ? [this.pendingFoundItem()!]
        : [];
    for (const weapon of [
      ...survivor.equipped,
      ...survivor.backpack,
      ...pendingCards,
    ].filter((item): item is Weapon => item !== null)) {
      const count = remainingCounts.get(weapon.id) ?? 0;
      if (count > 0) remainingCounts.set(weapon.id, count - 1);
      else discarded.push(weapon);
    }

    this.survivors.update((survivors) =>
      survivors.map((candidate) =>
        candidate.id === survivorId
          ? {
              ...candidate,
              equipped,
              backpack,
              actionsLeft: resolvesFreeReorganization
                || this.hasAvailableBakedFreeAction(candidate)
                ? candidate.actionsLeft
                : candidate.actionsLeft - 1,
              turnBonuses: {
                ...candidate.turnBonuses,
                totallyBakedFreeActionUsed:
                  candidate.turnBonuses.totallyBakedFreeActionUsed ||
                  (!resolvesFreeReorganization &&
                    this.hasAvailableBakedFreeAction(candidate)),
              },
            }
          : candidate,
      ),
    );
    if (discarded.length > 0) {
      this.discardPile.update((pile) => [...pile, ...discarded]);
    }
    if (resolvesFreeReorganization) {
      this.pendingFoundItem.set(null);
      this.pendingFoundChoices.set([]);
      this.isFreeInventoryReorg.set(false);
    }
    this.addCombatLog(`${survivor.name} reorganiza su inventario.`);
    if (resolvesFreeReorganization) this.markLocalMutation();
    this.advanceIfNoActionsRemain(survivorId);
    return true;
  }

  choosePendingFoundChoice(weaponId: string): void {
    const choice = this.pendingFoundChoices().find((weapon) => weapon.id === weaponId);
    if (!choice) return;
    this.pendingFoundItem.set(choice);
    this.markLocalMutation();
  }

  discardInventoryItem(survivorId: string, weaponId: string): boolean {
    return this.discardInventoryMatching(
      survivorId,
      (weapon) => weapon.id === weaponId,
    );
  }

  discardInventoryWeapon(survivorId: string, weapon: Weapon): boolean {
    return this.discardInventoryMatching(survivorId, (candidate) => candidate === weapon);
  }

  private discardInventoryMatching(
    survivorId: string,
    matches: (weapon: Weapon) => boolean,
  ): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (!survivor) return false;
    const handIndex = survivor.equipped.findIndex(
      (weapon) => weapon !== null && matches(weapon),
    );
    const backpackIndex = handIndex < 0
      ? survivor.backpack.findIndex((weapon) => weapon !== null && matches(weapon))
      : -1;
    const discarded = handIndex >= 0
      ? survivor.equipped[handIndex]
      : backpackIndex >= 0
        ? survivor.backpack[backpackIndex]
        : null;
    if (!discarded) return false;

    this.survivors.update((survivors) =>
      survivors.map((candidate) => {
        if (candidate.id !== survivorId) return candidate;
        if (handIndex >= 0) {
          const equipped: [Weapon | null, Weapon | null] = [...candidate.equipped];
          equipped[handIndex] = null;
          return { ...candidate, equipped };
        }
        const backpack = [...candidate.backpack];
        backpack[backpackIndex] = null;
        return { ...candidate, backpack };
      }),
    );
    this.discardPile.update((pile) => [...pile, discarded]);
    this.markLocalMutation();
    return true;
  }

  canUseConsumable(survivorId: string, weaponId: string): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    const item = survivor
      ? [...survivor.equipped, ...survivor.backpack].find((weapon) => weapon?.id === weaponId)
      : null;
    return Boolean(
      survivor &&
      item?.isConsumable === true &&
      (item.xpOnConsume ?? 0) > 0 &&
      this.isSurvivorAlive(survivor) &&
      (survivor.actionsLeft >= 1 || this.hasAvailableBakedFreeAction(survivor)) &&
      survivor.forcedFirstActionSearch !== true &&
      survivor.bloodlustAttackPending !== true &&
      !survivor.hasEndedTurn &&
      this.canControlSurvivor(survivorId) &&
      survivorId === this.activeSurvivorId() &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      !this.hasPendingInventoryReorganization() &&
      this.survivorNeedingLevelUp() === null &&
      this.pendingDamage() === null &&
      this.targetingMode() === null,
    );
  }

  useConsumable(survivorId: string, weaponId: string): boolean {
    if (!this.canUseConsumable(survivorId, weaponId)) return false;
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    const equippedItem = survivor?.equipped.find((weapon) => weapon?.id === weaponId) ?? null;
    const item = equippedItem ??
      survivor?.backpack.find((weapon) => weapon?.id === weaponId) ??
      null;
    if (!survivor || !item?.xpOnConsume) return false;

    const consumedFromEquipped = equippedItem !== null;
    if (!this.spendAction(survivorId, `consumir ${item.name}`)) return false;
    if (!this.discardInventoryItem(survivorId, weaponId)) return false;
    this.addExperience(survivorId, item.xpOnConsume);
    this.addCombatLog(`${survivor.name} consume ${item.name} y gana ${item.xpOnConsume} XP.`);
    const updatedSurvivor = this.survivors().find((candidate) => candidate.id === survivorId);
    const openedReorganization = consumedFromEquipped &&
      updatedSurvivor?.backpack.some((weapon) => weapon !== null) === true &&
      this.openFreeInventoryReorganization(survivorId);
    if (!openedReorganization) this.completeSurvivorAction(survivorId);
    return true;
  }

  canCraftMolotov(survivorId: string): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    const items = survivor
      ? [...survivor.equipped, ...survivor.backpack].filter(
          (weapon): weapon is Weapon => weapon !== null,
        )
      : [];
    return Boolean(
      survivor &&
      items.some((weapon) => weapon.utilityEffect === 'COMBINE_BOTTLE') &&
      items.some((weapon) => weapon.utilityEffect === 'COMBINE_GASOLINE') &&
      this.isSurvivorAlive(survivor) &&
      !survivor.hasEndedTurn &&
      survivor.forcedFirstActionSearch !== true &&
      survivor.bloodlustAttackPending !== true &&
      this.canControlSurvivor(survivorId) &&
      survivorId === this.activeSurvivorId() &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      !this.hasPendingInventoryReorganization() &&
      this.survivorNeedingLevelUp() === null &&
      this.pendingDamage() === null &&
      this.targetingMode() === null,
    );
  }

  craftMolotov(survivorId: string): boolean {
    if (!this.canCraftMolotov(survivorId)) return false;
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (!survivor) return false;
    const inventory = [...survivor.equipped, ...survivor.backpack];
    const bottle = inventory.find((weapon) => weapon?.utilityEffect === 'COMBINE_BOTTLE');
    const gasoline = inventory.find((weapon) => weapon?.utilityEffect === 'COMBINE_GASOLINE');
    if (!bottle || !gasoline) return false;

    this.recordActionSnapshot('fabricar un Cóctel Molotov');
    const nextInventory = inventory.map((weapon) =>
      weapon === bottle || weapon === gasoline ? null : weapon,
    );
    const hasTwoHandWeapon = survivor.equipped.some(
      (weapon) => weaponHandsRequired(weapon) === 2,
    );
    const freeSlot = nextInventory.findIndex(
      (weapon, index) => weapon === null && (index >= 2 || !hasTwoHandWeapon),
    );
    if (freeSlot < 0) return false;
    nextInventory[freeSlot] = MOLOTOV;
    this.survivors.update((survivors) =>
      survivors.map((candidate) => candidate.id === survivorId
        ? {
            ...candidate,
            equipped: [nextInventory[0], nextInventory[1]],
            backpack: nextInventory.slice(2, 2 + this.backpackCapacity(candidate)),
          }
        : candidate),
    );
    this.discardPile.update((pile) => [...pile, bottle, gasoline]);
    this.addCombatLog(`${survivor.name} fabrica un Cóctel Molotov sin gastar acciones.`);
    const molotovInBackpack = freeSlot >= 2;
    const hasEquippedItems = nextInventory
      .slice(0, 2)
      .some((weapon) => weapon !== null);
    const openedReorganization = molotovInBackpack &&
      hasEquippedItems &&
      this.openFreeInventoryReorganization(survivorId);
    if (!openedReorganization) this.markLocalMutation();
    return true;
  }

  openFreeInventoryReorganization(survivorId: string): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (
      !survivor ||
      !this.isSurvivorAlive(survivor) ||
      survivorId !== this.activeSurvivorId() ||
      this.status() !== 'PLAYING' ||
      this.hasPendingInventoryReorganization() ||
      !this.canControlSurvivor(survivorId)
    ) return false;

    this.isFreeInventoryReorg.set(true);
    this.markLocalMutation();
    return true;
  }

  cancelFreeInventoryReorganization(): void {
    if (!this.isFreeInventoryReorg() || this.pendingFoundItem() !== null) return;
    this.isFreeInventoryReorg.set(false);
    this.markLocalMutation();
    this.advanceIfNoActionsRemain(this.activeSurvivorId());
  }

  moveSurvivor(survivorId: string, targetZoneId: string): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (
      !survivor ||
      this.isSurvivorInVehicle(survivorId) ||
      !this.canControlSurvivor(survivorId) ||
      this.pendingRemoteNoiseAmount() !== null ||
      this.pendingObjectiveChoice() !== null ||
      this.isSurvivorMovementBlocked(survivorId) ||
      this.isSurvivorActionBlocked(survivorId) ||
      survivor.forcedFirstActionSearch === true ||
      survivor.bloodlustAttackPending === true ||
      this.survivorNeedingLevelUp() !== null ||
      this.hasPendingInventoryReorganization() ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING'
    ) {
      return false;
    }

    const adjacentZones = this.boardService.getAdjacentValidZones(this.zones(), survivor);
    const isAdjacent = adjacentZones.some((zone) => zone.id === targetZoneId);
    const isSprint = !isAdjacent && this.isSprintDestination(targetZoneId, survivor);
    const isBatForm = !isAdjacent && !isSprint &&
      this.batFormDestinationZoneIds().includes(targetZoneId);
    const hitAndRunEligible = !this.boardService.areSameLogicalZone(
      survivor.zoneId,
      targetZoneId,
      this.zones(),
    ) && survivor.turnBonuses.hitAndRunMoveAvailable;
    const notUpTheStairsEligible = !this.boardService.areSameLogicalZone(
      survivor.zoneId,
      targetZoneId,
      this.zones(),
    ) &&
      this.notUpTheStairsDestinationZoneIds().includes(targetZoneId);
    if (!isAdjacent && !isSprint && !isBatForm &&
        !hitAndRunEligible && !notUpTheStairsEligible) return false;

    const withinRoom = this.boardService.areSameLogicalZone(
      survivor.zoneId,
      targetZoneId,
      this.zones(),
    );
    const usesSkillFreeMove = !withinRoom && this.hasAvailableFreeMove(survivor);
    const usesNotUpTheStairsMove = !usesSkillFreeMove && notUpTheStairsEligible;
    const usesHitAndRunMove = !usesSkillFreeMove &&
      !usesNotUpTheStairsMove &&
      hitAndRunEligible;
    const freeMove = usesSkillFreeMove || usesNotUpTheStairsMove || usesHitAndRunMove;
    const rawMoveCost = withinRoom || freeMove || isBatForm
      ? 0
      : isSprint
        ? 1
        : this.boardService.getMoveCost(
            this.zombies(),
            survivor.zoneId,
            this.zones(),
            this.hasSurvivorSkill(survivor, 'SLIPPERY'),
          );
    const bakedFreeAction = rawMoveCost > survivor.actionsLeft &&
      this.hasSurvivorSkill(survivor, 'TOTALLY_BAKED') &&
      !survivor.turnBonuses.totallyBakedFreeActionUsed &&
      rawMoveCost - 1 <= survivor.actionsLeft;
    const moveCost = Math.max(0, rawMoveCost - Number(bakedFreeAction));
    if (survivor.actionsLeft < moveCost) {
      this.addCombatLog(
        `Movimiento bloqueado: se necesitan ${moveCost} acciones y quedan ${survivor.actionsLeft}.`,
      );
      return false;
    }

    this.recordActionSnapshot(`mover a la zona ${targetZoneId.replace('z-', '')}`);
    this.survivors.update((survivors) =>
      survivors.map((candidate) =>
        candidate.id === survivorId
          ? {
              ...candidate,
              zoneId: targetZoneId,
              actionsLeft: candidate.actionsLeft - moveCost,
              isHidden: false,
              turnBonuses: {
                ...candidate.turnBonuses,
                freeMoveUsed: candidate.turnBonuses.freeMoveUsed || usesSkillFreeMove,
                sprintUsed: candidate.turnBonuses.sprintUsed || isSprint,
                batFormUsed: candidate.turnBonuses.batFormUsed || isBatForm,
                notUpTheStairsMoveUsed:
                  candidate.turnBonuses.notUpTheStairsMoveUsed || usesNotUpTheStairsMove,
                hitAndRunMoveAvailable:
                  candidate.turnBonuses.hitAndRunMoveAvailable && !usesHitAndRunMove,
                totallyBakedFreeActionUsed:
                  candidate.turnBonuses.totallyBakedFreeActionUsed || bakedFreeAction,
              },
            }
          : candidate,
      ),
    );

    this.evaluateVictory();

    const movementDescription = isBatForm
      ? `se transforma y se desplaza a la zona ${targetZoneId.replace('z-', '')} gratis`
      : usesNotUpTheStairsMove
        ? `escapa hacia la zona ${targetZoneId.replace('z-', '')} gratis`
      : usesHitAndRunMove
        ? `se retira a la zona ${targetZoneId.replace('z-', '')} gratis`
      : isSprint
      ? `esprinta a la zona ${targetZoneId.replace('z-', '')}${freeMove ? ' gratis' : ''}`
      : `se mueve a la zona ${targetZoneId.replace('z-', '')}${freeMove ? ' gratis' : ''}`;
    this.addCombatLog(`${survivor.name} ${movementDescription}.`);
    this.advanceIfNoActionsRemain(survivorId);
    return true;
  }

  canInteractObjective(): boolean {
    const survivor = this.activeSurvivor();
    const zones = this.zones();
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, zones),
    );
    return this.canControlSurvivor(survivor.id) &&
      this.isSurvivorAlive(survivor) &&
      this.pendingRemoteNoiseAmount() === null &&
      (survivor.actionsLeft > 0 || this.hasAvailableBakedFreeAction(survivor)) &&
      survivor.forcedFirstActionSearch !== true &&
      survivor.bloodlustAttackPending !== true &&
      this.pendingObjectiveChoice() === null &&
      this.survivorNeedingLevelUp() === null &&
      !this.hasPendingInventoryReorganization() &&
      this.targetingMode() === null &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      zones.some((zone) => logicalZoneIds.has(zone.id) && zone.hasObjective &&
        (zone.objectiveConfig?.isFixedStation !== true ||
          !this.collectedStationObjectiveZoneIds().includes(zone.id))) &&
      !this.zombies().some((zombie) => logicalZoneIds.has(zombie.zoneId));
  }

  interactObjective(): boolean {
    if (!this.canInteractObjective()) return false;
    const survivor = this.activeSurvivor();
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
    );
    const objectiveZone = this.zones().find(
      (zone) => logicalZoneIds.has(zone.id) && zone.hasObjective,
    );
    if (!objectiveZone) return false;

    const config = objectiveZone.objectiveConfig ?? {
      label: 'Objetivo',
      color: objectiveZone.objectiveColor ?? 'RED',
      xpReward: 0,
      countsTowardVictory: true,
    };
    const isFixedStation = config.isFixedStation === true;
    const stationAlreadyCollected = this.collectedStationObjectiveZoneIds()
      .includes(objectiveZone.id);
    if (isFixedStation && stationAlreadyCollected) return false;
    const color = config.color;
    const rewardWeapon = config.rewardWeaponId
      ? WEAPON_CATALOG.find((weapon) => weapon.id === config.rewardWeaponId)
      : undefined;
    if (config.rewardWeaponId && !rewardWeapon) {
      this.addCombatLog(`No se pudo entregar la recompensa configurada para ${config.label}.`);
      return false;
    }
    const wasUnlocked = color !== 'RED' && this.unlockedColors()[color];
    this.recordActionSnapshot('recoger un objetivo');
    if (isFixedStation) {
      this.collectedStationObjectiveZoneIds.update((ids) =>
        ids.includes(objectiveZone.id) ? ids : [...ids, objectiveZone.id],
      );
    } else {
      this.zones.update((zones) =>
        zones.map((zone) =>
          zone.id === objectiveZone.id ? { ...zone, hasObjective: false } : zone,
        ),
      );
    }
    this.survivors.update((survivors) =>
      survivors.map((candidate) =>
        candidate.id === survivor.id
          ? { ...candidate, ...this.actionStateAfterCost(candidate) }
          : candidate,
      ),
    );
    this.objectiveCollected.set(!this.zones().some((zone) =>
      zone.hasObjective && zone.objectiveConfig?.isFixedStation !== true,
    ));
    this.addCombatLog(
      `${config.label} (${this.tacticalColorName(color)}) recuperado por ${survivor.name}.`,
    );
    if (config.xpReward > 0) {
      this.addExperience(survivor.id, config.xpReward);
      this.addCombatLog(`${survivor.name} obtiene ${config.xpReward} XP.`);
    }
    if (rewardWeapon) this.grantObjectiveReward(survivor.id, rewardWeapon);
    this.queueRemoteNoiseTokens(config.remoteNoiseTokensToPlace);
    if (config.spawnsUniqueBossId) {
      this.spawnOrActivateUniqueBoss(
        config.spawnsUniqueBossId,
        config.spawnsUniqueBossName,
      );
    }
    if (config.choices) {
      this.pendingObjectiveChoice.set({
        survivorId: survivor.id,
        itemId: config.grantsKeyItemId,
        itemName: config.grantsKeyItemName,
        options: structuredClone(config.choices),
      });
    } else if (config.grantsKeyItemId) {
      this.grantMissionKeyItem(survivor.id, config.grantsKeyItemId, config.grantsKeyItemName);
    }
    if (color !== 'RED') {
      this.unlockedColors.update((unlocked) => ({ ...unlocked, [color]: true }));
      if (!wasUnlocked) this.logColorActivation(color);
    }
    this.evaluateAutomaticMissionNotes(objectiveZone.id);
    if (this.objectiveCollected()) {
      this.addCombatLog('Todos los objetivos recuperados.');
    } else {
      this.addCombatLog('Busca los objetivos restantes.');
    }
    this.evaluateVictory();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  resolveObjectiveChoice(optionIndex: number): boolean {
    const pending = this.pendingObjectiveChoice();
    const option = pending?.options[optionIndex];
    if (
      !pending ||
      !option ||
      pending.survivorId !== this.activeSurvivorId() ||
      !this.canControlSurvivor(pending.survivorId)
    ) return false;
    switch (option.actionType) {
      case 'KEEP_KEY_ITEM':
        if (pending.itemId) {
          this.grantMissionKeyItem(pending.survivorId, pending.itemId, pending.itemName);
        }
        break;
      case 'STUN_BOSS_3_TURNS':
        this.bossStunnedTurns.update((turns) => Math.max(turns, 3));
        this.addCombatLog('El jefe queda aturdido durante 3 fases de zombis.');
        break;
      case 'UNLOCK_EXIT':
        this.isExitUnlocked.set(true);
        this.addCombatLog('La salida ha sido desbloqueada.');
        break;
    }
    this.pendingObjectiveChoice.set(null);
    this.markLocalMutation();
    this.evaluateVictory();
    this.advanceIfNoActionsRemain(pending.survivorId);
    return true;
  }

  canActivateStation(zoneId: string): boolean {
    const survivor = this.activeSurvivor();
    const zoneIds = new Set(this.boardService.getLogicalZoneIds(zoneId, this.zones()));
    const station = this.zones().find((zone) =>
      zoneIds.has(zone.id) && zone.objectiveConfig?.isFixedStation === true,
    );
    return Boolean(
      station &&
      this.collectedStationObjectiveZoneIds().includes(station.id) &&
      station.objectiveConfig?.requiredKeyItemIdToActivate &&
      this.hasMissionKeyItem(survivor.id, station.objectiveConfig.requiredKeyItemIdToActivate) &&
      this.boardService.areSameLogicalZone(survivor.zoneId, station.id, this.zones()) &&
      this.activeStations()[station.id] !== true &&
      this.canControlSurvivor(survivor.id) &&
      this.isSurvivorAlive(survivor) &&
      !this.isSurvivorActionBlocked(survivor.id) &&
      (survivor.actionsLeft > 0 || this.hasAvailableBakedFreeAction(survivor)) &&
      survivor.forcedFirstActionSearch !== true &&
      survivor.bloodlustAttackPending !== true &&
      survivor.hasEndedTurn !== true &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      this.pendingObjectiveChoice() === null &&
      this.survivorNeedingLevelUp() === null &&
      !this.hasPendingInventoryReorganization()
    );
  }

  activeStationAtZone(zoneId: string): Zone | null {
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(zoneId, this.zones()),
    );
    return this.zones().find((zone) =>
      logicalZoneIds.has(zone.id) &&
      zone.objectiveConfig?.isFixedStation === true &&
      this.activeStations()[zone.id] === true,
    ) ?? null;
  }

  activateStation(zoneId: string): boolean {
    if (!this.canActivateStation(zoneId)) return false;
    const survivor = this.activeSurvivor();
    const station = this.zones().find((zone) =>
      this.boardService.areSameLogicalZone(zone.id, zoneId, this.zones()) &&
      zone.objectiveConfig?.isFixedStation === true,
    );
    if (!station || !this.spendAction(survivor.id, 'activar una estación')) return false;
    this.activeStations.update((stations) => ({ ...stations, [station.id]: true }));
    this.addCombatLog(`${survivor.name} activa la estación «${station.objectiveConfig?.label ?? 'Estación'}».`);
    this.evaluateStationZombieTriggers(station.id);
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  canPickUpDroppedKeyItem(itemId: string): boolean {
    const survivor = this.activeSurvivor();
    return this.activeDroppedKeyItems().some((item) => item.itemId === itemId) &&
      this.canControlSurvivor(survivor.id) &&
      this.isSurvivorAlive(survivor) &&
      !this.isSurvivorActionBlocked(survivor.id) &&
      (survivor.actionsLeft > 0 || this.hasAvailableBakedFreeAction(survivor)) &&
      survivor.forcedFirstActionSearch !== true &&
      survivor.bloodlustAttackPending !== true &&
      survivor.hasEndedTurn !== true &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      this.pendingObjectiveChoice() === null &&
      !this.hasPendingInventoryReorganization();
  }

  pickUpDroppedKeyItem(itemId: string): boolean {
    if (!this.canPickUpDroppedKeyItem(itemId)) return false;
    const survivor = this.activeSurvivor();
    const item = this.activeDroppedKeyItems().find((candidate) => candidate.itemId === itemId);
    if (!item || !this.spendAction(survivor.id, `recoger ${item.itemName}`)) return false;
    this.droppedKeyItems.update((items) => items.filter((candidate) => candidate !== item));
    this.grantMissionKeyItem(survivor.id, item.itemId, item.itemName);
    this.addCombatLog(`${survivor.name} recoge «${item.itemName}».`);
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  private grantMissionKeyItem(survivorId: string, itemId: string, itemName?: string): void {
    this.survivorKeyItems.update((items) => ({
      ...items,
      [survivorId]: [...new Set([...(items[survivorId] ?? []), itemId])],
    }));
    this.addCombatLog(
      `${this.survivors().find((survivor) => survivor.id === survivorId)?.name ?? 'El superviviente'} obtiene el objeto clave «${itemName ?? itemId}».`,
    );
  }

  private dropMissionKeyItems(survivor: Survivor): void {
    const items = this.survivorKeyItems()[survivor.id] ?? [];
    if (items.length === 0) return;
    const itemNames = new Map(
      this.zones().flatMap((zone) =>
        zone.objectiveConfig?.grantsKeyItemId
          ? [[zone.objectiveConfig.grantsKeyItemId, zone.objectiveConfig.grantsKeyItemName ?? zone.objectiveConfig.grantsKeyItemId] as const]
          : [],
      ),
    );
    this.droppedKeyItems.update((dropped) => [
      ...dropped,
      ...items.map((itemId) => ({
        itemId,
        itemName: itemNames.get(itemId) ?? itemId,
        zoneId: survivor.zoneId,
      })),
    ]);
    this.survivorKeyItems.update((keyItems) => ({ ...keyItems, [survivor.id]: [] }));
    this.addCombatLog(`${survivor.name} deja caer sus objetos clave.`);
  }

  evaluateStationZombieTriggers(zoneId?: string): void {
    const stationZones = this.zones().filter((zone) =>
      zone.objectiveConfig?.isFixedStation === true &&
      this.activeStations()[zone.id] === true &&
      (zoneId === undefined || this.boardService.areSameLogicalZone(zoneId, zone.id, this.zones())) &&
      this.zombies().some((zombie) =>
        this.boardService.areSameLogicalZone(zone.id, zombie.zoneId, this.zones()),
      ),
    );
    for (const station of stationZones) {
      const noteNumber = station.objectiveConfig?.triggersNoteNumberOnZombie;
      const note = this.notes().find((candidate) =>
        candidate.noteNumber === noteNumber &&
        candidate.triggerType === 'ON_STATION_WITH_ZOMBIE' &&
        candidate.isTriggered !== true,
      );
      if (note) this.triggerMissionNote(note.id, station.id);
    }
  }

  canActivateSwitch(): boolean {
    const survivor = this.activeSurvivor();
    const zones = this.zones();
    const zone = zones.find((candidate) => candidate.id === survivor.zoneId);
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, zones),
    );
    return this.canControlSurvivor(survivor.id) &&
      this.isSurvivorAlive(survivor) &&
      this.pendingRemoteNoiseAmount() === null &&
    (survivor.actionsLeft > 0 || this.hasAvailableBakedFreeAction(survivor)) &&
    survivor.forcedFirstActionSearch !== true &&
    survivor.bloodlustAttackPending !== true &&
      this.survivorNeedingLevelUp() === null &&
      !this.hasPendingInventoryReorganization() &&
      this.targetingMode() === null &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      zone?.switchColor !== undefined &&
      !this.zombies().some((zombie) => logicalZoneIds.has(zombie.zoneId));
  }

  activateSwitch(): boolean {
    if (!this.canActivateSwitch()) return false;
    const survivor = this.activeSurvivor();
    const zone = this.zones().find((candidate) => candidate.id === survivor.zoneId);
    const color = zone?.switchColor;
    if (!color) return false;

    if (!this.spendAction(
      survivor.id,
      `activar el interruptor ${this.tacticalColorName(color)}`,
    )) return false;
    const unlocked = !this.unlockedColors()[color];
    this.unlockedColors.update((colors) => ({ ...colors, [color]: unlocked }));
    this.addCombatLog(
      unlocked
        ? `Interruptor ${this.tacticalColorName(color)} activado: puertas y zonas de aparición ${this.tacticalColorName(color)} desbloqueadas.`
        : `Interruptor ${this.tacticalColorName(color)} desactivado: puertas cerradas y zonas de aparición ${this.tacticalColorName(color)} bloqueadas.`,
    );
    this.zones.update((zones) =>
      zones.map((candidate) =>
        candidate.id === zone.id ? { ...candidate, switchActivated: true } : candidate,
      ),
    );
    this.evaluateAutomaticMissionNotes(zone.id);
    this.evaluateVictory();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  openDoor(targetZoneId: string): string[] | null {
    const survivor = this.activeSurvivor();
    if (
      !survivor ||
      !this.isSurvivorAlive(survivor) ||
      this.pendingRemoteNoiseAmount() !== null ||
      this.pendingObjectiveChoice() !== null ||
      !this.canControlSurvivor(survivor.id) ||
      this.survivorNeedingLevelUp() !== null ||
      this.hasPendingInventoryReorganization() ||
      (survivor.actionsLeft < 1 && !this.hasAvailableBakedFreeAction(survivor)) ||
      survivor.forcedFirstActionSearch === true ||
      survivor.bloodlustAttackPending === true ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING'
    ) {
      return null;
    }

    const connection = this.boardService
      .getClosedDoorConnections(this.zones(), survivor)
      .find((candidate) => candidate.targetZoneId === targetZoneId);
    const hasDoorTool = survivor.equipped.some(
      (weapon) => weapon?.canOpenDoors === true,
    );

    if (!connection) return null;
    if (!this.boardService.isDoorColorUnlocked(connection.doorColor, this.unlockedColors())) {
      const color = connection.doorColor ?? 'RED';
      this.addCombatLog(
        `Puerta ${this.tacticalColorName(color)} bloqueada: activa un objetivo o un interruptor ${this.tacticalColorName(color)}.`,
      );
      return null;
    }
    if (!hasDoorTool) return null;

    const zonesBeforeOpening = this.zones();
    const openedZones = this.boardService.openDoor(
      zonesBeforeOpening,
      connection.sourceZoneId,
      targetZoneId,
      this.unlockedColors(),
    );
    if (openedZones === zonesBeforeOpening) return null;

    const sourceZone = zonesBeforeOpening.find((zone) => zone.id === survivor.zoneId);
    const targetZone = zonesBeforeOpening.find((zone) => zone.id === targetZoneId);
    const connectedRooms = targetZone?.type === 'BUILDING'
      ? this.boardService.getConnectedOpenRooms(targetZoneId, openedZones)
      : [];
    const roomsToProcess = Array.from(
      new Set(
        connectedRooms.flatMap((room) =>
          this.boardService
            .getLogicalZoneIds(room.id, openedZones)
            .filter((zoneId) => openedZones.some(
              (zone) => zone.id === zoneId && zone.type === 'BUILDING',
            )),
        ),
      ),
    ).map((zoneId) => openedZones.find((zone) => zone.id === zoneId))
      .filter((zone): zone is Zone => zone !== undefined);
    const revealedZoneIds = new Set(roomsToProcess.map((zone) => zone.id));

    if (sourceZone?.type === 'STREET' && targetZone?.type === 'BUILDING') {
      for (const zone of this.boardService.getEntireBuildingZones(targetZoneId, openedZones)) {
        revealedZoneIds.add(zone.id);
      }
    }

    this.recordActionSnapshot('abrir una puerta');
    this.zones.set(
      openedZones.map((zone) => ({
        ...zone,
        ...(revealedZoneIds.has(zone.id) ? { isRevealed: true } : {}),
        ...(zone.id === targetZoneId ? { noiseTokens: zone.noiseTokens + 1 } : {}),
      })),
    );

    this.survivors.update((survivors) =>
      survivors.map((candidate) =>
        candidate.id === survivor.id
          ? { ...candidate, ...this.actionStateAfterCost(candidate) }
          : candidate,
      ),
    );
    this.addCombatLog(`${survivor.name} abre una puerta y genera ruido.`);
    this.advanceIfNoActionsRemain(survivor.id);
    return roomsToProcess.map((zone) => zone.id);
  }

  openDoorForGameMaster(sourceZoneId: string, targetZoneId: string): string[] | null {
    const zonesBeforeOpening = this.zones();
    const source = zonesBeforeOpening.find((zone) => zone.id === sourceZoneId);
    const target = zonesBeforeOpening.find((zone) => zone.id === targetZoneId);
    const connection = source?.connections.find((candidate) =>
      candidate.targetZoneId === targetZoneId && candidate.hasDoor && !candidate.isDoorOpen,
    );
    if (!source || !target || !connection) return null;
    const openedZones = this.boardService.openDoor(
      zonesBeforeOpening,
      sourceZoneId,
      targetZoneId,
      this.unlockedColors(),
    );
    if (openedZones === zonesBeforeOpening) return null;

    const connectedRooms = target.type === 'BUILDING'
      ? this.boardService.getConnectedOpenRooms(targetZoneId, openedZones)
      : [];
    const roomsToReveal = new Set(connectedRooms.flatMap((room) =>
      this.boardService.getLogicalZoneIds(room.id, openedZones)
        .filter((zoneId) => openedZones.some((zone) =>
          zone.id === zoneId && zone.type === 'BUILDING',
        )),
    ));
    if (source.type === 'STREET' && target.type === 'BUILDING') {
      for (const zone of this.boardService.getEntireBuildingZones(targetZoneId, openedZones)) {
        roomsToReveal.add(zone.id);
      }
    }
    this.zones.set(openedZones.map((zone) =>
      roomsToReveal.has(zone.id) ? { ...zone, isRevealed: true } : zone,
    ));
    this.addCombatLog(`El Game Master abre una puerta hacia ${targetZoneId}.`);
    this.markLocalMutation();
    return Array.from(roomsToReveal);
  }

  spendAction(
    survivorId: string,
    actionDescription = 'realizar una acción',
    freeBonus: FreeAttackBonus | null = null,
  ): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    const bonusSkill: Partial<Record<FreeAttackBonus, SkillId>> = {
      freeCombatUsed: 'FREE_COMBAT_ACTION',
      freeMeleeUsed: 'FREE_MELEE_ACTION',
      freeRangedUsed: 'FREE_RANGED_ACTION',
    };
    const usesFreeAttack =
      freeBonus !== null &&
      actionDescription.startsWith('atacar con ') &&
      survivor !== undefined &&
      !this.isSurvivorActionBlocked(survivorId) &&
      (freeBonus === 'bloodlustAttackUsed'
        ? this.hasSurvivorSkill(survivor, 'BLOODLUST_MELEE') &&
          survivor.turnBonuses.bloodlustUsed &&
          !survivor.turnBonuses.bloodlustAttackUsed
        : survivor.unlockedSkills.some((skill) => skill.id === bonusSkill[freeBonus]) &&
          !survivor.turnBonuses[freeBonus]);
    const usesBakedFreeAction = freeBonus === null &&
      survivor !== undefined &&
      this.hasAvailableBakedFreeAction(survivor);
    if (
      !survivor ||
      !this.isSurvivorAlive(survivor) ||
      this.pendingRemoteNoiseAmount() !== null ||
      this.pendingObjectiveChoice() !== null ||
      !this.canControlSurvivor(survivorId) ||
      this.isSurvivorActionBlocked(survivorId) ||
      (survivor.forcedFirstActionSearch === true &&
        !actionDescription.toLocaleLowerCase().startsWith('buscar')) ||
      (survivor.bloodlustAttackPending === true &&
        !actionDescription.startsWith('atacar con ')) ||
      (!usesFreeAttack && !usesBakedFreeAction && survivor.actionsLeft < 1) ||
      this.survivorNeedingLevelUp() !== null ||
      this.hasPendingInventoryReorganization() ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING'
    ) {
      return false;
    }

    this.recordActionSnapshot(actionDescription);
    this.survivors.update((survivors) =>
      survivors.map((candidate) =>
        candidate.id === survivorId
          ? {
              ...candidate,
              isHidden: false,
              actionsLeft: usesFreeAttack || usesBakedFreeAction
                ? candidate.actionsLeft
                : candidate.actionsLeft - 1,
              turnBonuses: usesFreeAttack && freeBonus
                ? { ...candidate.turnBonuses, [freeBonus]: true }
                : usesBakedFreeAction
                  ? { ...candidate.turnBonuses, totallyBakedFreeActionUsed: true }
                  : candidate.turnBonuses,
            }
          : candidate,
      ),
    );
    return true;
  }

  canUseTacticalAction(): boolean {
    const survivor = this.activeSurvivor();
    return this.isSurvivorAlive(survivor) &&
      survivor.hasEndedTurn !== true &&
      this.canControlSurvivor(survivor.id) &&
      !this.isSurvivorActionBlocked(survivor.id) &&
      !survivor.forcedFirstActionSearch &&
      !survivor.bloodlustAttackPending &&
      (survivor.actionsLeft > 0 || this.hasAvailableBakedFreeAction(survivor)) &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      this.pendingDamage() === null &&
      this.targetingMode() === null &&
      !this.hasPendingInventoryReorganization() &&
      this.survivorNeedingLevelUp() === null;
  }

  canHideAndSeek(): boolean {
    const survivor = this.activeSurvivor();
    if (
      !this.hasSurvivorSkill(survivor, 'HIDE_AND_SEEK') ||
      survivor.isHidden === true ||
      !this.isCurrentPlayerTurn(survivor)
    ) return false;
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
    );
    const localZones = this.zones().filter((zone) => logicalZoneIds.has(zone.id));
    return this.zones().some(
      (zone) => zone.id === survivor.zoneId && zone.type === 'BUILDING',
    ) &&
      !this.zombies().some((zombie) => logicalZoneIds.has(zombie.zoneId)) &&
      localZones.every((zone) => zone.noiseTokens === 0);
  }

  hideAndSeek(): boolean {
    if (!this.canHideAndSeek()) return false;
    const survivor = this.activeSurvivor();
    this.recordActionSnapshot('esconderse');
    this.survivors.update((survivors) => survivors.map((candidate) =>
      candidate.id === survivor.id
        ? { ...candidate, isHidden: true, hasEndedTurn: true }
        : candidate,
    ));
    this.addCombatLog(`${survivor.name} se esconde y termina su turno.`);
    this.markSurvivorTurnEnded(survivor.id);
    return true;
  }

  smellMyFinger(zombieId: string): boolean {
    const survivor = this.activeSurvivor();
    const target = this.smellMyFingerTargets().find((zombie) => zombie.id === zombieId);
    if (!target || !this.canUseTacticalAction() ||
        !this.spendAction(survivor.id, 'aturdir una Abominación')) return false;
    this.zombies.update((zombies) => zombies.map((zombie) =>
      zombie.id === zombieId ? { ...zombie, stunnedTurnsRemaining: 1 } : zombie,
    ));
    this.survivors.update((survivors) => survivors.map((candidate) =>
      candidate.id === survivor.id
        ? { ...candidate, smellMyFingerUsedThisMatch: true }
        : candidate,
    ));
    this.addCombatLog(`${survivor.name} aturde a una Abominación hasta el final de la siguiente Fase de Zombis.`);
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  healWithMedic(targetId: string): boolean {
    const survivor = this.activeSurvivor();
    const target = this.medicTargets().find((candidate) => candidate.id === targetId);
    if (!target) return false;
    this.recordActionSnapshot('usar Médico');
    this.survivors.update((survivors) => survivors.map((candidate) => ({
      ...candidate,
      ...(candidate.id === targetId
        ? { hp: Math.min(candidate.maxHp, candidate.hp + 1) }
        : {}),
      ...(candidate.id === survivor.id
        ? { turnBonuses: { ...candidate.turnBonuses, medicUsed: true }, isHidden: false }
        : {}),
    })));
    this.addCombatLog(`${survivor.name} cura 1 PV a ${target.name} con Médico.`);
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  giveBornLeaderAction(targetId: string): boolean {
    const survivor = this.activeSurvivor();
    const target = this.bornLeaderTargets().find((candidate) => candidate.id === targetId);
    if (!target) return false;
    this.recordActionSnapshot('ceder una acción con Líder nato');
    this.survivors.update((survivors) => survivors.map((candidate) => ({
      ...candidate,
      ...(candidate.id === targetId ? { actionsLeft: candidate.actionsLeft + 1 } : {}),
      ...(candidate.id === survivor.id
        ? { turnBonuses: { ...candidate.turnBonuses, bornLeaderUsed: true }, isHidden: false }
        : {}),
    })));
    this.addCombatLog(`${survivor.name} concede una acción gratuita a ${target.name}.`);
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  giveGhostAction(targetId: string): boolean {
    const survivor = this.activeSurvivor();
    const target = this.ghostActionTargets().find((candidate) => candidate.id === targetId);
    if (!target) return false;
    this.recordActionSnapshot('otorgar acción como Fantasma');
    this.survivors.update((survivors) => survivors.map((candidate) => ({
      ...candidate,
      ...(candidate.id === targetId ? { actionsLeft: candidate.actionsLeft + 1 } : {}),
      ...(candidate.id === survivor.id
        ? { turnBonuses: { ...candidate.turnBonuses, ghostActionUsed: true } }
        : {}),
    })));
    this.addCombatLog(`${survivor.name} concede una acción gratuita a ${target.name} desde el más allá.`);
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  lifesaverMoveToZone(targetZoneId: string): boolean {
    const survivor = this.activeSurvivor();
    if (
      !this.lifesaverDestinationZoneIds().includes(targetZoneId) ||
      !this.isCurrentPlayerTurn(survivor)
    ) return false;
    const sourceZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
    );
    const movedSurvivorIds = new Set([
      survivor.id,
      ...this.survivors()
        .filter((candidate) =>
          candidate.id !== survivor.id &&
          candidate.hp > 0 &&
          !this.isSurvivorInVehicle(candidate.id) &&
          sourceZoneIds.has(candidate.zoneId),
        )
        .map((candidate) => candidate.id),
    ]);
    this.recordActionSnapshot('usar Socorrista');
    this.survivors.update((survivors) => survivors.map((candidate) => ({
      ...candidate,
      ...(movedSurvivorIds.has(candidate.id)
        ? { zoneId: targetZoneId, isHidden: false }
        : {}),
      ...(candidate.id === survivor.id
        ? { turnBonuses: { ...candidate.turnBonuses, lifesaverUsed: true } }
        : {}),
    })));
    this.addCombatLog(`${survivor.name} rescata a sus aliados y avanza gratis a ${targetZoneId}.`);
    this.evaluateVictory();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  grantHitAndRunMove(survivorId: string): void {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (!survivor || !this.hasSurvivorSkill(survivor, 'HIT_AND_RUN')) return;
    this.survivors.update((survivors) => survivors.map((candidate) =>
      candidate.id === survivorId
        ? {
            ...candidate,
            isHidden: false,
            turnBonuses: { ...candidate.turnBonuses, hitAndRunMoveAvailable: true },
          }
        : candidate,
    ));
    this.addCombatLog(`${survivor.name} obtiene un movimiento gratuito por Ataque y retirada.`);
  }

  canActivateTaunt(): boolean {
    return this.hasSurvivorSkill(this.activeSurvivor(), 'TAUNT') &&
      this.tauntDestinationZoneIds().length > 0 &&
      this.canUseTacticalAction();
  }

  canActivateFinalTwist(): boolean {
    const survivor = this.activeSurvivor();
    return this.hasSurvivorSkill(survivor, 'FINAL_TWIST') &&
      survivor.finalTwistUsedThisMatch !== true &&
      this.isSurvivorAlive(survivor) &&
      this.canControlSurvivor(survivor.id) &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      !survivor.forcedFirstActionSearch &&
      !this.hasPendingInventoryReorganization() &&
      this.pendingDamage() === null;
  }

  private isCurrentPlayerTurn(survivor: Survivor): boolean {
    return survivor.id === this.activeSurvivorId() &&
      this.isSurvivorAlive(survivor) &&
      survivor.hasEndedTurn !== true &&
      this.canControlSurvivor(survivor.id) &&
      !this.isSurvivorActionBlocked(survivor.id) &&
      survivor.forcedFirstActionSearch !== true &&
      survivor.bloodlustAttackPending !== true &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      this.pendingRemoteNoiseAmount() === null &&
      this.pendingObjectiveChoice() === null &&
      this.survivorNeedingLevelUp() === null &&
      !this.hasPendingInventoryReorganization() &&
      this.targetingMode() === null &&
      this.pendingDamage() === null;
  }

  activateFinalTwist(): boolean {
    if (!this.canActivateFinalTwist()) return false;
    const survivor = this.activeSurvivor();
    this.recordActionSnapshot('activar Giro Final');
    this.survivors.update((survivors) => survivors.map((candidate) =>
      candidate.id === survivor.id
        ? {
            ...candidate,
            finalTwistUsedThisMatch: true,
            finalTwistShieldActive: true,
            isHidden: false,
          }
        : candidate,
    ));
    this.addCombatLog(`${survivor.name} activa Giro Final y protege su zona durante la Fase de Zombis.`);
    this.markLocalMutation();
    return true;
  }

  shoveZombies(targetZoneId: string): boolean {
    const survivor = this.activeSurvivor();
    if (
      !this.shoveDestinationZoneIds().includes(targetZoneId) ||
      !this.canUseTacticalAction() ||
      !this.spendAction(survivor.id, 'empujar zombis')
    ) return false;
    const sourceZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
    );
    const movedZombieIds = new Set(
      this.zombies().filter((zombie) => sourceZoneIds.has(zombie.zoneId))
        .map((zombie) => zombie.id),
    );
    if (movedZombieIds.size === 0) return false;
    this.zombies.update((zombies) => zombies.map((zombie) =>
      movedZombieIds.has(zombie.id) ? { ...zombie, zoneId: targetZoneId } : zombie,
    ));
    this.addCombatLog(`${survivor.name} empuja ${movedZombieIds.size} zombi(s) a ${targetZoneId}.`);
    this.markLocalMutation();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  tauntZombies(): boolean {
    const survivor = this.activeSurvivor();
    if (
      !this.canActivateTaunt() ||
      !this.spendAction(survivor.id, 'provocar a los zombis')
    ) return false;
    const visibleZoneIds = new Set(
      this.boardService.getAdjacentValidZones(this.zones(), survivor)
        .filter((zone) =>
          !this.boardService.areSameLogicalZone(survivor.zoneId, zone.id, this.zones()) &&
          this.boardService.hasLineOfSight(this.zones(), survivor.zoneId, zone.id),
        )
        .flatMap((zone) => this.boardService.getLogicalZoneIds(zone.id, this.zones())),
    );
    let attracted = 0;
    this.zombies.update((zombies) => zombies.map((zombie) => {
      if (!visibleZoneIds.has(zombie.zoneId)) return zombie;
      attracted += 1;
      return { ...zombie, zoneId: survivor.zoneId };
    }));
    this.addCombatLog(`${survivor.name} provoca a los zombis: ${attracted} acuden a su zona.`);
    this.markLocalMutation();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  chargeToZone(targetZoneId: string): boolean {
    const survivor = this.activeSurvivor();
    if (
      !this.chargeDestinationZoneIds().includes(targetZoneId) ||
      !this.canUseSpecialMovement(survivor)
    ) return false;
    this.recordActionSnapshot('Acometida');
    this.survivors.update((survivors) => survivors.map((candidate) =>
      candidate.id === survivor.id
        ? {
            ...candidate,
            zoneId: targetZoneId,
            isHidden: false,
            turnBonuses: { ...candidate.turnBonuses, chargeUsed: true },
          }
        : candidate,
    ));
    this.addCombatLog(`${survivor.name} acomete gratis hacia ${targetZoneId}.`);
    this.evaluateVictory();
    this.markLocalMutation();
    return true;
  }

  bloodlustMoveToZone(targetZoneId: string): boolean {
    const survivor = this.activeSurvivor();
    if (
      !this.bloodlustDestinationZoneIds().includes(targetZoneId) ||
      !this.canUseSpecialMovement(survivor)
    ) return false;
    this.recordActionSnapshot('activar Sed de Sangre');
    this.survivors.update((survivors) => survivors.map((candidate) =>
      candidate.id === survivor.id
        ? {
            ...candidate,
            zoneId: targetZoneId,
            isHidden: false,
            bloodlustAttackPending: true,
            turnBonuses: { ...candidate.turnBonuses, bloodlustUsed: true },
          }
        : candidate,
    ));
    this.addCombatLog(`${survivor.name} se lanza hacia los zombis y debe realizar un ataque cuerpo a cuerpo gratuito.`);
    this.evaluateVictory();
    this.markLocalMutation();
    return true;
  }

  finishBloodlustAttack(survivorId: string): void {
    this.survivors.update((survivors) => survivors.map((survivor) =>
      survivor.id === survivorId ? { ...survivor, bloodlustAttackPending: false } : survivor,
    ));
  }

  private canUseSpecialMovement(survivor: Survivor): boolean {
    return this.isSurvivorAlive(survivor) &&
      survivor.hasEndedTurn !== true &&
      this.canControlSurvivor(survivor.id) &&
      !this.isSurvivorActionBlocked(survivor.id) &&
      !this.isSurvivorMovementBlocked(survivor.id) &&
      !this.isSurvivorInVehicle(survivor.id) &&
      !survivor.forcedFirstActionSearch &&
      !survivor.bloodlustAttackPending &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      this.pendingDamage() === null &&
      this.targetingMode() === null &&
      !this.hasPendingInventoryReorganization() &&
      this.survivorNeedingLevelUp() === null;
  }

  beginNoiseShift(sourceZoneId: string): void {
    const survivor = this.activeSurvivor();
    if (
      !this.hasSurvivorSkill(survivor, 'NOISE_MASTER') ||
      survivor.turnBonuses.freeNoiseShiftUsed ||
      !this.zones().some((zone) => zone.id === sourceZoneId && zone.noiseTokens > 0) ||
      survivor.forcedFirstActionSearch === true ||
      !this.canControlSurvivor(survivor.id) ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING'
    ) return;
    this.noiseShiftSourceZoneId.set(sourceZoneId);
  }

  noiseShiftDestinationZoneIds(): string[] {
    const sourceZoneId = this.noiseShiftSourceZoneId();
    if (!sourceZoneId) return [];
    const source = this.zones().find((zone) => zone.id === sourceZoneId);
    return source
      ? this.boardService.getAdjacentValidZones(this.zones(), {
          ...this.activeSurvivor(),
          zoneId: sourceZoneId,
        })
          .filter((zone) =>
            !this.boardService.areSameLogicalZone(sourceZoneId, zone.id, this.zones()),
          )
          .map((zone) => zone.id)
      : [];
  }

  shiftNoiseToken(targetZoneId: string): boolean {
    const survivor = this.activeSurvivor();
    const sourceZoneId = this.noiseShiftSourceZoneId();
    const destinations = this.noiseShiftDestinationZoneIds();
    const source = this.zones().find((zone) =>
      zone.id === sourceZoneId && zone.noiseTokens > 0,
    );
    if (
      !sourceZoneId ||
      !source ||
      !destinations.includes(targetZoneId) ||
      !this.hasSurvivorSkill(survivor, 'NOISE_MASTER') ||
      survivor.turnBonuses.freeNoiseShiftUsed ||
      !this.canControlSurvivor(survivor.id) ||
      survivor.forcedFirstActionSearch === true ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING'
    ) return false;
    this.recordActionSnapshot('desplazar una ficha de ruido');
    this.zones.update((zones) => zones.map((zone) =>
      zone.id === sourceZoneId
        ? { ...zone, noiseTokens: zone.noiseTokens - 1 }
        : zone.id === targetZoneId
          ? { ...zone, noiseTokens: zone.noiseTokens + 1 }
          : zone,
    ));
    this.survivors.update((survivors) => survivors.map((candidate) =>
      candidate.id === survivor.id
        ? {
            ...candidate,
            isHidden: false,
            turnBonuses: { ...candidate.turnBonuses, freeNoiseShiftUsed: true },
          }
        : candidate,
    ));
    this.noiseShiftSourceZoneId.set(null);
    this.addCombatLog(`${survivor.name} desplaza una ficha de ruido a ${targetZoneId}.`);
    this.markLocalMutation();
    return true;
  }

  canMakeNoise(): boolean {
    const survivor = this.activeSurvivor();
    return this.isSurvivorAlive(survivor) &&
      !survivor.forcedFirstActionSearch &&
      !survivor.bloodlustAttackPending &&
      this.canControlSurvivor(survivor.id) &&
      (survivor.actionsLeft > 0 ||
        (survivor.freeNoiseActionsLeft ?? 0) > 0 ||
        this.hasAvailableBakedFreeAction(survivor)) &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING';
  }

  makeNoise(): boolean {
    const survivor = this.activeSurvivor();
    const freeNoise = this.hasSurvivorSkill(survivor, 'NOISE_MASTER') &&
      (survivor.freeNoiseActionsLeft ?? 0) > 0;
    if (
      !survivor ||
      !this.isSurvivorAlive(survivor) ||
      survivor.forcedFirstActionSearch === true ||
      survivor.bloodlustAttackPending === true ||
      !this.canControlSurvivor(survivor.id) ||
      this.survivorNeedingLevelUp() !== null ||
      this.hasPendingInventoryReorganization() ||
      (!freeNoise && survivor.actionsLeft < 1 &&
        !this.hasAvailableBakedFreeAction(survivor)) ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING'
    ) {
      return false;
    }

    if (freeNoise) this.recordActionSnapshot('hacer ruido gratuito');
    else if (!this.spendAction(survivor.id, 'hacer ruido')) return false;
    this.zones.update((zones) =>
      zones.map((zone) =>
        zone.id === survivor.zoneId
          ? { ...zone, noiseTokens: zone.noiseTokens + 1 }
          : zone,
      ),
    );
    this.survivors.update((survivors) =>
      survivors.map((candidate) =>
        candidate.id === survivor.id
          ? {
              ...candidate,
              isHidden: false,
              ...(freeNoise
                ? { freeNoiseActionsLeft: Math.max(0, (candidate.freeNoiseActionsLeft ?? 0) - 1) }
                : {}),
            }
          : candidate,
      ),
    );
    this.addCombatLog(`${survivor.name} hace ruido en su zona.`);
    this.markLocalMutation();
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  search(vehicleId?: string): void {
    const survivor = this.activeSurvivor();
    const freeSearch = this.hasAvailableFreeSearch(survivor);
    const freeBakedAction = !freeSearch && this.hasAvailableBakedFreeAction(survivor);
    if (!this.canSearchActiveSurvivor()) return;
    const vehicle = vehicleId
      ? this.vehicles().find((candidate) => candidate.id === vehicleId)
      : this.vehiclesInLogicalZone(survivor.zoneId).find((candidate) =>
        this.canSearchVehicle(candidate.id),
      );
    if (vehicleId && (!vehicle || !this.canSearchVehicle(vehicleId))) return;
    if (vehicle?.type === 'PIMP_MOBILE') {
      const reward = PIMP_WEAPONS[Math.floor(Math.random() * PIMP_WEAPONS.length)];
      if (!reward) return;
      this.recordActionSnapshot('buscar en un Deportivo Macarra');
      this.vehicles.update((vehicles) => vehicles.map((candidate) =>
        candidate.id === vehicle.id ? { ...candidate, hasBeenSearched: true } : candidate,
      ));
      this.survivors.update((survivors) => survivors.map((candidate) =>
        candidate.id === survivor.id
          ? {
              ...candidate,
              actionsLeft: freeSearch || freeBakedAction
                ? candidate.actionsLeft
                : candidate.actionsLeft - 1,
              hasSearchedThisTurn: true,
              forcedFirstActionSearch: false,
              turnBonuses: {
                ...candidate.turnBonuses,
                freeSearchUsed: candidate.turnBonuses.freeSearchUsed || freeSearch,
                totallyBakedFreeActionUsed:
                  candidate.turnBonuses.totallyBakedFreeActionUsed || freeBakedAction,
              },
            }
          : candidate,
      ));
      this.grantObjectiveReward(survivor.id, reward);
      this.addCombatLog(`${survivor.name} busca en el Deportivo Macarra y encuentra ${reward.name}.`);
      this.advanceIfNoActionsRemain(survivor.id);
      return;
    }

    let remainingDeck = [...this.equipmentDeck()];
    let remainingDiscard = [...this.discardPile()];
    const hasFlashlight = [...survivor.equipped, ...survivor.backpack].some(
      (item) => item?.utilityEffect === 'EXTRA_SEARCH_CARD',
    );
    const cardsToDraw = hasFlashlight ? 2 : 1;
    const foundWeapons: Weapon[] = [];

    for (let draw = 0; draw < cardsToDraw; draw += 1) {
      if (remainingDeck.length === 0 && remainingDiscard.length > 0) {
        const recyclableCards = remainingDiscard.filter((weapon) =>
          standardWeaponIds.has(weapon.id),
        );
        remainingDiscard = remainingDiscard.filter((weapon) =>
          !standardWeaponIds.has(weapon.id),
        );
        remainingDeck = shuffleWeapons(recyclableCards);
      }
      if (remainingDeck.length === 0) break;
      const cardIndex = Math.floor(Math.random() * remainingDeck.length);
      foundWeapons.push(remainingDeck[cardIndex]);
      remainingDeck.splice(cardIndex, 1);
    }

    this.recordActionSnapshot('buscar equipo');
    this.equipmentDeck.set(remainingDeck);
    this.discardPile.set(remainingDiscard);
    this.survivors.update((survivors) =>
      survivors.map((candidate) =>
        candidate.id === survivor.id
          ? {
              ...candidate,
              actionsLeft: freeSearch || freeBakedAction
                ? candidate.actionsLeft
                : candidate.actionsLeft - 1,
              hasSearchedThisTurn: true,
              forcedFirstActionSearch: false,
              turnBonuses: {
                ...candidate.turnBonuses,
                freeSearchUsed: candidate.turnBonuses.freeSearchUsed || freeSearch,
                totallyBakedFreeActionUsed:
                  candidate.turnBonuses.totallyBakedFreeActionUsed || freeBakedAction,
              },
            }
          : candidate,
      ),
    );

    if (foundWeapons.length === 0) {
      this.addCombatLog(`${survivor.name} busca, pero el mazo está agotado.`);
      this.advanceIfNoActionsRemain(survivor.id);
      return;
    }

    const hasEquippedTwoHandWeapon = survivor.equipped.some(
      (weapon) => weaponHandsRequired(weapon) === 2,
    );
    const foundTwoHandWeapon = foundWeapons.some(
      (weapon) => weaponHandsRequired(weapon) === 2,
    );
    const availableSlots = [
      ...(!hasEquippedTwoHandWeapon && !foundTwoHandWeapon
        ? survivor.equipped.flatMap((weapon, index) => weapon === null ? [{ area: 'hand' as const, index }] : [])
        : []),
      ...survivor.backpack.flatMap((weapon, index) => weapon === null ? [{ area: 'backpack' as const, index }] : []),
    ];
    const canKeepAllCards = foundWeapons.length <= availableSlots.length;
    if (canKeepAllCards) {
      this.survivors.update((survivors) =>
        survivors.map((candidate) => {
          if (candidate.id !== survivor.id) return candidate;
          const equipped: [Weapon | null, Weapon | null] = [...candidate.equipped];
          const backpack = [...candidate.backpack];
          foundWeapons.forEach((weapon, index) => {
            const slot = availableSlots[index];
            if (slot.area === 'hand') equipped[slot.index] = weapon;
            else backpack[slot.index] = weapon;
          });
          return { ...candidate, equipped, backpack };
        }),
      );
    } else {
      this.pendingFoundItem.set(foundWeapons[0]);
      this.pendingFoundChoices.set(foundWeapons);
    }

    this.isFreeInventoryReorg.set(true);
    const foundText = foundWeapons.map((weapon) => weapon.name).join(' y ');
    this.addCombatLog(
      `${survivor.name} busca${freeSearch ? ' sin gastar acción' : ''} y encuentra ${foundText}${canKeepAllCards ? '.' : '; elige qué carta conservar.'}`,
    );
  }

  canOpenSearchChest(): boolean {
    const survivor = this.activeSurvivor();
    return this.canControlSurvivor(survivor.id) &&
      this.isSurvivorAlive(survivor) &&
      (survivor.actionsLeft > 0 || this.hasAvailableBakedFreeAction(survivor)) &&
      survivor.forcedFirstActionSearch !== true &&
      survivor.bloodlustAttackPending !== true &&
      survivor.hasEndedTurn !== true &&
      this.survivorNeedingLevelUp() === null &&
      !this.hasPendingInventoryReorganization() &&
      this.targetingMode() === null &&
      this.phase() === 'PLAYERS' &&
      this.status() === 'PLAYING' &&
      this.activeLogicalZoneHasClosedSearchChest() &&
      !this.hasZombiesInLogicalZone(survivor);
  }

  openSearchChest(): boolean {
    if (!this.canOpenSearchChest()) return false;
    const survivor = this.activeSurvivor();
    const logicalZoneIds = new Set(
      this.boardService.getLogicalZoneIds(survivor.zoneId, this.zones()),
    );
    const chestZone = this.zones().find((zone) =>
      logicalZoneIds.has(zone.id) &&
      zone.hasSearchChest === true &&
      zone.isChestSearched !== true,
    );
    if (!chestZone) return false;

    const chestRewards = PIMP_WEAPONS;
    if (chestRewards.length === 0) {
      this.addCombatLog('No hay armas especiales disponibles.');
      return false;
    }

    const reward = chestRewards[Math.floor(Math.random() * chestRewards.length)];
    this.recordActionSnapshot('abrir una Caja de Arma Macarra');
    this.zones.update((zones) =>
      zones.map((zone) =>
        zone.id === chestZone.id ? { ...zone, isChestSearched: true } : zone,
      ),
    );
    this.survivors.update((survivors) =>
      survivors.map((candidate) =>
        candidate.id === survivor.id
          ? { ...candidate, ...this.actionStateAfterCost(candidate) }
          : candidate,
      ),
    );
    this.grantObjectiveReward(survivor.id, reward);
    this.addCombatLog(`${survivor.name} abre el cofre: ${reward.name}.`);
    this.advanceIfNoActionsRemain(survivor.id);
    return true;
  }

  chooseLevelUpSkill(survivorId: string, skillId: SkillId): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    const tier = survivor?.pendingLevelUpTier;
    const selectedSkill = tier
      ? survivor.skillTree[tier].find((skill) => skill.id === skillId)
      : undefined;
    if (!survivor || !this.canControlSurvivor(survivorId) || !tier || !selectedSkill) return false;

    const pendingLevelUpTier =
      tier === 'ORANGE' && survivor.xp >= 43
        ? 'RED'
        : null;
    const gainsAction = selectedSkill.id === 'PLUS_ONE_ACTION';
    this.survivors.update((survivors) =>
      survivors.map((candidate) =>
        candidate.id === survivorId
          ? {
              ...candidate,
              unlockedSkills: [...candidate.unlockedSkills, selectedSkill],
              maxActions: candidate.isGhost === true
                ? 3
                : candidate.maxActions + Number(gainsAction),
              actionsLeft: Math.min(
                candidate.isGhost === true ? 3 : candidate.maxActions + Number(gainsAction),
                candidate.actionsLeft + Number(gainsAction),
              ),
              pendingLevelUpTier,
            }
          : candidate,
      ),
    );
    this.addCombatLog(`${survivor.name} desbloquea ${selectedSkill.name}.`);
    this.markLocalMutation();
    this.advanceIfNoActionsRemain(survivorId);
    return true;
  }

  addExperience(survivorId: string, amount: number): void {
    if (amount <= 0) return;
    this.survivors.update((survivors) =>
      survivors.map((survivor) => {
        if (survivor.id !== survivorId) return survivor;

        const xp = survivor.xp + amount;
        const unlockedSkills = [...survivor.unlockedSkills];
        const reachedYellow =
          xp >= 7 && !unlockedSkills.some((unlocked) => unlocked.tier === 'YELLOW');
        if (reachedYellow) unlockedSkills.push(...survivor.skillTree.YELLOW);
        const maxActions = survivor.isGhost === true
          ? 3
          : calculateMaxActions(xp, unlockedSkills);
        const pendingLevelUpTier =
          survivor.pendingLevelUpTier ??
          (xp >= 19 && !unlockedSkills.some((unlocked) => unlocked.tier === 'ORANGE')
            ? 'ORANGE'
            : xp >= 43 && !unlockedSkills.some((unlocked) => unlocked.tier === 'RED')
              ? 'RED'
              : null);

        return {
          ...survivor,
          xp,
          stats: { ...survivor.stats, xpEarned: survivor.stats.xpEarned + amount },
          unlockedSkills,
          maxActions,
          pendingLevelUpTier,
          actionsLeft: reachedYellow
            ? Math.min(maxActions, survivor.actionsLeft + 1)
            : survivor.actionsLeft,
        };
      }),
    );
  }

  recordZombieKill(survivorId: string, type: ZombieType): void {
    const counterByType: Record<
      ZombieType,
      'walkersKilled' | 'runnersKilled' | 'fattiesKilled' | 'abominationsKilled'
    > = {
      WALKER: 'walkersKilled',
      RUNNER: 'runnersKilled',
      FATTY: 'fattiesKilled',
      ABOMINATION: 'abominationsKilled',
    };
    const counter = counterByType[type];
    this.survivors.update((survivors) =>
      survivors.map((survivor) =>
        survivor.id === survivorId
          ? {
              ...survivor,
              stats: {
                ...survivor.stats,
                zombiesKilled: survivor.stats.zombiesKilled + 1,
                [counter]: survivor.stats[counter] + 1,
              },
            }
          : survivor,
      ),
    );
  }

  commitTrade(
    survivorId: string,
    partnerId: string,
    survivorSlots: (Weapon | null)[],
    partnerSlots: (Weapon | null)[],
  ): boolean {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    const partner = this.survivors().find((candidate) => candidate.id === partnerId);
    if (
      !survivor ||
      !partner ||
      survivorId === partnerId ||
      survivor.hp <= 0 ||
      partner.hp <= 0 ||
      !this.canControlSurvivor(survivorId) ||
      survivorId !== this.activeSurvivorId() ||
      !this.boardService.areSameLogicalZone(
        survivor.zoneId,
        partner.zoneId,
        this.zones(),
      ) ||
      survivorSlots.length !== 2 + this.backpackCapacity(survivor) ||
      partnerSlots.length !== 2 + this.backpackCapacity(partner) ||
      (survivor.actionsLeft < 1 && !this.hasAvailableBakedFreeAction(survivor)) ||
      survivor.forcedFirstActionSearch === true ||
      survivor.bloodlustAttackPending === true ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING' ||
      this.survivorNeedingLevelUp() !== null ||
      this.hasPendingInventoryReorganization()
    ) {
      return false;
    }

    const inventoryIds = (weapons: (Weapon | null)[]) =>
      weapons
        .filter((weapon): weapon is Weapon => weapon !== null)
        .map((weapon) => weapon.id)
        .sort();
    const originalIds = inventoryIds([
      ...survivor.equipped,
      ...survivor.backpack,
      ...partner.equipped,
      ...partner.backpack,
    ]);
    const updatedIds = inventoryIds([...survivorSlots, ...partnerSlots]);
    if (
      originalIds.length !== updatedIds.length ||
      originalIds.some((id, index) => id !== updatedIds[index])
    ) {
      return false;
    }

    const normalizedSurvivor = normalizeHandInventory(
      [survivorSlots[0], survivorSlots[1]],
      survivorSlots.slice(2),
    );
    const normalizedPartner = normalizeHandInventory(
      [partnerSlots[0], partnerSlots[1]],
      partnerSlots.slice(2),
    );
    if (!normalizedSurvivor || !normalizedPartner) return false;

    this.recordActionSnapshot('intercambiar objetos');
    this.survivors.update((survivors) =>
      survivors.map((candidate) => {
        if (candidate.id === survivorId) {
          return {
            ...candidate,
            equipped: normalizedSurvivor.equipped,
            backpack: normalizedSurvivor.backpack,
            ...this.actionStateAfterCost(candidate),
          };
        }
        if (candidate.id === partnerId) {
          return {
            ...candidate,
            equipped: normalizedPartner.equipped,
            backpack: normalizedPartner.backpack,
          };
        }
        return candidate;
      }),
    );
    this.addCombatLog(`${survivor.name} intercambia objetos con ${partner.name}.`);
    this.advanceIfNoActionsRemain(survivorId);
    return true;
  }

  beginZombiePhase(): boolean {
    if (
      this.pendingObjectiveChoice() !== null ||
      this.pendingRemoteNoiseAmount() !== null ||
      this.survivorNeedingLevelUp() ||
      this.hasPendingInventoryReorganization() ||
      this.pendingDamage() !== null ||
      !this.allSurvivorsFinished() ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING'
    ) return false;
    this.evaluateVictory();
    if (this.status() !== 'PLAYING') return false;
    this.cancelTargeting();
    this.actionHistory.set([]);
    this.phase.set('ZOMBIES');
    this.evaluateStationZombieTriggers();
    this.markLocalMutation();
    return true;
  }

  undoLastAction(): boolean {
    const history = this.actionHistory();
    const snapshot = history.at(-1);
    if (
      !snapshot ||
      this.phase() !== 'PLAYERS' ||
      !this.canControlActiveSurvivor() ||
      !this.canControlSurvivor(snapshot.activeSurvivorId)
    ) return false;

    this.actionHistory.set(history.slice(0, -1));
    this.survivors.set(structuredClone(snapshot.survivors));
    this.vehicles.set(structuredClone(snapshot.vehicles ?? []));
    this.zombies.set(normalizeZombieIds(structuredClone(snapshot.zombies)));
    this.zones.set(
      normalizeZoneDiscovery(
        structuredClone(snapshot.zones),
        snapshot.survivors,
      ),
    );
    this.equipmentDeck.set(structuredClone(snapshot.equipmentDeck));
    this.discardPile.set(structuredClone(snapshot.discardPile ?? []));
    this.combatLog.set(structuredClone(snapshot.combatLogEntries));
    this.zombieStock.set(structuredClone(snapshot.zombieStock));
    this.objectiveCollected.set(snapshot.objectiveCollected);
    this.unlockedColors.set(structuredClone(snapshot.unlockedColors));
    this.isExitUnlocked.set(snapshot.isExitUnlocked);
    this.notes.set(structuredClone(snapshot.notes));
    this.activeNoteModal.set(structuredClone(snapshot.activeNoteModal));
    this.pendingNoteModals.set(structuredClone(snapshot.pendingNoteModals ?? []));
    this.activeTraps.set(structuredClone(snapshot.activeTraps ?? []));
    this.survivorKeyItems.set(structuredClone(snapshot.survivorKeyItems));
    this.droppedKeyItems.set(structuredClone(snapshot.droppedKeyItems));
    this.activeStations.set(structuredClone(snapshot.activeStations));
    this.collectedStationObjectiveZoneIds.set(
      structuredClone(snapshot.collectedStationObjectiveZoneIds),
    );
    this.bossStunnedTurns.set(snapshot.bossStunnedTurns);
    this.countdownTurnRemaining.set(snapshot.countdownTurnRemaining);
    this.pendingObjectiveChoice.set(structuredClone(snapshot.pendingObjectiveChoice));
    this.pendingRemoteNoiseAmount.set(snapshot.pendingRemoteNoiseAmount);
    this.missionMeta.set(structuredClone(snapshot.missionMeta));
    this.status.set(
      this.restoreOutcome(snapshot.status, this.survivors(), snapshot.defeatReason),
    );
    this.activeSurvivorId.set(snapshot.activeSurvivorId);
    this.turnOrder.set(this.normalizedTurnOrder(snapshot.turnOrder ?? []));
    this.pendingFoundItem.set(structuredClone(snapshot.pendingFoundItem));
    this.pendingFoundChoices.set(structuredClone(snapshot.pendingFoundChoices ?? []));
    this.mission.update((mission) => mission
      ? { ...mission, boardBackgroundImage: snapshot.boardBackgroundImage }
      : mission);
    this.isFreeInventoryReorg.set(false);
    this.cancelTargeting();
    this.addCombatLog(`Acción deshecha: ${snapshot.actionDescription}.`);
    this.markLocalMutation();
    return true;
  }

  moveZombie(zombieId: string, targetZoneId: string): void {
    this.zombies.update((zombies) => {
      const index = zombies.findIndex((zombie) => zombie.id === zombieId);
      if (index < 0) return zombies;
      return zombies.map((zombie, zombieIndex) =>
        zombieIndex === index ? { ...zombie, zoneId: targetZoneId } : zombie,
      );
    });
    this.evaluateStationZombieTriggers(targetZoneId);
  }

  updateZombieHp(zombieId: string, zoneId: string, hp: number): boolean {
    let updated = false;
    this.zombies.update((zombies) => {
      const index = zombies.findIndex(
        (zombie) => zombie.id === zombieId && zombie.zoneId === zoneId,
      );
      if (index < 0) return zombies;
      updated = true;
      return zombies.map((zombie, zombieIndex) =>
        zombieIndex === index ? { ...zombie, hp } : zombie,
      );
    });
    return updated;
  }

  removeZombie(zombieId: string, zoneId: string): Zombie | null {
    const removed = this.zombies().find(
      (zombie) => zombie.id === zombieId && zombie.zoneId === zoneId,
    );
    if (!removed) return null;
    this.zombies.update((zombies) =>
      zombies.filter((zombie) => zombie.id !== zombieId || zombie.zoneId !== zoneId),
    );
    if (removed.isGameMaster === true && this.notes().some((note) =>
      note.isTriggered === true && note.effects.includes('WIN_ON_GAME_MASTER_KILLED'),
    )) {
      this.status.set('VICTORY');
      this.addCombatLog('¡Victoria! El Game Master ha sido derrotado.');
    }
    if (removed.linkedTrapId) {
      this.activeTraps.update((traps) => traps.map((trap) =>
        trap.id === removed.linkedTrapId ? { ...trap, isSolved: true } : trap,
      ));
      this.addCombatLog('El Gordo vinculado cae: la trampa queda resuelta.');
    }
    return removed;
  }

  damageSurvivor(
    survivorId: string,
    damage = 1,
    cause = 'daño recibido durante la partida',
  ): void {
    const target = this.survivors().find((survivor) => survivor.id === survivorId);
    if (!target || target.hp <= 0 || target.isGhost === true) return;
    const toughPreventsWound = this.phase() === 'ZOMBIES' &&
      damage > 0 &&
      this.hasSurvivorSkill(target, 'TOUGH') &&
      target.toughWoundPreventedThisPhase !== true;
    const effectiveDamage = Math.max(0, damage - Number(toughPreventsWound));
    let updatedTarget: Survivor = {
      ...target,
      hp: Math.max(0, target.hp - effectiveDamage),
      toughWoundPreventedThisPhase:
        target.toughWoundPreventedThisPhase || toughPreventsWound,
      stats: {
        ...target.stats,
        damageTaken: target.stats.damageTaken +
          Math.min(target.hp, effectiveDamage),
      },
    };

    if (
      updatedTarget.hp <= 0 &&
      this.hasSurvivorSkill(target, 'NOT_UP_THE_STAIRS') &&
      target.notUpTheStairsSaveUsed !== true
    ) {
      const adjacentZones = this.boardService.getAdjacentValidZones(this.zones(), target);
      const saferZone = adjacentZones.find((zone) =>
        !this.hasZombiesInLogicalZone({ ...target, zoneId: zone.id }),
      ) ?? adjacentZones[0];
      updatedTarget = {
        ...updatedTarget,
        hp: 1,
        isHidden: false,
        notUpTheStairsSaveUsed: true,
        ...(saferZone ? { zoneId: saferZone.id } : {}),
      };
      this.addCombatLog(
        `${target.name} evita la muerte con ¡Por las escaleras no! y se desplaza gratis${saferZone ? ` a ${saferZone.id}` : ''}.`,
      );
    } else if (
      updatedTarget.hp <= 0 &&
      this.hasSurvivorSkill(target, 'INTO_THE_BEYOND')
    ) {
      updatedTarget = {
        ...updatedTarget,
        isGhost: true,
        isHidden: false,
        maxActions: 3,
        actionsLeft: 3,
        hasEndedTurn: false,
        turnBonuses: createTurnBonuses(),
      };
      this.addCombatLog(`${target.name} cruza al más allá y se convierte en Fantasma.`);
    }

    this.survivors.update((survivors) =>
      survivors.map((survivor) => survivor.id === survivorId ? updatedTarget : survivor),
    );
    if (updatedTarget.hp <= 0 && updatedTarget.isGhost !== true) {
      const survivor = updatedTarget;
      this.dropMissionKeyItems(survivor);
      this.declareDefeat(survivor, cause);
    } else {
      this.evaluateVictory();
    }
    if (toughPreventsWound) {
      this.addCombatLog(`${target.name} resiste la primera herida de la Fase de Zombis con Dura.`);
    }
  }

  hasWoundCancelCard(survivorId: string): boolean {
    return this.woundCancelCardCount(survivorId) > 0;
  }

  woundCancelCardCount(survivorId: string): number {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (!survivor || !this.hasSurvivorSkill(survivor, 'IS_THAT_ALL_YOU_VE_GOT')) return 0;
    return [...survivor.equipped, ...survivor.backpack]
      .filter((weapon) => weapon !== null)
      .length;
  }

  canCancelPendingWoundFor(survivorId: string): boolean {
    const pending = this.pendingDamage();
    return pending !== null &&
      pending.eligibleSurvivorIds.includes(survivorId) &&
      Object.values(pending.allocations).every((amount) => amount === 0) &&
      this.hasWoundCancelCard(survivorId);
  }

  cancelPendingWound(survivorId: string): boolean {
    const pending = this.pendingDamage();
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    const card = survivor
      ? [...survivor.equipped, ...survivor.backpack].find(
          (weapon): weapon is Weapon => weapon !== null,
        )
      : undefined;
    if (
      !pending ||
      pending.totalDamage <= 0 ||
      !survivor ||
      !card ||
      !this.canCancelPendingWoundFor(survivorId) ||
      !this.discardInventoryWeapon(survivorId, card)
    ) return false;
    const remainingDamage = pending.totalDamage - 1;
    this.addCombatLog(
      `${survivor.name} descarta ${card.name} para cancelar una herida.`,
    );
    if (remainingDamage === 0) {
      const resolve = this.pendingDamageResolver;
      this.pendingDamageResolver = null;
      this.pendingDamage.set(null);
      this.addCombatLog(`${survivor.name} evita todo el daño del ataque.`);
      resolve?.();
    } else {
      this.pendingDamage.set({ ...pending, totalDamage: remainingDamage });
    }
    this.markLocalMutation();
    return true;
  }

  requestDamageAllocation(
    zoneId: string,
    totalDamage: number,
    sourceDescription: string,
  ): Promise<void> {
    if (this.pendingDamage() !== null) {
      throw new Error('Ya hay una asignación de daño pendiente.');
    }

    const eligibleSurvivors = this.survivors().filter(
      (survivor) =>
        survivor.hp > 0 &&
        survivor.finalTwistShieldActive !== true &&
        this.boardService.areSameLogicalZone(survivor.zoneId, zoneId, this.zones()),
    );
    const combinedHealth = eligibleSurvivors.reduce(
      (total, survivor) => total + survivor.hp,
      0,
    );
    const availableCancellationCount = eligibleSurvivors.reduce(
      (total, survivor) => total + this.woundCancelCardCount(survivor.id),
      0,
    );
    const canCancelWound =
      availableCancellationCount > 0 &&
      totalDamage <= combinedHealth + availableCancellationCount;
    if (
      (eligibleSurvivors.length < 2 && !canCancelWound) ||
      !Number.isInteger(totalDamage) ||
      totalDamage <= 0 ||
      (totalDamage >= combinedHealth && !canCancelWound)
    ) {
      throw new Error('La solicitud de reparto de daño no es válida.');
    }

    const allocations = Object.fromEntries(
      eligibleSurvivors.map((survivor) => [survivor.id, 0]),
    );
    this.pendingDamage.set({
      zoneId,
      totalDamage,
      sourceDescription,
      eligibleSurvivorIds: eligibleSurvivors.map((survivor) => survivor.id),
      allocations,
    });

    return new Promise<void>((resolve) => {
      this.pendingDamageResolver = resolve;
    });
  }

  adjustDamageAllocation(survivorId: string, change: -1 | 1): void {
    const pending = this.pendingDamage();
    const survivor = this.survivors().find(
      (candidate) =>
        candidate.id === survivorId &&
        (pending !== null &&
          this.boardService.areSameLogicalZone(
            candidate.zoneId,
            pending.zoneId,
            this.zones(),
          )) &&
        candidate.hp > 0,
    );
    if (!pending || !survivor) return;

    const currentAllocation = pending.allocations[survivorId] ?? 0;
    const assignedDamage = Object.values(pending.allocations)
      .reduce((total, amount) => total + amount, 0);
    if (
      (change === 1 &&
        (currentAllocation >= survivor.hp || assignedDamage >= pending.totalDamage)) ||
      (change === -1 && currentAllocation <= 0)
    ) {
      return;
    }

    this.pendingDamage.set({
      ...pending,
      allocations: {
        ...pending.allocations,
        [survivorId]: currentAllocation + change,
      },
    });
  }

  confirmDamageAllocation(allocations: Record<string, number>): boolean {
    const pending = this.pendingDamage();
    if (!pending) return false;

    const eligibleIds = new Set(pending.eligibleSurvivorIds);
    if (Object.keys(allocations).some((survivorId) => !eligibleIds.has(survivorId))) {
      return false;
    }

    let totalAssigned = 0;
    for (const survivorId of pending.eligibleSurvivorIds) {
      const survivor = this.survivors().find(
        (candidate) => candidate.id === survivorId,
      );
      const amount = allocations[survivorId] ?? 0;
      if (
        !survivor ||
        survivor.hp <= 0 ||
        !this.boardService.areSameLogicalZone(
          survivor.zoneId,
          pending.zoneId,
          this.zones(),
        ) ||
        !Number.isInteger(amount) ||
        amount < 0 ||
        amount > survivor.hp
      ) {
        return false;
      }
      totalAssigned += amount;
    }
    if (totalAssigned !== pending.totalDamage) return false;

    const damageLog: string[] = [];
    for (const survivorId of pending.eligibleSurvivorIds) {
      const amount = allocations[survivorId] ?? 0;
      if (amount === 0) continue;
      const survivor = this.survivors().find(
        (candidate) => candidate.id === survivorId,
      );
      if (!survivor) return false;
      this.damageSurvivor(survivorId, amount, pending.sourceDescription);
      damageLog.push(`${survivor.name} recibe ${amount} ${amount === 1 ? 'herida' : 'heridas'}`);
    }

    this.addCombatLog(
      `${pending.sourceDescription}. Daño repartido: ${damageLog.join(', ')}.`,
    );
    const resolve = this.pendingDamageResolver;
    this.pendingDamageResolver = null;
    this.pendingDamage.set(null);
    this.markLocalMutation();
    resolve?.();
    return true;
  }

  consumeZombieMiniature(type: ZombieType): boolean {
    const remaining = this.zombieStock()[type];
    if (remaining <= 0) return false;

    this.zombieStock.update((stock) => ({
      ...stock,
      [type]: stock[type] - 1,
    }));
    return true;
  }

  evaluateVictory(): void {
    if (this.status() !== 'PLAYING' || this.pendingObjectiveChoice() !== null) return;
    const victoryRules = this.mission()?.victoryRules ?? DEFAULT_MISSION_VICTORY_RULES;
    if (
      victoryRules.evaluateExitAtEndOfPlayerPhase === true &&
      (victoryRules.requireAllSurvivorsAtExit || victoryRules.allowPartialExitVictory) &&
      (this.phase() !== 'PLAYERS' || !this.allSurvivorsFinished())
    ) return;
    const progress = this.victoryProgress();
    const partialExit = this.mission()?.victoryRules?.allowPartialExitVictory === true &&
      this.phase() === 'PLAYERS' &&
      this.allSurvivorsFinished() &&
      this.survivors().some((survivor) =>
        survivor.hp > 0 &&
        this.zones().some((zone) =>
          zone.type === 'EXIT' &&
          this.boardService.areSameLogicalZone(survivor.zoneId, zone.id, this.zones()),
        ),
      );
    if (
      progress.exitUnlocked &&
      progress.objectiveDone &&
      progress.switchesDone &&
      (progress.survivorsAtExit || partialExit)
    ) {
      this.status.set('VICTORY');
      this.addCombatLog('¡Victoria! Se han cumplido las condiciones de la misión.');
    }
  }

  addObjectiveNoiseTokens(): void {
    const noisyZoneIds = new Set(
      this.zones()
        .filter((zone) =>
          zone.hasObjective && zone.objectiveConfig?.emitsNoiseEachTurn === true,
        )
        .map((zone) => zone.id),
    );
    if (noisyZoneIds.size === 0) return;
    this.zones.update((zones) => zones.map((zone) =>
      noisyZoneIds.has(zone.id)
        ? { ...zone, noiseTokens: zone.noiseTokens + 1 }
        : zone,
    ));
    this.addCombatLog(
      `${noisyZoneIds.size} ${noisyZoneIds.size === 1 ? 'objetivo emite' : 'objetivos emiten'} ruido.`,
    );
    this.markLocalMutation();
  }

  finishZombiePhase(): void {
    this.phase.set('FINAL');
    this.actionHistory.set([]);
    this.zombies.update((zombies) => zombies.map((zombie) =>
      (zombie.stunnedTurnsRemaining ?? 0) > 0
        ? {
            ...zombie,
            stunnedTurnsRemaining: Math.max(0, (zombie.stunnedTurnsRemaining ?? 0) - 1),
          }
        : zombie,
    ));

    const bossWasStunned = this.bossStunnedTurns() > 0;
    if (bossWasStunned) {
      this.bossStunnedTurns.update((turns) => Math.max(0, turns - 1));
    } else if (this.countdownTurnRemaining() !== null) {
      const remaining = Math.max(0, (this.countdownTurnRemaining() ?? 1) - 1);
      this.countdownTurnRemaining.set(remaining);
      if (remaining === 0) {
        const reason = 'Derrota: se agotó el tiempo de la maldición.';
        this.defeatReason.set(reason);
        this.status.set('DEFEAT');
        this.addCombatLog(reason);
        this.markLocalMutation();
        return;
      }
    }

    this.zones.update((zones) =>
      zones.map((zone) => ({ ...zone, noiseTokens: 0 })),
    );

    const regeneratedSurvivorNames: string[] = [];
    this.survivors.update((survivors) =>
      survivors.map((survivor) => {
        const regenerates = survivor.hp > 0 &&
          this.hasSurvivorSkill(survivor, 'REGENERATION') &&
          survivor.hp < survivor.maxHp;
        if (regenerates) regeneratedSurvivorNames.push(survivor.name);
        return {
          ...survivor,
          hp: regenerates ? Math.min(survivor.maxHp, survivor.hp + 1) : survivor.hp,
          actionsLeft: this.isSurvivorAlive(survivor) &&
              !this.isSurvivorActionBlocked(survivor.id)
            ? survivor.maxActions
            : 0,
          hasSearchedThisTurn: false,
          hasEndedTurn: !this.isSurvivorAlive(survivor) ||
            this.isSurvivorActionBlocked(survivor.id),
          forcedFirstActionSearch: false,
          finalTwistShieldActive: false,
          bloodlustAttackPending: false,
          toughWoundPreventedThisPhase: false,
          freeNoiseActionsLeft: this.hasSurvivorSkill(survivor, 'NOISE_MASTER') ? 3 : 0,
          turnBonuses: createTurnBonuses(),
          stats: {
            ...survivor.stats,
            turnsSurvived: survivor.stats.turnsSurvived +
              Number(this.isSurvivorAlive(survivor)),
          },
        };
      }),
    );
    for (const name of regeneratedSurvivorNames) {
      this.addCombatLog(`${name} recupera 1 PV gracias a Regeneración.`);
    }

    const turnOrder = this.normalizedTurnOrder(this.turnOrder());
    this.turnOrder.set(turnOrder);
    this.activeSurvivorId.set(
      turnOrder.find((survivorId) =>
        this.survivors().some((survivor) =>
          survivor.id === survivorId && this.isSurvivorAlive(survivor),
        ),
      ) ?? this.activeSurvivorId(),
    );
    this.phase.set('PLAYERS');
    this.turn.update((turn) => turn + 1);
    this.beginSurvivorTurn(this.activeSurvivorId());
    this.markLocalMutation();
  }

  markLocalMutation(): void {
    this.actionRevision.update((revision) => revision + 1);
  }

  serializePersistedState(): PersistedGameState {
    const phase: PersistedGameState['currentPhase'] =
      this.status() === 'VICTORY'
        ? 'VICTORY'
        : this.status() === 'DEFEAT'
          ? 'DEFEAT'
          : this.phase() === 'ZOMBIES'
            ? 'ZOMBIE_PHASE'
            : 'PLAYER_PHASE';
    const mission = this.mission();
    return structuredClone({
      survivors: this.survivors(),
      zombies: this.zombies(),
      zones: this.zones(),
      vehicles: this.vehicles(),
      isExitUnlocked: this.isExitUnlocked(),
      notes: this.notes(),
      activeNoteModal: this.activeNoteModal(),
      pendingNoteModals: this.pendingNoteModals(),
      activeTraps: this.activeTraps(),
      survivorKeyItems: this.survivorKeyItems(),
      droppedKeyItems: this.droppedKeyItems(),
      activeStations: this.activeStations(),
      collectedStationObjectiveZoneIds: this.collectedStationObjectiveZoneIds(),
      bossStunnedTurns: this.bossStunnedTurns(),
      countdownTurnRemaining: this.countdownTurnRemaining(),
      pendingObjectiveChoice: this.pendingObjectiveChoice(),
      pendingRemoteNoiseAmount: this.pendingRemoteNoiseAmount(),
      equipmentDeck: this.equipmentDeck(),
      discardPile: this.discardPile(),
      combatLog: this.combatLog(),
      zombieStock: this.zombieStock(),
      objectiveCollected: this.objectiveCollected(),
      missionMeta: this.missionMeta(),
      defeatReason: this.defeatReason() ?? undefined,
      unlockedColors: this.unlockedColors(),
      status: this.status(),
      mission: mission
        ? {
            id: mission.id,
            name: mission.name,
            description: mission.description,
            story: mission.story,
            objective: mission.objective,
            difficulty: mission.difficulty,
            boardBackgroundImage: mission.boardBackgroundImage,
            survivorCount: mission.survivorCount,
            startingZoneId: mission.startingZoneId,
            victoryRules: mission.victoryRules,
            exitStartsLocked: mission.exitStartsLocked,
            notes: mission.notes,
            initialVehicles: mission.initialVehicles,
            allowedEnemyIds: mission.allowedEnemyIds?.length
              ? mission.allowedEnemyIds
              : undefined,
            initialZombies: structuredClone(mission.initialZombies ?? []),
          }
        : null,
      pendingFoundItem: this.pendingFoundItem(),
      pendingFoundChoices: this.pendingFoundChoices(),
      isFreeInventoryReorg: this.isFreeInventoryReorg(),
      currentPhase: phase,
      turnNumber: this.turn(),
      activeSurvivorId: this.activeSurvivorId(),
      turnOrder: this.normalizedTurnOrder(this.turnOrder()),
    });
  }

  applyPersistedState(saved: PersistedGameState): void {
    const survivors = saved.survivors.map((survivor) => this.normalizeSurvivor(survivor));
    this.survivors.set(survivors);
    this.zombies.set(normalizeZombieIds(saved.zombies));
    const restoredZones = normalizeZoneDiscovery(saved.zones, survivors);
    this.zones.set(restoredZones);
    this.isExitUnlocked.set(
      saved.isExitUnlocked ?? !saved.mission?.exitStartsLocked,
    );
    this.notes.set(structuredClone(saved.notes ?? saved.mission?.notes ?? []));
    this.activeNoteModal.set(structuredClone(saved.activeNoteModal ?? null));
    this.pendingNoteModals.set(structuredClone(saved.pendingNoteModals ?? []));
    this.activeTraps.set(structuredClone(saved.activeTraps ?? []));
    this.survivorKeyItems.set(structuredClone(saved.survivorKeyItems ?? {}));
    this.droppedKeyItems.set(structuredClone(saved.droppedKeyItems ?? []));
    this.activeStations.set(structuredClone(saved.activeStations ?? {}));
    this.collectedStationObjectiveZoneIds.set(
      structuredClone(saved.collectedStationObjectiveZoneIds ?? []),
    );
    this.bossStunnedTurns.set(saved.bossStunnedTurns ?? 0);
    this.countdownTurnRemaining.set(saved.countdownTurnRemaining ?? null);
    this.pendingObjectiveChoice.set(structuredClone(saved.pendingObjectiveChoice ?? null));
    this.pendingRemoteNoiseAmount.set(saved.pendingRemoteNoiseAmount ?? null);
    this.equipmentDeck.set(saved.equipmentDeck);
    this.discardPile.set(saved.discardPile ?? []);
    this.combatLog.set(saved.combatLog);
    this.zombieStock.set(saved.zombieStock);
    this.objectiveCollected.set(saved.objectiveCollected);
    this.unlockedColors.set({
      BLUE: saved.unlockedColors?.BLUE === true,
      GREEN: saved.unlockedColors?.GREEN === true,
    });
    this.mission.set(saved.mission);
    this.missionMeta.set(saved.missionMeta ?? this.missionMetaFrom(saved.mission));
    this.status.set(this.restoreOutcome(saved.status, survivors, saved.defeatReason));
    this.pendingFoundItem.set(saved.pendingFoundItem ?? null);
    this.pendingFoundChoices.set(
      saved.pendingFoundChoices ??
      (saved.pendingFoundItem ? [saved.pendingFoundItem] : []),
    );
    this.isFreeInventoryReorg.set(
      saved.isFreeInventoryReorg ?? saved.pendingFoundItem !== null,
    );
    this.phase.set(saved.currentPhase === 'ZOMBIE_PHASE' ? 'ZOMBIES' : 'PLAYERS');
    this.turn.set(saved.turnNumber);
    this.turnOrder.set(this.normalizedTurnOrder(saved.turnOrder ?? []));
    this.vehicles.set(
      structuredClone(saved.vehicles ?? saved.mission?.initialVehicles ?? []).filter((vehicle) =>
        restoredZones.some((zone) => zone.id === vehicle.zoneId && zone.type === 'STREET'),
      ),
    );
    const activeSurvivor = survivors.find(
      (survivor) => survivor.id === saved.activeSurvivorId &&
        this.isSurvivorAlive(survivor) &&
        survivor.hasEndedTurn !== true,
    );
    this.activeSurvivorId.set(
      activeSurvivor?.id ??
        this.turnOrder().find((survivorId) =>
          survivors.some((survivor) =>
            survivor.id === survivorId && this.isSurvivorAlive(survivor) &&
              survivor.hasEndedTurn !== true,
          ),
        ) ??
        saved.activeSurvivorId,
    );
    this.actionHistory.set([]);
    this.cancelTargeting();
  }

  addCombatLog(message: string): void {
    const entries = this.combatLog();
    this.combatLog.set([
      ...entries,
      {
        id: entries.length + 1,
        turn: this.turn(),
        message,
      },
    ]);
  }

  private declareDefeat(survivor: Survivor, cause: string): void {
    if (
      this.status() !== 'PLAYING' ||
      survivor.hp > 0 ||
      survivor.isGhost === true ||
      !this.survivors().some(
        (candidate) => candidate.hp <= 0 && candidate.isGhost !== true,
      )
    ) return;

    const detail = cause.trim() || 'daño recibido durante la partida';
    const reason =
      `Derrota: ${survivor.name} ha caído tras ${detail.charAt(0).toLowerCase()}${detail.slice(1)}.`;
    this.defeatReason.set(reason);
    this.status.set('DEFEAT');
    this.addCombatLog(reason);
  }

  private restoreOutcome(
    status: GameStatus,
    survivors: Survivor[],
    savedReason?: string,
  ): GameStatus {
    if (
      status === 'DEFEAT' &&
      savedReason === 'Derrota: se agotó el tiempo de la maldición.'
    ) {
      this.defeatReason.set(savedReason);
      return 'DEFEAT';
    }
    const fallenSurvivor = survivors.find(
      (survivor) => survivor.hp <= 0 && survivor.isGhost !== true,
    );
    if (status === 'DEFEAT' && !fallenSurvivor) {
      this.defeatReason.set(null);
      this.combatLog.update((entries) =>
        entries.filter(
          (entry) => !entry.message.startsWith('Se han agotado las miniaturas de '),
        ),
      );
      this.addCombatLog(
        'Derrota descartada al restaurar la partida: ningún superviviente había caído.',
      );
      return 'PLAYING';
    }

    if (fallenSurvivor && status !== 'START') {
      const reason = savedReason?.trim() ||
        `Derrota: ${fallenSurvivor.name} ha caído antes de restaurar la partida.`;
      this.defeatReason.set(reason);
      if (!this.combatLog().some((entry) => entry.message === reason)) {
        this.addCombatLog(reason);
      }
      return 'DEFEAT';
    }

    this.defeatReason.set(null);
    return status;
  }

  private tacticalColorName(color: TacticalColor): string {
    return { RED: 'rojo', BLUE: 'azul', GREEN: 'verde' }[color];
  }

  private queueRemoteNoiseTokens(amount?: number): void {
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) return;
    this.pendingRemoteNoiseAmount.update((current) => (current ?? 0) + amount);
  }

  private spawnOrActivateUniqueBoss(bossId: string, bossName?: string): string {
    const id = bossId.trim();
    if (!id) return 'El identificador del jefe único no es válido.';
    const displayName = bossName?.trim() || id;
    const existing = this.zombies().find((zombie) =>
      zombie.uniqueBossId === id && zombie.hp > 0,
    );
    if (existing) {
      if (this.bossStunnedTurns() > 0) {
        const message = `${displayName} sigue aturdido; se omite su activación extra.`;
        this.addCombatLog(message);
        return message;
      }
      this.addCombatLog(`${displayName} ya está en el tablero: obtiene una activación extra.`);
      const handler = this.uniqueBossActivationHandler;
      if (!handler) {
        const message = `No se pudo ejecutar la activación inmediata de ${displayName}.`;
        this.addCombatLog(message);
        return message;
      }
      void handler(existing.id).catch((error: unknown) => {
        const details = error instanceof Error ? error.message : 'error desconocido';
        this.addCombatLog(`Error al activar a ${displayName}: ${details}`);
        this.markLocalMutation();
      });
      return `Activación extra de ${displayName}.`;
    }

    const spawnZone = this.zones().find((zone) =>
      zone.isSpawnZone && zone.spawnOrder === 1,
    ) ?? this.zones().find((zone) => zone.isSpawnZone);
    if (!spawnZone || !this.spawnMissionZombie('ABOMINATION', spawnZone.id, {
      hp: 3,
      uniqueBossId: id,
      bossDisplayName: displayName,
    })) {
      const message = !spawnZone
        ? `No hay una zona de aparición para invocar a ${displayName}.`
        : `No quedan miniaturas de Abominación para invocar a ${displayName}.`;
      this.addCombatLog(message);
      return message;
    }
    const message = `${displayName} aparece en ${spawnZone.id}.`;
    this.addCombatLog(message);
    return message;
  }

  private missionMetaFrom(
    mission: Mission | null,
    victoryRules = mission?.victoryRules,
  ): MissionMeta | null {
    if (!mission) return null;
    return {
      id: mission.id,
      name: mission.name,
      description: mission.description,
      story: mission.story,
      survivorCount: mission.survivorCount ?? DEFAULT_SURVIVOR_IDS.length,
      victoryRules,
      allowedEnemyIds: mission.allowedEnemyIds?.length
        ? mission.allowedEnemyIds
        : undefined,
    };
  }

  private createInitialMissionZombies(
    placements: InitialZombiePlacement[],
    zones: Zone[],
  ): Zombie[] {
    const zonesById = new Map(zones.map((zone) => [zone.id, zone]));
    return placements.flatMap((placement) => {
      const zone = zonesById.get(placement.zoneId);
      const enemy = this.zombieCatalog.find(placement.catalogId);
      if (
        !zone ||
        zone.type === 'VOID' ||
        !enemy ||
        !Number.isInteger(placement.count) ||
        placement.count < 1 ||
        placement.count > 6
      ) {
        throw new Error('La misión contiene una colocación inicial de enemigos no válida.');
      }
      return Array.from({ length: placement.count }, () => ({
        id: crypto.randomUUID(),
        type: enemy.type,
        catalogId: enemy.id,
        zoneId: zone.id,
        hp: enemy.maxHp,
      }));
    });
  }

  private grantObjectiveReward(survivorId: string, weapon: Weapon): void {
    let destination: 'hand' | 'backpack' | 'pending' = 'pending';
    this.survivors.update((survivors) =>
      survivors.map((survivor) => {
        if (survivor.id !== survivorId) return survivor;
        const equipped: [Weapon | null, Weapon | null] = [...survivor.equipped];
        const backpack = [...survivor.backpack];
        const hasTwoHandWeapon = equipped.some(
          (item) => weaponHandsRequired(item) === 2,
        );
        const handIndex = hasTwoHandWeapon
          ? -1
          : equipped.findIndex((item) => item === null);
        const backpackIndex = backpack.findIndex((item) => item === null);
        if (weaponHandsRequired(weapon) === 2) {
          const displaced = equipped.filter((item): item is Weapon => item !== null);
          const freeBackpackSlots = backpack.filter((item) => item === null).length;
          if (freeBackpackSlots >= displaced.length) {
            for (const item of displaced) {
              const emptySlot = backpack.findIndex((candidate) => candidate === null);
              backpack[emptySlot] = item;
            }
            equipped[0] = weapon;
            equipped[1] = null;
            destination = 'hand';
          } else if (backpackIndex >= 0) {
            backpack[backpackIndex] = weapon;
            destination = 'backpack';
          }
        } else if (handIndex >= 0) {
          equipped[handIndex] = weapon;
          destination = 'hand';
        } else if (backpackIndex >= 0) {
          backpack[backpackIndex] = weapon;
          destination = 'backpack';
        }
        return { ...survivor, equipped, backpack };
      }),
    );

    if (destination === 'pending') {
      this.pendingFoundItem.set(weapon);
      this.pendingFoundChoices.set([weapon]);
      this.isFreeInventoryReorg.set(true);
      this.addCombatLog(
        `Inventario lleno: ${weapon.name} queda pendiente de una reorganización gratuita.`,
      );
      return;
    }

    this.addCombatLog(
      destination === 'hand'
        ? `${weapon.name} añadido a la mano libre de ${this.survivors().find((survivor) => survivor.id === survivorId)?.name ?? 'el superviviente'}.`
        : `${weapon.name} guardado en la mochila del superviviente.`,
    );
  }

  private logColorActivation(color: Exclude<TacticalColor, 'RED'>): void {
    const colorName = this.tacticalColorName(color);
    this.addCombatLog(
      `Código ${colorName} activado: puertas y zonas de aparición ${colorName} desbloqueadas.`,
    );
  }

  private evaluateAutomaticMissionNotes(sourceZoneId?: string): void {
    const allObjectivesCollected = !this.zones().some((zone) =>
      zone.hasObjective && zone.objectiveConfig?.isFixedStation !== true,
    );
    const unlockedColors = this.unlockedColors();
    const readyNotes = this.notes().filter((note) =>
      note.isTriggered !== true &&
      ((note.triggerType === 'ON_ALL_OBJECTIVES_COLLECTED' && allObjectivesCollected) ||
        (note.triggerType === 'ON_COLOR_UNLOCKED' &&
          note.triggerColor !== undefined &&
          unlockedColors[note.triggerColor])),
    );
    for (const note of readyNotes) this.triggerMissionNote(note.id, sourceZoneId);
  }

  private triggerMissionNote(noteId: string, sourceZoneId?: string): boolean {
    const note = this.notes().find((candidate) =>
      candidate.id === noteId && candidate.isTriggered !== true,
    );
    if (!note) return false;
    const effects = note.trapConfig && !note.effects.includes('TRIGGER_TRAP')
      ? [...note.effects, 'TRIGGER_TRAP' as const]
      : note.effects;
    this.notes.update((notes) => notes.map((candidate) =>
      candidate.id === noteId ? { ...candidate, effects, isTriggered: true } : candidate,
    ));
    this.queueRemoteNoiseTokens(note.remoteNoiseTokensToPlace);
    this.addCombatLog(`NOTA #${note.noteNumber}: ${note.title}.`);
    const activatedEffectMessages = effects.map((effect) =>
      this.applyMissionNoteEffect(effect, note, sourceZoneId),
    );
    const triggeredNote: ActiveMissionNote = {
      ...note,
      effects,
      isTriggered: true,
      activatedEffectMessages,
    };
    if (this.activeNoteModal()) {
      this.pendingNoteModals.update((pending) => [...pending, triggeredNote]);
    } else {
      this.activeNoteModal.set(triggeredNote);
    }
    this.evaluateAutomaticMissionNotes(sourceZoneId);
    this.evaluateVictory();
    this.markLocalMutation();
    return true;
  }

  private applyMissionNoteEffect(
    effect: NoteEffectType,
    note: MissionNote,
    sourceZoneId?: string,
  ): string {
    switch (effect) {
      case 'UNLOCK_EXIT':
        this.isExitUnlocked.set(true);
        this.addCombatLog('La salida ha sido desbloqueada.');
        return 'La Salida ya está abierta.';
      case 'UNLOCK_COLOR_BLUE':
      case 'UNLOCK_COLOR_GREEN': {
        const color = effect === 'UNLOCK_COLOR_BLUE' ? 'BLUE' : 'GREEN';
        const wasUnlocked = this.unlockedColors()[color];
        this.unlockedColors.update((colors) => ({ ...colors, [color]: true }));
        if (!wasUnlocked) this.logColorActivation(color);
        return `El acceso ${color === 'BLUE' ? 'Azul' : 'Verde'} está desbloqueado.`;
      }
      case 'SPAWN_ABOMINATION': {
        const zoneId = this.noteEffectZoneId(note, sourceZoneId);
        if (!zoneId || !this.spawnMissionZombie('ABOMINATION', zoneId)) {
          this.addCombatLog('No quedan miniaturas de Abominación para resolver la nota.');
          return 'No quedan miniaturas de Abominación para resolver la nota.';
        } else {
          this.addCombatLog(`Una Abominación aparece en ${zoneId}.`);
          return `Apareció una Abominación en ${zoneId}.`;
        }
      }
      case 'SPAWN_HORDE': {
        const zoneId = this.noteEffectZoneId(note, sourceZoneId);
        let spawned = 0;
        if (zoneId) {
          for (let count = 0; count < 3; count += 1) {
            if (!this.spawnMissionZombie('WALKER', zoneId)) break;
            spawned += 1;
          }
        }
        if (spawned === 0) {
          this.addCombatLog('No quedan miniaturas de Caminante para resolver la nota.');
          return 'No quedan miniaturas de Caminante para resolver la nota.';
        }
        const message = `Horda activada: aparecen ${spawned} Caminantes en ${zoneId}.`;
        this.addCombatLog(message);
        return message;
      }
      case 'CLOSE_ALL_DOORS': {
        const closedDoorEdges = new Set<string>();
        this.zones.update((zones) => zones.map((zone) => ({
          ...zone,
          connections: zone.connections.map((connection) => {
            if (!connection.hasDoor || !connection.isDoorOpen) return connection;
            closedDoorEdges.add([zone.id, connection.targetZoneId].sort().join(':'));
            return { ...connection, isDoorOpen: false };
          }),
        })));
        const closedDoors = closedDoorEdges.size;
        const message = `Se cierran ${closedDoors} ${closedDoors === 1 ? 'puerta' : 'puertas'} del tablero.`;
        this.addCombatLog(message);
        return message;
      }
      case 'SPAWN_GAME_MASTER': {
        const zoneId = this.mission()?.startingZoneId ??
          this.survivors().find((survivor) => survivor.hp > 0)?.zoneId ??
          this.noteEffectZoneId(note, sourceZoneId);
        if (!zoneId || !this.spawnMissionZombie('ABOMINATION', zoneId, { isGameMaster: true, hp: 3 })) {
          const message = 'No quedan miniaturas de Abominación para invocar al Game Master.';
          this.addCombatLog(message);
          return message;
        }
        const message = `El Game Master aparece en la zona inicial ${zoneId}.`;
        this.addCombatLog(message);
        return message;
      }
      case 'WIN_ON_GAME_MASTER_KILLED':
        return 'Derrotar al Game Master otorgará la victoria.';
      case 'TRIGGER_TRAP':
        return this.activateMissionTrap(note, sourceZoneId);
      case 'START_COUNTDOWN_DIE':
        this.countdownTurnRemaining.set(7);
        this.addCombatLog('La cuenta atrás de la maldición comienza: quedan 7 turnos.');
        return 'Cuenta atrás iniciada: 7 turnos.';
      case 'SPAWN_UNIQUE_BOSS_OR_ACTIVATE': {
        const bossId = note.spawnsUniqueBossId ?? 'killer_abomination';
        const bossName = note.spawnsUniqueBossName ?? 'La Abominación Asesina';
        return this.spawnOrActivateUniqueBoss(bossId, bossName);
      }
    }
  }

  private activateMissionTrap(note: MissionNote, sourceZoneId?: string): string {
    const config = note.trapConfig;
    if (!config) return 'La nota no tiene una trampa configurada.';
    const victim = this.activeSurvivor();
    const zoneId = sourceZoneId ?? victim.zoneId;
    const challenge: ActiveTrapChallenge = {
      id: crypto.randomUUID(),
      noteId: note.id,
      title: note.title,
      description: this.trapDescription(config),
      zoneId,
      victimSurvivorId: victim.id,
      config: structuredClone(config),
      progress: 0,
      isSolved: false,
    };

    if (config.mechanism === 'DISCARD_OR_WOUND') {
      const discarded: Weapon[] = [];
      let remaining = Math.max(0, config.targetCount);
      this.survivors.update((survivors) => survivors.map((survivor) => {
        if (survivor.id !== victim.id) return survivor;
        const equipped = survivor.equipped.map((item) => {
          if (!item || remaining <= 0) return item;
          discarded.push(item);
          remaining -= 1;
          return null;
        }) as [Weapon | null, Weapon | null];
        const backpack = survivor.backpack.map((item) => {
          if (!item || remaining <= 0) return item;
          discarded.push(item);
          remaining -= 1;
          return null;
        });
        return { ...survivor, equipped, backpack };
      }));
      this.discardPile.update((pile) => [...pile, ...discarded]);
      challenge.progress = discarded.length;
      challenge.isSolved = true;
      const missingCards = Math.max(0, config.targetCount - discarded.length);
      if (missingCards > 0) {
        this.damageSurvivor(victim.id, missingCards, `la trampa «${note.title}»`);
      }
      this.addCombatLog(
        `${victim.name} descarta ${discarded.length} cartas; recibe ${missingCards} ${missingCards === 1 ? 'herida' : 'heridas'} por las cartas que faltan.`,
      );
    } else if (config.mechanism === 'KILL_LINKED_FATTY') {
      const linkedZombieId = crypto.randomUUID();
      if (this.consumeZombieMiniature('FATTY')) {
        const zombie: Zombie = {
          id: linkedZombieId,
          type: 'FATTY',
          zoneId,
          hp: 2,
          linkedTrapId: challenge.id,
        };
        this.zombies.update((zombies) => [...zombies, zombie]);
        challenge.linkedZombieId = linkedZombieId;
        this.addCombatLog(`Un Gordo aparece en ${zoneId}, vinculado a la trampa.`);
      } else {
        challenge.isSolved = true;
        this.addCombatLog('No quedan miniaturas de Gordo; no se puede activar la trampa.');
      }
    } else if (config.blocksAllActions || config.mechanism === 'ALLY_ACTIONS_RESCUE') {
      this.survivors.update((survivors) => survivors.map((survivor) =>
        survivor.id === victim.id
          ? { ...survivor, actionsLeft: 0, hasEndedTurn: true }
          : survivor,
      ));
      this.addCombatLog(`${victim.name} queda atrapado y no puede realizar acciones.`);
    }

    this.activeTraps.update((traps) => [...traps, challenge]);
    this.markLocalMutation();
    return challenge.isSolved
      ? `Reto «${note.title}» resuelto.`
      : `Se activa la trampa «${note.title}»: ${challenge.description}`;
  }

  private trapDescription(config: NoteTrapConfig): string {
    const descriptions: Record<TrapMechanismType, string> = {
      DISCARD_OR_WOUND: `Descarta hasta ${config.targetCount} cartas o recibe heridas por las que falten.`,
      ALLY_ACTIONS_RESCUE: `Compañeros en la misma zona deben gastar ${config.targetCount} acciones para liberarte.`,
      SELF_ROLL_LOCKS: `Abre ${config.targetCount} cerrojos con tiradas de ${config.successRollMin ?? 4}+.`,
      ZONE_ACTIONS_RISK: `Realiza ${config.targetCount} intentos; cada tirada de 1 causa una herida.`,
      ZONE_ROLL_KEY_RISK: `Encuentra ${config.targetCount} llaves con tiradas de ${config.successRollMin ?? 5}+.`,
      KILL_LINKED_FATTY: 'Elimina al Gordo vinculado para resolver la trampa.',
    };
    return descriptions[config.mechanism];
  }

  private trapActionLabel(mechanism: TrapMechanismType): string {
    const labels: Record<TrapMechanismType, string> = {
      DISCARD_OR_WOUND: 'Resolver descarte',
      ALLY_ACTIONS_RESCUE: 'liberar compañero',
      SELF_ROLL_LOCKS: 'forzar cerrojo',
      ZONE_ACTIONS_RISK: 'cruzar la trampa',
      ZONE_ROLL_KEY_RISK: 'buscar llave',
      KILL_LINKED_FATTY: 'eliminar al Gordo vinculado',
    };
    return labels[mechanism];
  }

  private noteEffectZoneId(note: MissionNote, sourceZoneId?: string): string | null {
    const zones = this.zones().filter((zone) => zone.type !== 'VOID');
    return [
      sourceZoneId,
      note.targetZoneId,
      this.mission()?.startingZoneId,
      zones.find((zone) => zone.isSpawnZone)?.id,
      zones.find((zone) => zone.type === 'STREET')?.id,
    ].find((zoneId) => zoneId && zones.some((zone) => zone.id === zoneId)) ?? null;
  }

  private spawnMissionZombie(
    type: ZombieType,
    zoneId: string,
    overrides: Partial<Zombie> = {},
  ): boolean {
    if (!this.consumeZombieMiniature(type)) return false;
    this.zombies.update((zombies) => [
      ...zombies,
      {
        id: crypto.randomUUID(),
        type,
        zoneId,
        hp: type === 'FATTY' ? 2 : type === 'ABOMINATION' ? 3 : 1,
        ...overrides,
      },
    ]);
    this.evaluateStationZombieTriggers(zoneId);
    return true;
  }

  private recordActionSnapshot(actionDescription: string): void {
    const snapshot: GameSnapshot = structuredClone({
      survivors: this.survivors(),
      zombies: this.zombies(),
      zones: this.zones(),
      isExitUnlocked: this.isExitUnlocked(),
      notes: this.notes(),
      activeNoteModal: this.activeNoteModal(),
      pendingNoteModals: this.pendingNoteModals(),
      activeTraps: this.activeTraps(),
      equipmentDeck: this.equipmentDeck(),
      discardPile: this.discardPile(),
      combatLog: this.combatLog().map((entry) => entry.message),
      combatLogEntries: this.combatLog(),
      actionDescription,
      zombieStock: this.zombieStock(),
      objectiveCollected: this.objectiveCollected(),
      missionMeta: this.missionMeta(),
      defeatReason: this.defeatReason() ?? undefined,
      unlockedColors: this.unlockedColors(),
      status: this.status(),
      activeSurvivorId: this.activeSurvivorId(),
      turnOrder: this.normalizedTurnOrder(this.turnOrder()),
      pendingFoundItem: this.pendingFoundItem(),
      pendingFoundChoices: this.pendingFoundChoices(),
      boardBackgroundImage: this.mission()?.boardBackgroundImage,
      vehicles: this.vehicles(),
      survivorKeyItems: this.survivorKeyItems(),
      droppedKeyItems: this.droppedKeyItems(),
      activeStations: this.activeStations(),
      collectedStationObjectiveZoneIds: this.collectedStationObjectiveZoneIds(),
      bossStunnedTurns: this.bossStunnedTurns(),
      countdownTurnRemaining: this.countdownTurnRemaining(),
      pendingObjectiveChoice: this.pendingObjectiveChoice(),
      pendingRemoteNoiseAmount: this.pendingRemoteNoiseAmount(),
    });
    this.actionHistory.update((history) => [...history, snapshot]);
    this.markLocalMutation();
  }

  resetGame(): void {
    this.cancelPendingDamageAllocation();
    this.cancelTargeting();
    this.actionHistory.set([]);
    this.pendingFoundItem.set(null);
    this.pendingFoundChoices.set([]);
    this.isFreeInventoryReorg.set(false);
    this.turn.set(1);
    this.phase.set('PLAYERS');
    this.defeatReason.set(null);
    this.status.set('PLAYING');
    this.objectiveCollected.set(false);
    this.unlockedColors.set({ BLUE: false, GREEN: false });
    this.isExitUnlocked.set(true);
    this.notes.set([]);
    this.activeNoteModal.set(null);
    this.pendingNoteModals.set([]);
    this.activeTraps.set([]);
    this.survivorKeyItems.set({});
    this.droppedKeyItems.set([]);
    this.activeStations.set({});
    this.collectedStationObjectiveZoneIds.set([]);
    this.bossStunnedTurns.set(0);
    this.countdownTurnRemaining.set(null);
    this.pendingObjectiveChoice.set(null);
    this.pendingRemoteNoiseAmount.set(null);
    this.mission.set(null);
    this.missionMeta.set(null);
    this.zombieStock.set({
      WALKER: 20,
      RUNNER: 12,
      FATTY: 8,
      ABOMINATION: 4,
    });
    this.zones.set(this.createMap());
    this.zombies.set(createStartingZombies());
    this.vehicles.set([]);
    this.equipmentDeck.set([...STANDARD_EQUIPMENT_DECK]);
    this.discardPile.set([]);
    this.activeSurvivorId.set('survivor-1');
    this.combatLog.set([
      { id: 1, turn: 1, message: 'El equipo ha entrado en el Sector 4.' },
    ]);

    this.survivors.set(
      createStartingSurvivors(
        DEFAULT_SURVIVOR_IDS,
        this.survivorCatalog(),
      ),
    );
    this.turnOrder.set(this.survivors().map((survivor) => survivor.id));
  }

  private cancelPendingDamageAllocation(): void {
    const resolve = this.pendingDamageResolver;
    this.pendingDamageResolver = null;
    this.pendingDamage.set(null);
    resolve?.();
  }

  private hasPendingInventoryReorganization(): boolean {
    return this.pendingFoundItem() !== null || this.isFreeInventoryReorg();
  }

  private advanceIfNoActionsRemain(survivorId: string): void {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (
      !survivor ||
      survivorId !== this.activeSurvivorId() ||
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING' ||
      this.pendingRemoteNoiseAmount() !== null ||
      this.survivorNeedingLevelUp() ||
      this.hasPendingInventoryReorganization() ||
      this.targetingMode() ||
      this.hasAvailableActions(survivor)
    ) return;

    this.markSurvivorTurnEnded(survivorId);
  }

  private markSurvivorTurnEnded(survivorId: string): void {
    this.survivors.update((survivors) =>
      survivors.map((survivor) =>
        survivor.id === survivorId ? { ...survivor, hasEndedTurn: true } : survivor,
      ),
    );
    const order = this.normalizedTurnOrder(this.turnOrder());
    this.turnOrder.set(order);
    if (this.activateNextPendingSurvivor() !== null) return;
    this.activeSurvivorId.set(survivorId);
    this.evaluateVictory();
    this.markLocalMutation();
  }

  activateNextPendingSurvivor(): string | null {
    if (
      this.phase() !== 'PLAYERS' ||
      this.status() !== 'PLAYING' ||
      this.pendingRemoteNoiseAmount() !== null ||
      this.survivorNeedingLevelUp() ||
      this.hasPendingInventoryReorganization() ||
      this.targetingMode() ||
      this.pendingDamage() !== null ||
      !this.canControlSurvivor(this.activeSurvivorId())
    ) return null;
    const order = this.normalizedTurnOrder(this.turnOrder());
    const currentSurvivorId = this.activeSurvivorId();
    const currentIndex = order.indexOf(currentSurvivorId);
    const nextSurvivor = Array.from({ length: order.length }, (_, offset) =>
      order[(currentIndex + offset + 1 + order.length) % order.length],
    )
      .map((id) => this.survivors().find((survivor) => survivor.id === id))
      .find((survivor) =>
        survivor !== undefined &&
        survivor.id !== currentSurvivorId &&
        this.isSurvivorAlive(survivor) &&
        survivor.hasEndedTurn !== true,
      );
    if (!nextSurvivor) return null;
    this.activeSurvivorId.set(nextSurvivor.id);
    this.beginSurvivorTurn(nextSurvivor.id);
    this.markLocalMutation();
    return nextSurvivor.id;
  }

  private beginSurvivorTurn(survivorId: string): void {
    const survivor = this.survivors().find((candidate) => candidate.id === survivorId);
    if (
      !survivor ||
      !this.hasSurvivorSkill(survivor, 'TOTALLY_BAKED') ||
      survivor.turnBonuses.totallyBakedRolled
    ) return;
    const roll = Math.floor(Math.random() * 6) + 1;
    const mustSearch = roll === 1 &&
      !this.isSurvivorActionBlocked(survivorId) &&
      (survivor.actionsLeft > 0 ||
        this.hasAvailableFreeSearch(survivor)) &&
      this.isCurrentLogicalZoneSearchable(survivor);
    this.survivors.update((survivors) => survivors.map((candidate) =>
      candidate.id === survivorId
        ? {
            ...candidate,
            forcedFirstActionSearch: mustSearch,
            turnBonuses: {
              ...candidate.turnBonuses,
              totallyBakedRolled: true,
              totallyBakedFreeActionAvailable: roll >= 5,
            },
          }
        : candidate,
    ));
    this.addCombatLog(
      `${survivor.name} tira 1d6 por Fumado Perdido: ${roll}${mustSearch ? ', debe buscar primero' : roll >= 5 ? ', obtiene una acción gratuita' : ''}.`,
    );
    this.markLocalMutation();
  }

  private normalizedTurnOrder(order: readonly string[]): string[] {
    const survivorIds = this.survivors().map((survivor) => survivor.id);
    const validIds = new Set(survivorIds);
    return [
      ...order.filter((id, index) => validIds.has(id) && order.indexOf(id) === index),
      ...survivorIds.filter((id) => !order.includes(id)),
    ];
  }

  private restore(): void {
    try {
      const raw = localStorage.getItem('dead-sector-save');
      if (!raw) return;

      const saved = JSON.parse(raw) as {
        turn: number;
        phase: GamePhase;
        status: GameStatus;
        defeatReason?: string;
        mission: Mission | null;
        missionMeta?: MissionMeta | null;
        objectiveCollected: boolean;
        unlockedColors?: UnlockedColors;
        isExitUnlocked?: boolean;
        notes?: MissionNote[];
        activeNoteModal?: ActiveMissionNote | null;
        pendingNoteModals?: ActiveMissionNote[];
        activeTraps?: ActiveTrapChallenge[];
        survivorKeyItems?: Record<string, string[]>;
        droppedKeyItems?: DroppedKeyItem[];
        activeStations?: Record<string, boolean>;
        collectedStationObjectiveZoneIds?: string[];
        bossStunnedTurns?: number;
        countdownTurnRemaining?: number | null;
        pendingObjectiveChoice?: PendingObjectiveChoice | null;
        pendingRemoteNoiseAmount?: number | null;
        zombieStock: Record<ZombieType, number>;
        zones: Zone[];
        survivors: Survivor[];
        zombies: Zombie[];
        vehicles?: Vehicle[];
        equipmentDeck: Weapon[];
        discardPile?: Weapon[];
        activeSurvivorId: string;
        turnOrder?: string[];
        combatLog: CombatLogEntry[];
        pendingFoundItem?: Weapon | null;
        pendingFoundChoices?: Weapon[];
        pendingSearchWeapon?: Weapon | null;
        isFreeInventoryReorg?: boolean;
      };

      this.turn.set(saved.turn);
      this.phase.set(saved.phase);
      this.objectiveCollected.set(saved.objectiveCollected);
      this.unlockedColors.set({
        BLUE: saved.unlockedColors?.BLUE === true,
        GREEN: saved.unlockedColors?.GREEN === true,
      });
      this.isExitUnlocked.set(saved.isExitUnlocked ?? !saved.mission?.exitStartsLocked);
      this.notes.set(structuredClone(saved.notes ?? saved.mission?.notes ?? []));
      this.activeNoteModal.set(structuredClone(saved.activeNoteModal ?? null));
      this.pendingNoteModals.set(structuredClone(saved.pendingNoteModals ?? []));
      this.activeTraps.set(structuredClone(saved.activeTraps ?? []));
      this.survivorKeyItems.set(structuredClone(saved.survivorKeyItems ?? {}));
      this.droppedKeyItems.set(structuredClone(saved.droppedKeyItems ?? []));
      this.activeStations.set(structuredClone(saved.activeStations ?? {}));
      this.collectedStationObjectiveZoneIds.set(
        structuredClone(saved.collectedStationObjectiveZoneIds ?? []),
      );
      this.bossStunnedTurns.set(saved.bossStunnedTurns ?? 0);
      this.countdownTurnRemaining.set(saved.countdownTurnRemaining ?? null);
      this.pendingObjectiveChoice.set(structuredClone(saved.pendingObjectiveChoice ?? null));
      this.pendingRemoteNoiseAmount.set(saved.pendingRemoteNoiseAmount ?? null);
      this.zombieStock.set(saved.zombieStock);
      const restoredZones = this.missionGenerator.hydrateMapMarkers(saved.zones);
      const playableZoneIds = new Set(
        restoredZones
          .filter((zone) => zone.type !== 'VOID')
          .map((zone) => zone.id),
      );
      const fallbackZoneId =
        restoredZones.find((zone) => zone.type === 'STREET')?.id ??
        restoredZones.find((zone) => zone.type !== 'VOID')?.id;
      if (!fallbackZoneId) {
        throw new Error('La partida guardada no contiene casillas accesibles.');
      }
      const survivors = saved.survivors
        .map((survivor) => this.normalizeSurvivor(survivor))
        .map((survivor) =>
          playableZoneIds.has(survivor.zoneId)
            ? survivor
            : { ...survivor, zoneId: fallbackZoneId },
        );
      const zombies = normalizeZombieIds(saved.zombies).map((zombie) =>
        playableZoneIds.has(zombie.zoneId)
          ? zombie
          : { ...zombie, zoneId: fallbackZoneId },
      );
      const mission = saved.mission
        ? {
            ...saved.mission,
            ...(saved.mission.startingZoneId &&
            playableZoneIds.has(saved.mission.startingZoneId)
              ? {}
              : fallbackZoneId
                ? { startingZoneId: fallbackZoneId }
                : {}),
            ...(saved.mission.initialSurvivorPositions
              ? {
                  initialSurvivorPositions:
                    saved.mission.initialSurvivorPositions.map((zoneId) =>
                      playableZoneIds.has(zoneId) ? zoneId : fallbackZoneId ?? '',
                    ),
                }
              : {}),
          }
        : null;
      this.mission.set(mission);
      this.missionMeta.set(saved.missionMeta ?? this.missionMetaFrom(mission));
      this.zones.set(normalizeZoneDiscovery(restoredZones, survivors));
      this.vehicles.set(
        (saved.vehicles ?? saved.mission?.initialVehicles ?? []).filter((vehicle) =>
          restoredZones.some((zone) => zone.id === vehicle.zoneId && zone.type === 'STREET'),
        ),
      );
      this.survivors.set(survivors);
      this.turnOrder.set(this.normalizedTurnOrder(saved.turnOrder ?? []));
      this.zombies.set(zombies);
      this.equipmentDeck.set(saved.equipmentDeck);
      this.discardPile.set(saved.discardPile ?? []);
      const activeSurvivor = survivors.find(
        (survivor) => survivor.id === saved.activeSurvivorId &&
          this.isSurvivorAlive(survivor) &&
          survivor.hasEndedTurn !== true,
      );
      this.activeSurvivorId.set(
        activeSurvivor?.id ??
          this.turnOrder().find((survivorId) =>
            survivors.some((survivor) =>
              survivor.id === survivorId &&
              this.isSurvivorAlive(survivor) &&
              survivor.hasEndedTurn !== true,
            ),
          ) ??
          saved.activeSurvivorId,
      );
      this.combatLog.set(saved.combatLog);
      this.status.set(
        this.restoreOutcome(saved.status, survivors, saved.defeatReason),
      );
      const pendingFoundItem = saved.pendingFoundItem ?? saved.pendingSearchWeapon ?? null;
      this.pendingFoundItem.set(pendingFoundItem);
      this.pendingFoundChoices.set(
        saved.pendingFoundChoices ?? (pendingFoundItem ? [pendingFoundItem] : []),
      );
      this.isFreeInventoryReorg.set(
        saved.isFreeInventoryReorg ?? pendingFoundItem !== null,
      );
    } catch {
      localStorage.removeItem('dead-sector-save');
    }
  }

  private normalizeSurvivor(
    survivor: Omit<Survivor, 'turnBonuses' | 'stats'> & {
      turnBonuses?: Partial<SurvivorTurnBonuses>;
      stats?: Partial<SurvivorMatchStats>;
      freeCombatActionUsedThisTurn?: boolean;
    },
  ): Survivor {
    const skillTree =
      survivor.skillTree ?? SURVIVOR_SKILL_TREES[survivor.id] ??
      SURVIVOR_SKILL_TREES['survivor-1'];
    const savedBonuses = survivor.turnBonuses;
    const savedSkills = survivor.unlockedSkills ?? [
      ...skillTree.BLUE,
      ...(survivor.xp >= 7 ? skillTree.YELLOW : []),
    ];
    const unlockedSkills = savedSkills.some((skill) => skill.tier === 'BLUE')
      ? savedSkills
      : [...skillTree.BLUE, ...savedSkills];
    const maxActions = survivor.isGhost === true
      ? 3
      : calculateMaxActions(survivor.xp, unlockedSkills);
    const actionsLeft = Number.isFinite(survivor.actionsLeft)
      ? survivor.actionsLeft
      : maxActions;
    const { freeCombatActionUsedThisTurn, ...currentSurvivor } = survivor;

    return {
      ...currentSurvivor,
      actionsLeft: Math.min(maxActions, Math.max(0, actionsLeft)),
      maxActions,
      hasEndedTurn: survivor.hasEndedTurn === true,
      skillTree,
      unlockedSkills,
      pendingLevelUpTier: survivor.pendingLevelUpTier ?? null,
      stats: { ...createSurvivorMatchStats(), ...survivor.stats },
      turnBonuses: {
        ...createTurnBonuses(),
        ...savedBonuses,
        freeCombatUsed:
          savedBonuses?.freeCombatUsed ?? freeCombatActionUsedThisTurn ?? false,
      },
    };
  }

  private loadSavedSurvivorProfiles(): void {
    try {
      const raw = localStorage.getItem('dead_sector_survivor_roster');
      if (!raw) return;
      const profiles: unknown = JSON.parse(raw);
      if (!Array.isArray(profiles) || !profiles.every(isSavedSurvivorProfile)) {
        throw new Error('El formato de los perfiles guardados no es válido.');
      }
      this.savedSurvivorProfiles.set(profiles);
    } catch (error) {
      this.survivorRosterError.set(
        error instanceof Error
          ? `No se pudieron leer los perfiles guardados: ${error.message}`
          : 'No se pudieron leer los perfiles guardados.',
      );
    }
  }

  private persistFinishedSurvivorProfiles(outcome: 'VICTORY' | 'DEFEAT'): void {
    const survivors = this.survivors();
    const missionSurvivorIds = new Set(survivors.map((survivor) => survivor.id));
    const previousProfiles = this.savedSurvivorProfiles().filter(
      (profile) => !missionSurvivorIds.has(profile.survivorId),
    );
    const profiles = outcome === 'VICTORY'
      ? [
          ...previousProfiles,
          ...survivors.filter((survivor) => this.isSurvivorAlive(survivor)).map((survivor) => ({
            survivorId: survivor.id,
            survivorName: survivor.name,
            xp: survivor.xp,
            maxActions: survivor.maxActions,
            equipped: structuredClone(survivor.equipped),
            backpack: structuredClone(survivor.backpack),
            unlockedSkills: structuredClone(survivor.unlockedSkills),
            updatedAt: new Date().toISOString(),
          })),
        ]
      : previousProfiles;
    this.writeSavedSurvivorProfiles(profiles);
  }

  private writeSavedSurvivorProfiles(profiles: SavedSurvivorProfile[]): void {
    this.savedSurvivorProfiles.set(profiles);
    try {
      localStorage.setItem('dead_sector_survivor_roster', JSON.stringify(profiles));
      this.survivorRosterError.set('');
    } catch (error) {
      this.survivorRosterError.set(
        error instanceof Error
          ? `No se pudieron guardar los perfiles: ${error.message}`
          : 'No se pudieron guardar los perfiles de supervivientes.',
      );
    }
  }

  private createMap(): Zone[] {
    const zones: Zone[] = [];
    let spawnOrder = 0;

    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        const isBuilding =
          (x === 1 && y === 1) ||
          (x === 2 && y === 1) ||
          (x === 1 && y === 2) ||
          (x === 2 && y === 2);

        const id = `z-${x}-${y}`;
        const type = x === 3 && y === 3 ? 'EXIT' : isBuilding ? 'BUILDING' : 'STREET';
        const isSpawnZone = (x === 0 && y === 0) || (x === 3 && y === 0);
        zones.push({
          id,
          x,
          y,
          type,
          noiseTokens: 0,
          hasObjective: x === 3 && y === 1,
          isSpawnZone,
          ...(isSpawnZone ? { spawnOrder: ++spawnOrder } : {}),
          ...(type === 'BUILDING'
            ? { hasSearchChest: true, isChestSearched: false }
            : {}),
          isRevealed:
            type !== 'BUILDING' || STARTING_SURVIVOR_BUILDING_ZONE_IDS.has(id),
          hasSpawned:
            type === 'BUILDING' && STARTING_SURVIVOR_BUILDING_ZONE_IDS.has(id),
          connections: [],
        });
      }
    }

    for (const zone of zones) {
      const neighbors = zones.filter(
        (candidate) =>
          (candidate.x === zone.x && Math.abs(candidate.y - zone.y) === 1) ||
          (candidate.y === zone.y && Math.abs(candidate.x - zone.x) === 1),
      );

      zone.connections = neighbors.map((neighbor) => {
        const isBuildingDoor =
          zone.type === 'BUILDING' || neighbor.type === 'BUILDING';
        const isSpecificDoor =
          (zone.id === 'z-1-1' && neighbor.id === 'z-1-2') ||
          (zone.id === 'z-2-1' && neighbor.id === 'z-3-1');

        return {
          targetZoneId: neighbor.id,
          hasDoor: isBuildingDoor || isSpecificDoor,
          isDoorOpen: false,
        };
      });
    }

    return zones;
  }
}
