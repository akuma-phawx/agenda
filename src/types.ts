/** A slot is empty ('free'), to do, done or missed. */
export type Status = 'free' | 'pending' | 'done' | 'missed';

export interface Slot {
  text: string;
  status: Status;
  /** Set when a repeating item put it here (id of the Recurring rule). */
  rid?: string;
}

/** Something that repeats on certain weekdays ("20:00 💪 workout" every Mon/Wed/Fri). */
export interface Recurring {
  id: string;
  text: string;
  days: number[]; // 0 = Monday … 6 = Sunday
  from: string; // YYYY-MM-DD
  until: string | null;
  paused: boolean;
  /** Last date already filled in; days after it get filled as they come within reach. */
  filledUntil: string;
}

/** A typical day in one tap ("office day": 09:00 commute, 10:15 office, 19:00 gym). */
export interface Template {
  id: string;
  name: string;
  items: string[]; // up to 5
}

/** Number of things you can plan per day. */
export const SLOTS = 5;

export interface Day {
  loc: string;
  kg: number | null;
  /** No weigh-in on purpose ("skip today"). Only set while kg is empty. */
  kgSkip?: boolean;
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
  /** Count how often a word shows up done in the agenda ("workout" 12× per month). */
  track?: { word: string; target: number; per: 'week' | 'month' } | null;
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
  /** @deprecated Christmas gifts were removed. Kept so older backups and synced data still load. */
  gifts: Gift[];
  birthdays: Birthday[];
  travel: Travel;
  owed: Owed[];
  recurring: Recurring[];
  /** @deprecated Day templates were removed (Nova plans days now). Kept so older backups and synced data still load. */
  templates: Template[];
  /** What Nova knows about you: answers from Get started + facts saved in conversation. */
  profile: Profile;
  /** Things answered once a day (kept it or slipped), with their history. */
  habits: Habit[];
  /** The savings plan: targets, what is meant to bring the money in, and the balance noted along the way. */
  savings: Savings;
}

/** An amount to have saved by the end of a month. */
export interface SavingsTarget {
  id: string;
  amount: number;
  by: string; // YYYY-MM
  note: string;
}

/** One thing in the plan that brings money in (or takes it out, as a minus amount). */
export interface SavingsLine {
  id: string;
  name: string;
  kind: 'monthly' | 'once';
  amount: number;
  /** monthly: the first month it counts ('' = from now on). once: the month it happens. YYYY-MM */
  from: string;
  /** monthly: the last month it counts ('' = no end). */
  until: string;
  note: string;
  /** Left out of the sums for now, to see what the plan does without it. */
  off?: boolean;
}

export interface Savings {
  targets: SavingsTarget[];
  lines: SavingsLine[];
  /** What was saved in total on a date: YYYY-MM-DD → amount. */
  log: Record<string, number>;
  /** Expected growth a year, in percent (interest, investments). */
  rate: number;
}

/**
 * A habit you answer once a day: "no alcohol", "read 20 minutes". The name is yours and only ever shown in the app.
 * `log` holds one entry per answered day (1 = kept it, 0 = slipped); a day without an entry hasn't been answered.
 */
export interface Habit {
  id: string;
  name: string;
  /** YYYY-MM-DD: the first day it counts. Earlier days are never asked about. */
  since: string;
  log: Record<string, 0 | 1>;
}

/** A fixed part of every day set aside for a meal ("lunch" from 12:00 to 14:00). */
export interface Meal {
  id: string;
  name: string;
  from: string; // HH:MM
  to: string; // HH:MM, later than from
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
  /** Meal windows, the same every day. An empty list switches them off. */
  meals: Meal[];
  /**
   * false hides Nova's chat in the app: the orb, the panel and every button that opens a conversation.
   * Missing means shown. What Nova does on its own (the briefing, sorting mail, reading a failed deploy) carries on.
   */
  novaChat?: boolean;
}

/** Life areas for Get started and Nova's profile. */
export type ProfileArea =
  | 'me' | 'family' | 'people' | 'work' | 'money' | 'home' | 'health' | 'hobbies'
  | 'food' | 'travel' | 'routines' | 'goals' | 'values' | 'nova';

/** Something Nova learned in conversation ("Has a younger sister, Maria, in Athens"). */
export interface ProfileFact {
  id: string;
  area: ProfileArea;
  text: string;
  at: string; // YYYY-MM-DD
}

export interface Profile {
  /** Get started answers, by question id (see profile.ts). */
  answers: Record<string, string>;
  facts: ProfileFact[];
}
