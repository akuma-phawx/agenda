// Types for quickadd.mjs (shared with the app).
export type Learned = Map<string, Map<string, number>>;
export type QuickResult = {
  date: string | null;
  time: string | null;
  text: string;
  emoji: string;
  choices: string[];
  explicitDate: boolean;
  dateWords: string;
  full: string;
};
export function parseQuick(input: string, opts?: { today?: string; nowMins?: number; history?: string[]; learned?: Learned | null }): QuickResult;
export function learnEmoji(history: string[]): Learned;
export function emojiFor(text: string, learned?: Learned | null): string[];
export function leadingEmoji(text: string): string | null;
export function compose(emoji: string | null, time: string | null, text: string): string;
