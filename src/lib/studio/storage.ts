import { DEFAULT_BRAND } from "./draft";
import type { Brand, Design } from "./types";

// Saved in this browser only, until accounts and a database are added.
const BRAND_KEY = "usvisa.studio.brand";
const designKey = (itemId: string) => `usvisa.studio.design.${itemId}`;

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // Private window, or storage full (a large logo can do this).
  }
}

export const loadBrand = (): Brand => ({ ...DEFAULT_BRAND, ...read<Partial<Brand>>(BRAND_KEY) });
export const saveBrand = (brand: Brand): boolean => write(BRAND_KEY, brand);
export const loadDesign = (itemId: string): Design | null => read<Design>(designKey(itemId));
export const saveDesign = (design: Design): boolean => write(designKey(design.itemId), design);

export function clearDesign(itemId: string): void {
  try {
    window.localStorage.removeItem(designKey(itemId));
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}
