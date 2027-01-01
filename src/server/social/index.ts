import type { Platform } from "@/lib/social";
import { instagram } from "./instagram";
import { tiktok } from "./tiktok";
import type { Provider } from "./types";
import { youtube } from "./youtube";

export const PROVIDERS: Record<Platform, Provider> = { youtube, tiktok, instagram };
