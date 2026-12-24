import { Component, lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
import { App } from './app/App';
import { Button, EmptyState, UIProvider } from './ui';

const Gallery = lazy(() => import('./app/Gallery').then((m) => ({ default: m.Gallery })));
const showGallery = new URLSearchParams(location.search).has('gallery');

/** Shown instead of a white page when something in the interface breaks. Everything is saved while editing. */
class Safety extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <EmptyState
        tone="error"
        title="Something in the editor broke"
        detail="Your project is saved. Load the page again to go on."
        action={<Button onClick={() => location.reload()}>Load again</Button>}
      />
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Safety>
      <UIProvider>{showGallery ? <Suspense><Gallery /></Suspense> : <App />}</UIProvider>
    </Safety>
  </StrictMode>,
);
