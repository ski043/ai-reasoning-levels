// Short messages in the corner.

import { create } from 'zustand';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'success';
  action?: { label: string; run: () => void };
}

export const useToasts = create<{ list: Toast[]; dismiss: (id: number) => void }>((set, get) => ({
  list: [],
  dismiss: (id) => set({ list: get().list.filter((t) => t.id !== id) }),
}));

let next = 1;

export function toast(text: string, kind: Toast['kind'] = 'info', ms = 4500, action?: Toast['action']): void {
  const id = next++;
  useToasts.setState((s) => ({ list: [...s.list.filter((t) => t.text !== text).slice(-3), { id, text, kind, action }] }));
  setTimeout(() => useToasts.getState().dismiss(id), ms);
}
