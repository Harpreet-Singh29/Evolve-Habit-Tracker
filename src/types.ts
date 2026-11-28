/** Domain model. All habit/entry types live here. */

export type Schedule =
  | { type: 'daily' }
  | { type: 'weekdays'; days: number[] } // 0 = Sunday .. 6 = Saturday (local)
  | { type: 'timesPerWeek'; target: number; days?: number[] }; // target: 1..7; days optional

/** Kick Starter media item types */
export type KickStarterMediaType = 'image' | 'audio' | 'video' | 'text';

export interface KickStarterMedia {
  id: string;
  type: KickStarterMediaType;
  /** Filesystem path (Android) or IndexedDB key (web) */
  storageKey: string;
  /** Base64 data URL for image/audio/video, or plain text for text type (optional, for small files) */
  data?: string;
  /** Optional label/description for the media item */
  label?: string;
  /** File size in bytes */
  size?: number;
  /** MIME type */
  mimeType?: string;
}

/** A single Kick Starter source — a collection of media items shown together */
export interface KickStarterSource {
  id: string;
  name: string; // User-defined name for the source
  media: KickStarterMedia[];
  createdAt: string; // YYYY-MM-DD (local)
}

export interface Habit {
  id: string;
  name: string;
  icon: string; // single emoji / short glyph
  color: string; // hex
  schedule: Schedule;
  /** "HH:mm" local time — stored now, unused until the reminders phase. */
  reminder?: string;
  createdAt: string; // YYYY-MM-DD (local)
  archived: boolean;
}

export interface Entry {
  habitId: string;
  date: string; // YYYY-MM-DD (local) — NEVER a UTC timestamp
  done: boolean;
  completedAt?: string; // ISO timestamp for audit/merge only
}

export interface Task {
  id: string;
  title: string;
  dueDate: string; // YYYY-MM-DD (local)
  dueTime?: string; // "HH:mm" local, optional
  done: boolean;
  createdAt: string; // YYYY-MM-DD (local)
  completedAt?: string; // ISO timestamp for audit/merge only
}

export interface Backup {
  app: 'evolve';
  version: 1;
  exportedAt: string;
  habits: Habit[];
  entries: Entry[];
  tasks: Task[];
  kickStarters?: KickStarterSource[];
}
