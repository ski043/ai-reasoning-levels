import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App.tsx';
import { seek, store, transport } from './store/editor.ts';
import { player } from './engine/player.ts';
import './styles.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// A handle for the browser console and the end-to-end tests.
(window as any).kerf = { store, transport, player, seek };
