export type ThemeChoice = 'system' | 'light' | 'dark';

/** Whether the page should be dark for a saved choice and the system preference. */
export const isDark = (choice: ThemeChoice, systemDark: boolean) => choice === 'dark' || (choice === 'system' && systemDark);

export const parseChoice = (value: string | null): ThemeChoice => (value === 'light' || value === 'dark' ? value : 'system');
