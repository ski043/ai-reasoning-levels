// Why a microphone, camera or screen cannot be used, in words that help.
export type Source = 'microphone' | 'camera' | 'screen';

/** Browsers only hand out microphones and cameras on this computer itself or over an encrypted connection. */
export function unavailable(source: Source): string | null {
  if (!window.isSecureContext) return `Recording works only on this computer (localhost) or over https. Open Rushes there to use the ${source}.`;
  const has = source === 'screen' ? !!navigator.mediaDevices?.getDisplayMedia : !!navigator.mediaDevices?.getUserMedia;
  return has ? null : source === 'screen' ? 'This browser cannot record the screen. Chrome, Edge and Firefox on a computer can.' : `This browser cannot use the ${source}.`;
}

/** null: people changed their mind, which needs no message. */
export function problemOf(e: unknown, source: Source): string | null {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' && source === 'screen') return null;
  if (name === 'NotAllowedError' || name === 'SecurityError') return `Rushes may not use the ${source}. Allow it at the left of the address bar, then try again. If it is allowed there, look at the privacy settings of your computer.`;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${source} was found. Connect one, then try again.`;
  if (name === 'NotReadableError' || name === 'AbortError') return `The ${source} did not start. Another program may be using it. Close that one, then try again.`;
  return `The ${source} could not be used. ${e instanceof Error ? e.message : ''}`.trim();
}

/** Whether the browser will not ask first. */
export async function isAllowed(source: 'microphone' | 'camera'): Promise<boolean> {
  try { return (await navigator.permissions.query({ name: source as PermissionName })).state === 'granted'; } catch { return false; }
}
