export type ViewpointId =
  | "lounge"
  | "window"
  | "balcony"
  | "redButton"
  | "bed"
  | "concierge";

export type InteractiveKind =
  | "lightSwitch"
  | "balconyDoors"
  | "redButton"
  | "concierge"
  | "turntable"
  | "telescope"
  | "champagne";

export interface HoveredTarget {
  kind: InteractiveKind;
  label: string;
  hint: string;
}

export interface RoomUiState {
  lightsOn: boolean;
  doorsOpen: boolean;
  onBalcony: boolean;
  musicPlaying: boolean;
  audioMuted: boolean;
  telescopeActive: boolean;
  midnightActive: boolean;
  midnightCount: number;
  clockDisplay: string;
  activeViewpoint: ViewpointId | null;
  hovered: HoveredTarget | null;
}

export interface RoomEngineCallbacks {
  onStateChange: (state: RoomUiState) => void;
  onOpenBooking: () => void;
}
