// A small, forgiving client for the booking API of SPEC.md.
import { toISO } from './format';

export type BookingStatus = 'held' | 'confirmed' | 'waiting' | 'cancelled' | 'expired';

export interface Booking {
  id: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  totalPrice: number;
  status: BookingStatus;
  holdExpiresAt: string | null;
  refundAmount: number;
}

export interface RoomInfo {
  name: string;
  description: string;
  pricePerNight: number;
}

export interface Night {
  date: string;
  available: boolean;
}

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; lost: boolean };

const TIMEOUT_MS = 12_000;

// "Today" and hold countdowns follow the server's clock if this machine's clock is badly off.
let skew = 0;
export const serverNow = () => Date.now() + skew;
export const todayUTC = () => toISO(serverNow());

function noteServerClock(header: string | null) {
  if (!header) return;
  const server = Date.parse(header);
  if (Number.isNaN(server)) return;
  const difference = server - Date.now();
  skew = Math.abs(difference) > 5000 ? difference : 0;
}

async function request<T>(method: string, url: string, valid: (data: unknown) => boolean, body?: object): Promise<Result<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method,
      cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    noteServerClock(response.headers.get('date'));
    const data: unknown = await response.json().catch(() => null);
    if (response.ok && data !== null && valid(data)) return { ok: true, data: data as T };
    const message = (data as { error?: unknown } | null)?.error;
    return {
      ok: false,
      status: response.status,
      lost: false,
      error:
        typeof message === 'string' && message
          ? message
          : `The front desk could not answer just now (${response.status}). Please try again.`,
    };
  } catch {
    return { ok: false, status: 0, lost: true, error: 'The line to the front desk is down.' };
  } finally {
    clearTimeout(timer);
  }
}

const isBooking = (d: unknown) => typeof (d as Booking)?.id === 'string' && typeof (d as Booking)?.status === 'string';
const one = (id: string) => `/api/bookings/${encodeURIComponent(id)}`;

export const api = {
  room: () => request<RoomInfo>('GET', '/api/room', (d) => typeof (d as RoomInfo).pricePerNight === 'number'),
  availability: (from: string, to: string) =>
    request<{ nights: Night[] }>('GET', `/api/availability?from=${from}&to=${to}`, (d) =>
      Array.isArray((d as { nights?: unknown }).nights),
    ),
  list: () =>
    request<{ bookings: Booking[] }>('GET', '/api/bookings', (d) => Array.isArray((d as { bookings?: unknown }).bookings)),
  get: (id: string) => request<Booking>('GET', one(id), isBooking),
  create: (body: { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean }) =>
    request<Booking>('POST', '/api/bookings', isBooking, body),
  confirm: (id: string) => request<Booking>('POST', `${one(id)}/confirm`, isBooking),
  move: (id: string, body: { checkIn: string; checkOut: string }) => request<Booking>('PATCH', one(id), isBooking, body),
  cancel: (id: string) => request<Booking>('DELETE', one(id), isBooking),
};
