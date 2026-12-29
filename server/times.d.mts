// Types for times.mjs (shared with the app).
export type Timed = { mins: number; label: string; rest: string };
export function timeOf(text: string): Timed | null;
export const DEFAULT_DUR: number;
export const MINUTE_STEPS: number[];
export const MAX_DUR: number;
export const DUR_FROM: string;
export function validDur(n: unknown): n is number;
export function durOf(slot: { dur?: number } | null | undefined, date: string): number;
export function durText(n: number): string;
export function clock(mins: number): string;
export type Overlap = { date: string; i: number; text: string; from: string; to: string };
export function overlapsOn(days: Record<string, { slots: { text: string; status: string; dur?: number }[] }>, date: string): Map<number, Overlap[]>;
export function keepDurs<T>(next: T, prev: unknown): T;
