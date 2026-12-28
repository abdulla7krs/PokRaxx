// @group Constants : Theme storage and supported values
export const THEME_STORAGE_KEY = 'ezpm2gui-theme';
export const ACCENT_STORAGE_KEY = 'theme';
export const ACCENT_CHANGED_EVENT = 'ezpm2gui-accent-changed';
export type AppTheme = 'dark' | 'light';
export type AccentColor = 'blue' | 'purple' | 'green' | 'orange';

// @group Constants : the highlight colour (chosen page, tabs, switches, lines in charts). Darker on the light look, so it stays readable
const ACCENTS: Record<AccentColor, { dark: string; light: string }> = {
  blue: { dark: '#45d0e6', light: '#0b5e75' },
  purple: { dark: '#beacff', light: '#583eb8' },
  green: { dark: '#7be08f', light: '#1d6b2c' },
  orange: { dark: '#ffb26b', light: '#8f4409' },
};

// @group Utilities : Theme preference normalization
export function normalizeThemePreference(value: string | null | undefined): AppTheme {
  return value === 'light' ? 'light' : 'dark';
}

export function isDarkTheme(theme: AppTheme): boolean {
  return theme === 'dark';
}

export function getThemePreference(isDarkMode: boolean): AppTheme {
  return isDarkMode ? 'dark' : 'light';
}

// @group Utilities : Accent preference normalization
export function normalizeAccentColor(value: string | null | undefined): AccentColor {
  if (value === 'purple' || value === 'green' || value === 'orange') return value;
  return 'blue';
}

// @group Look : what the owner chose on this device. "auto" follows the device itself, which many people let go dark in the evening.
export type Look = AppTheme | 'auto';
export type TextSize = 'normal' | 'large' | 'larger';
export const LOOK_CHANGED_EVENT = 'ez-look-changed', TEXT_SIZE_KEY = 'ez-text-size';
const SIZES: Record<TextSize, string> = { normal: '100%', large: '108%', larger: '118%' };
const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
export const getLook = (): Look => { const v = read(THEME_STORAGE_KEY); return v === 'light' || v === 'auto' ? v : 'dark'; };
export const getTextSize = (): TextSize => { const v = read(TEXT_SIZE_KEY); return v === 'large' || v === 'larger' ? v : 'normal'; };
export const deviceIsDark = (): boolean => typeof window.matchMedia !== 'function' || !window.matchMedia('(prefers-color-scheme: light)').matches;
export const lookIsDark = (look: Look): boolean => (look === 'auto' ? deviceIsDark() : look === 'dark');
export const applyTextSize = () => { document.documentElement.style.fontSize = SIZES[getTextSize()]; };
export function setLook(key: string, value: string): void { try { localStorage.setItem(key, value); } catch { /* storage closed: it counts until the page is left */ } window.dispatchEvent(new Event(LOOK_CHANGED_EVENT)); }

export const accentHex = (accentColor: AccentColor, theme: AppTheme = 'dark'): string => ACCENTS[accentColor][theme];
