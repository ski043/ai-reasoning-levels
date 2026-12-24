"use client";

import type { Booking, Night, RoomInfo } from "@/lib/booking/types";

export type { Booking, Night, RoomInfo };

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("The front desk is not answering. Please try again in a moment.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "Something went wrong. Please try again.");
  return data as T;
}

const id = (value: string) => encodeURIComponent(value);

export const api = {
  room: () => call<RoomInfo>("GET", "/api/room"),
  availability: (from: string, to: string) =>
    call<{ nights: Night[] }>("GET", `/api/availability?from=${from}&to=${to}`).then((r) => r.nights),
  bookings: () => call<{ bookings: Booking[] }>("GET", "/api/bookings").then((r) => r.bookings),
  create: (body: { guestName: string; checkIn: string; checkOut: string; hold?: boolean; waitlist?: boolean }) =>
    call<Booking>("POST", "/api/bookings", body),
  confirm: (bookingId: string) => call<Booking>("POST", `/api/bookings/${id(bookingId)}/confirm`),
  move: (bookingId: string, checkIn: string, checkOut: string) =>
    call<Booking>("PATCH", `/api/bookings/${id(bookingId)}`, { checkIn, checkOut }),
  cancel: (bookingId: string) => call<Booking>("DELETE", `/api/bookings/${id(bookingId)}`),
};

// ---- dates, always in UTC like the booking system

export const today = () => new Date().toISOString().slice(0, 10);

export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export const isDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

export const niceDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const money = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
