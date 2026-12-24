import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { player } from './engine/index.ts';
import * as editor from './state/editor.ts';
import { fetchTapes, tellCutOff } from './state/library.ts';
import { openFromAddress } from './state/saving.ts';
import './styles/base.css';
import './styles/app.css';
import './styles/timeline.css';
import './styles/inspector.css';
import './styles/dialogs.css';

// Lets tests look inside. Nothing in the editor uses it.
(window as unknown as { kerf: unknown }).kerf = { player, editor };

void openFromAddress().then(() => {
  tellCutOff();
  void fetchTapes();
  setInterval(() => void fetchTapes(), 20_000);
});
createRoot(document.getElementById('app')!).render(<StrictMode><App /></StrictMode>);
