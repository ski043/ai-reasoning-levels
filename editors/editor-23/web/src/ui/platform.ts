export const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
/** the command key as written on this computer */
export const MOD = MAC ? '⌘' : 'Ctrl+';
export const SHIFT = MAC ? '⇧' : 'Shift+';
export const ALT = MAC ? '⌥' : 'Alt+';
export const DEL = MAC ? '⌫' : 'Del';
export const hasMod = (e: { metaKey: boolean; ctrlKey: boolean }) => (MAC ? e.metaKey : e.ctrlKey);
