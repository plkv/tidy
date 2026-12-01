export type Health = "live" | "unknown" | "blocked" | "suspect" | "dead";
export type Bookmark = {
  id: string;
  url: string;
  capture_url: string;
  title: string;
  site_type: string | null;
  page_type: string | null;
  fonts: string[];
  fonts_locked: number;
  detected_fonts: string[];
  colors: { hex: string; role: string }[];
  description: string;
  created_at: number;
  source_id: string | null;
  source_collection_id: string | null;
  source_collection: string | null;
  sources: {
    sourceId?: string;
    collectionId?: string;
    collection?: string;
    createdAt?: number;
    promoted?: boolean;
    migrationReview?: boolean;
    promotedTo?: { category?: string; industry?: string };
  }[];
  archived_at: number | null;
  health: Health;
  http_status: number | null;
  screenshot: string | null;
  og_image_url: string | null;
  screenshot_at: number | null;
  next_screenshot_at: number;
  checked_at: number | null;
  next_check_at: number;
  health_error: string | null;
  capture_error: string | null;
  tag_error: string | null;
  tags_locked: number;
  site_type_locked: number;
  industry_locked: number;
  tags: { tag: string; source: string }[];
  jobs: { type: string; status: string; error: string | null }[];
};

export type Notice = { text: string; undo?: () => void } | null;
export type LibraryFilter = "all" | "dead" | "review";
export type Theme = "system" | "light" | "dark";

export type LibrarySettings = {
  recapture: "manual" | "scheduled";
  healthChecks: "quarterly" | "off";
};
export type SettingsState = {
  settings: LibrarySettings;
  usage: { browserSeconds: number; neurons: number; imageBytes: number };
  limits: { browserSeconds: number; neurons: number; imageBytes: number };
};
export type View = "library" | "settings" | "kit";
