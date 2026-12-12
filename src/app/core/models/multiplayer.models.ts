import type { ActiveTrapChallenge, DroppedKeyItem, Zone } from './board.models';
import type { Weapon } from './card.models';
import type {
  Skill,
  Survivor,
  Zombie,
  ZombieAbilityId,
} from './entity.models';
import type { SurvivorSkillTree } from './entity.models';
import type { SurvivorMatchStats } from './entity.models';
import type { ActiveMissionNote, CombatLogEntry, DangerLevel, GameStatus, InitialZombiePlacement, MissionMeta, MissionNote, MissionVictoryRules, PendingObjectiveChoice, UnlockedColors, Vehicle, ZombieType } from './game.models';

export interface MissionDefinition {
  id: string;
  missionKey: string;
  name: string;
  description: string;
  story?: string;
  objective?: string;
  difficulty?: DangerLevel;
  isPredefined: boolean;
  ownerEmail?: string;
  survivorCount: number;
  gridSize: number;
  boardBackgroundImage?: string;
  victoryRules?: MissionVictoryRules;
  exitStartsLocked?: boolean;
  notes?: MissionNote[];
  zones: Zone[];
  initialSurvivors: Survivor[];
  initialVehicles?: Vehicle[];
  startingZoneId?: string;
  initialSurvivorPositions?: string[];
  updatedAt?: string;
  allowedEnemyIds?: string[];
  initialZombies?: InitialZombiePlacement[];
}

export interface UserMissionRow {
  id: string;
  user_id: string;
  owner_email: string;
  mission_key: string;
  name: string;
  description: string;
  is_predefined: boolean;
  survivor_count: number;
  grid_size: number;
  mission_data: {
    objective?: string;
    difficulty?: DangerLevel;
    story?: string;
    zones: Zone[];
    initialSurvivors: Survivor[];
    initialVehicles?: Vehicle[];
    startingZoneId?: string;
    initialSurvivorPositions?: string[];
    boardBackgroundImage?: string;
    victoryRules?: MissionVictoryRules;
    exitStartsLocked?: boolean;
    notes?: MissionNote[];
    allowedEnemyIds?: string[];
    initialZombies?: InitialZombiePlacement[];
  };
  created_at: string;
  updated_at: string;
}

export interface SurvivorCatalogRow {
  id: string;
  name: string;
  role_title: string;
  story: string | null;
  max_hp: number;
  starting_weapon_id: string | null;
  pack_id: string;
  passive_traits: Skill[];
  skill_tree: SurvivorSkillTree;
  avatar_image: string | null;
  is_custom: boolean;
  updated_at: string;
}

export type SurvivorCatalogWrite = Omit<SurvivorCatalogRow, 'updated_at'>;

export interface ZombieCatalogRow {
  id: string;
  base_type: ZombieType;
  name: string;
  description: string;
  max_hp: number;
  actions_per_turn: number;
  min_damage_required: number;
  xp_reward: number;
  spawn_weight: number;
  special_abilities: ZombieAbilityId[];
  avatar_image: string | null;
  badge_color: string;
  is_built_in: boolean;
  updated_by: string | null;
  updated_at: string;
}

export type ZombieCatalogWrite = Omit<ZombieCatalogRow, 'updated_at' | 'updated_by'>;

export type UserMissionWrite = Omit<
  UserMissionRow,
  'id' | 'created_at' | 'updated_at'
>;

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

export interface PersistedGameState {
  survivors: Survivor[];
  zombies: Zombie[];
  zones: Zone[];
  equipmentDeck: Weapon[];
  discardPile?: Weapon[];
  combatLog: CombatLogEntry[];
  zombieStock: Record<ZombieType, number>;
  objectiveCollected: boolean;
  missionMeta: MissionMeta | null;
  unlockedColors?: UnlockedColors;
  status: GameStatus;
  mission: {
    id: string;
    name: string;
    description: string;
    story?: string;
    objective: string;
    difficulty: DangerLevel;
    boardBackgroundImage?: string;
    survivorCount?: number;
    startingZoneId?: string;
    victoryRules?: MissionVictoryRules;
    exitStartsLocked?: boolean;
    notes?: MissionNote[];
    initialVehicles?: Vehicle[];
    allowedEnemyIds?: string[];
    initialZombies?: InitialZombiePlacement[];
  } | null;
  pendingFoundItem: Weapon | null;
  pendingFoundChoices?: Weapon[];
  isExitUnlocked: boolean;
  notes: MissionNote[];
  activeNoteModal: ActiveMissionNote | null;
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
  isFreeInventoryReorg?: boolean;
  defeatReason?: string;
  currentPhase: 'PLAYER_PHASE' | 'ZOMBIE_PHASE' | 'VICTORY' | 'DEFEAT';
  turnNumber: number;
  activeSurvivorId: string;
  turnOrder?: string[];
  vehicles: Vehicle[];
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
  {
    id: 'FIRST_VICTORY',
    name: 'Primera Extracción',
    description: 'Completa con éxito tu primera misión.',
    icon: '🚁',
  },
  {
    id: 'ZOMBIE_SLAYER_100',
    name: 'Exterminador',
    description: 'Elimina 100 o más zombis acumulados.',
    icon: '💀',
  },
  {
    id: 'ABOMINATION_HUNTER',
    name: 'Cazador de Abominaciones',
    description: 'Abate al menos una Abominación.',
    icon: '👹',
  },
  {
    id: 'UNTOUCHABLE_SURVIVOR',
    name: 'Superviviente Intocable',
    description: 'Gana una misión completa sin recibir ningún punto de daño.',
    icon: '🛡️',
  },
  {
    id: 'TEAM_MVP_3',
    name: 'Leyenda del Sector',
    description: 'Sé elegido MVP del equipo en 3 o más partidas.',
    icon: '🏆',
  },
  {
    id: 'VETERAN_10',
    name: 'Veterano de Guerra',
    description: 'Participa en 10 o más misiones.',
    icon: '🎖️',
  },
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

export interface SupabaseGameRow {
  id?: string;
  room_code: string;
  version: number;
  players: PlayerAssignment[];
  state: PersistedGameState;
  updated_at?: string;
}

export type SyncStatus = 'IDLE' | 'SYNCING' | 'CONFLICT' | 'ERROR';
