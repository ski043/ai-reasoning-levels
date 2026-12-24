const paths: Record<string, string> = {
  play: 'M7 4.5v15l13-7.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  start: 'M6 5v14M19 5l-9 7 9 7z',
  end: 'M18 5v14M5 5l9 7-9 7z',
  back: 'M15 6l-7 6 7 6',
  forward: 'M9 6l7 6-7 6',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 016 6',
  redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 00-6 6',
  split: 'M12 3v18M8 8l-4 4 4 4M16 8l4 4-4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  magnet: 'M6 4v8a6 6 0 0012 0V4M6 8h4M14 8h4M10 4v8a2 2 0 004 0V4',
  snap: 'M12 3v18M3 8h5v8H3M21 8h-5v8h5',
  copy: 'M8 8h11v12H8zM5 16V4h11',
  detach: 'M4 14h4l5 4V6L8 10H4zM17 9l4 6M21 9l-4 6',
  freeze: 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9',
  marker: 'M6 4h12v11l-6 5-6-5z',
  silence: 'M3 12h3M9 6v12M13 10v4M17 12h4',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  media: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  shapes: 'M4 4h7v7H4zM17 13.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM17 3l4 7h-8zM4 20l3.500-7 3.500 7z',
  transition: 'M4 5h9l-6 14H4zM20 19h-9l6-14h3z',
  looks: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18M12 8l7-1M12 13l9 0M12 17l6 1',
  captions: 'M3 5h18v14H3zM6 12h5M13 12h5M6 15.500h8M16 15.500h2',
  record: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3M8 21h8',
  upload: 'M12 16V4M7 9l5-5 5 5M4 17v3h16v-3',
  download: 'M12 4v12M7 11l5 5 5-5M4 17v3h16v-3',
  search: 'M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20',
  zoomin: 'M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20M10.500 8v5M8 10.500h5',
  zoomout: 'M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20M8 10.500h5',
  fit: 'M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4M8 12h8',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  loop: 'M17 3l3 3-3 3M4 11V9a3 3 0 013-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 01-3 3H4',
  keyboard: 'M3 6h18v12H3zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10',
  folder: 'M3 6h6l2 2h10v11H3z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10.500a3 3 0 100 6 3 3 0 000-6z',
  check: 'M5 12l5 5L19 7',
  diamond: 'M12 4l8 8-8 8-8-8z',
};

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  const solid = name === 'play' || name === 'pause';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={solid ? 'currentColor' : 'none'} stroke="currentColor" stroke-width={solid ? 0 : 1.8} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
