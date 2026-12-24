"use client";

import { Component, type ReactNode } from "react";

/** If a panel breaks, only the panel closes. The room and everything in it stays. */
export class Guard extends Component<{ children: ReactNode; onBreak(): void }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  componentDidCatch() {
    this.props.onBreak();
  }

  render() {
    return this.state.broken ? null : this.props.children;
  }
}
