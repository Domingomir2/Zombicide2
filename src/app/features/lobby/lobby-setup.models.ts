import type { MissionDefinition } from '../../core/models/multiplayer.models';

export type MissionCatalogTab = 'OFFICIAL' | 'CUSTOM';

export interface LobbySetupView {
  isAuthenticated: boolean;
  isSuperAdmin: boolean;
  authBusy: boolean;
  email: string;
  password: string;
  playerName: string;
  selectedMissionId: string;
  missions: MissionDefinition[];
  missionCatalogTab: MissionCatalogTab;
  missionSyncMessage: string;
  isSyncingMissions: boolean;
  missionSearchQuery: string;
  officialMissions: MissionDefinition[];
  customMissions: MissionDefinition[];
  busy: boolean;
  isConfigured: boolean;
  errorMessage: string;
  roomCodeInput: string;
  hasSavedGame: boolean;
}

export type LobbySetupAction =
  | { type: 'sign-in' }
  | { type: 'sign-up' }
  | { type: 'sign-out' }
  | { type: 'update-email'; event: Event }
  | { type: 'update-password'; event: Event }
  | { type: 'update-player-name'; event: Event }
  | { type: 'update-room-code'; event: Event }
  | { type: 'update-mission'; event: Event }
  | { type: 'update-mission-search'; event: Event }
  | { type: 'clear-mission-search' }
  | { type: 'mission-catalog-tab'; tab: MissionCatalogTab }
  | { type: 'sync-official-missions' }
  | { type: 'create-mission' }
  | { type: 'show-mission-briefing' }
  | { type: 'select-catalog-mission'; mission: MissionDefinition }
  | { type: 'show-mission-details'; mission: MissionDefinition }
  | { type: 'edit-official-mission'; mission: MissionDefinition }
  | { type: 'clone-mission'; mission: MissionDefinition }
  | { type: 'edit-mission'; mission: MissionDefinition }
  | { type: 'join-game'; roomCode: string }
  | { type: 'open-games-error'; error: unknown }
  | { type: 'create-room' }
  | { type: 'start-local-game' }
  | { type: 'continue-local-game' }
  | { type: 'entered-board' };
