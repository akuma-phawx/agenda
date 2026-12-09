/** A slot is empty ('free'), to do, done or missed. */
export type Status = 'free' | 'pending' | 'done' | 'missed';

export interface Slot {
  text: string;
  status: Status;
}

/** Number of things you can plan per day. */
export const SLOTS = 5;

export interface Day {
  loc: string;
  kg: number | null;
  slots: Slot[]; // always SLOTS long
}

export type MarkKind = 'off' | 'oncall' | 'holiday';

export type Priority = 'high' | 'medium' | 'low';
export type GoalStatus = 'preparing' | 'progress' | 'done';

export interface Goal {
  id: string;
  category: string;
  title: string;
  target: string; // YYYY-MM
  priority: Priority;
  status: GoalStatus;
  notes: string;
}

export interface BudgetItem {
  id: string;
  name: string;
  amount: number;
  note: string;
}

export interface BudgetGroup {
  id: string;
  name: string;
  items: BudgetItem[];
  /** Transfer is rounded up to the next €100 (like ABN Payments). */
  roundUp?: boolean;
  /** Gets whatever salary is left after the other groups (like Revolut). */
  remainder?: boolean;
}

export interface Budget {
  salary: number;
  payday: number;
  groups: BudgetGroup[];
}

export interface Tx {
  id: string;
  date: string; // YYYY-MM-DD
  kind: 'in' | 'out';
  amount: number;
  category: string;
  note: string;
}

export type HouseCalc = 'down' | 'deposit' | 'tax' | 'buffer';

export interface HouseItem {
  id: string;
  name: string;
  note: string;
  amount?: number;
  calc?: HouseCalc;
}

export interface House {
  price: number;
  mortgage: number;
  deedYear: number;
  starter: boolean;
  ownerOccupied: boolean;
  myMoney: number;
  items: HouseItem[];
}

/** Money someone owes me. */
export interface Owed {
  id: string;
  who: string;
  amount: number;
  note: string;
  since: string; // YYYY-MM-DD
  paid: string | null; // YYYY-MM-DD when paid back, null while open
}

export interface State {
  version: 2;
  days: Record<string, Day>;
  marks: Record<MarkKind, string[]>;
  goals: Goal[];
  budget: Budget;
  transactions: Tx[];
  house: House;
  settings: Settings;
  gifts: Gift[];
  birthdays: Birthday[];
  travel: Travel;
  owed: Owed[];
}

export interface Trip {
  id: string;
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD (inclusive)
  country: string; // flag-icons code: 'gr', 'jp', 'gb-eng'…
  cities: string; // "Osaka / Tokyo / Kyoto"
  note: string;
}

/** Per-country info that isn't derived from trips. */
export interface CountryInfo {
  home?: 1 | 2; // home country (1) / second home (2): not counted as visits
  baseVisits?: number; // visits before / outside the trip log
  baseCities?: string[]; // cities from before / outside the trip log
  bucket?: boolean; // on the bucket list
}

export interface Travel {
  trips: Trip[];
  countries: Record<string, CountryInfo>;
}

export interface Birthday {
  id: string;
  name: string;
  month: number; // 1–12
  day: number; // 1–31
  year: number | null; // birth year if known (for "turns 32")
  note: string;
  group?: BirthdayGroup; // missing on older entries = not set
}

export type BirthdayGroup = 'family' | 'friend' | 'colleague';

export type GiftKind = 'main' | 'fun' | 'shared' | 'gift';

export interface Gift {
  id: string;
  occasion: string; // e.g. "Christmas 2026"
  who: string;
  kind: GiftKind;
  note: string; // what it is
  bought: boolean;
}

export interface Settings {
  kgGoal: number | null;
}
