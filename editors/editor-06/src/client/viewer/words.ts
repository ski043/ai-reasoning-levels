// Short texts that appear in more than one place of the viewer.
export const zoomLabel = (zoom: number): string => `${Math.round(zoom * 100)} %`;
export const speedLabel = (rate: number): string => `${`${Math.round(rate * 100) / 100}`.replace('-', '\u2212')}\u00d7`;
