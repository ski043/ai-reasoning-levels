// Sound effects the server can synthesise (POST /api/media/generate {kind:'sfx'}).
export const SFX: { id: string; label: string; group: string }[] = [
  { id: 'whoosh', label: 'Whoosh', group: 'Transitions' },
  { id: 'swoosh-fast', label: 'Fast swipe', group: 'Transitions' },
  { id: 'riser', label: 'Riser', group: 'Transitions' },
  { id: 'impact', label: 'Impact', group: 'Hits' },
  { id: 'boom', label: 'Deep boom', group: 'Hits' },
  { id: 'pop', label: 'Pop', group: 'Interface' },
  { id: 'click', label: 'Click', group: 'Interface' },
  { id: 'ding', label: 'Ding', group: 'Interface' },
  { id: 'notification', label: 'Notification', group: 'Interface' },
  { id: 'keyboard', label: 'Typing', group: 'Interface' },
  { id: 'camera', label: 'Camera shutter', group: 'Foley' },
  { id: 'glitch', label: 'Glitch', group: 'Foley' },
  { id: 'lofi-beat', label: 'Lo-fi beat (30 s)', group: 'Music' },
  { id: 'ambient-pad', label: 'Ambient pad (30 s)', group: 'Music' },
  { id: 'upbeat', label: 'Upbeat pulse (30 s)', group: 'Music' },
];
