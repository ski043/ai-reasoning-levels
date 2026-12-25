// A part of the editor that fails to draw is replaced by a short message, instead of taking
// the whole editor, and what is open in it, down with it.
import { Component } from 'react';
import type { ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** shown in place of the part that failed; `again` draws it anew */
  fallback(again: () => void, error: Error): ReactNode;
  onError?(error: Error): void;
}

export class Boundary extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error) {
    this.props.onError?.(error);
  }

  again = () => this.setState({ error: null });

  render() {
    return this.state.error ? this.props.fallback(this.again, this.state.error) : this.props.children;
  }
}
