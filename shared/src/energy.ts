// Travel energy: restored from timestamps, with no timers. The stored value is what it was at updatedAt; the current value is always computed.

import { MINUTE } from "./clock";
import { statValue, type StatSource } from "./data";

export interface EnergyState {
  value: number;
  updatedAt: number;
}

export interface EnergyParams {
  max: number;
  regenMs: number;
}

export function regenMsFromMinutes(minutes: number, pctModifier = 0): number {
  return Math.max(MINUTE, Math.round(minutes * MINUTE * (1 + pctModifier)));
}

export function travelEnergyParams(src: StatSource): EnergyParams {
  return {
    max: statValue("travel_max", src),
    regenMs: regenMsFromMinutes(statValue("travel_regen_minutes", src), statValue("travel_regen_pct", src)),
  };
}

export function currentEnergy(s: EnergyState, p: EnergyParams, now: number): number {
  if (s.value >= p.max) return s.value;
  const gained = Math.floor(Math.max(0, now - s.updatedAt) / p.regenMs);
  return Math.min(p.max, s.value + gained);
}

export function msToNextPoint(s: EnergyState, p: EnergyParams, now: number): number | null {
  if (currentEnergy(s, p, now) >= p.max) return null;
  const elapsed = Math.max(0, now - s.updatedAt) % p.regenMs;
  return p.regenMs - elapsed;
}

export function msToFull(s: EnergyState, p: EnergyParams, now: number): number {
  const cur = currentEnergy(s, p, now);
  if (cur >= p.max) return 0;
  const next = msToNextPoint(s, p, now) ?? 0;
  return next + (p.max - cur - 1) * p.regenMs;
}

function settle(s: EnergyState, p: EnergyParams, now: number): EnergyState {
  const cur = currentEnergy(s, p, now);
  if (cur >= p.max) return { value: cur, updatedAt: now };
  const gained = cur - s.value;
  return { value: cur, updatedAt: s.updatedAt + gained * p.regenMs };
}

export function spendEnergy(s: EnergyState, p: EnergyParams, amount: number, now: number): EnergyState | null {
  const settled = settle(s, p, now);
  if (settled.value < amount) return null;
  const wasFull = settled.value >= p.max;
  return {
    value: settled.value - amount,
    updatedAt: wasFull ? now : settled.updatedAt,
  };
}

export function addEnergy(s: EnergyState, p: EnergyParams, amount: number, now: number): EnergyState {
  const settled = settle(s, p, now);
  return { value: settled.value + amount, updatedAt: settled.updatedAt };
}
