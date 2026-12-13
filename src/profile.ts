/**
 * Get started: everything Nova should know about you, by life area.
 * Answers are saved in state.profile.answers (by question id) and sync like the rest of your data.
 * Nova can also save what it learns in conversation as facts (state.profile.facts).
 */
import { mutate, uid } from './store';
import { today } from './dates';
import type { Profile, ProfileArea, State } from './types';

export type Question = { id: string; q: string; hint?: string; long?: boolean };
export type Area = { id: ProfileArea; name: string; emoji: string; blurb: string; qs: Question[] };

export const AREAS: Area[] = [
  {
    id: 'me', name: 'About me', emoji: '🪐', blurb: 'The basics: who you are and where you come from.',
    qs: [
      { id: 'me.name', q: 'What should Nova call you?', hint: 'Name, nickname, or both' },
      { id: 'me.birthday', q: 'When were you born, and where?' },
      { id: 'me.home', q: 'Where do you live now, and since when?' },
      { id: 'me.origin', q: 'Where are you from, and what ties you to it?', long: true },
      { id: 'me.languages', q: 'Which languages do you speak, and how well?' },
      { id: 'me.story', q: 'Tell your life story in a few lines: the big chapters so far.', long: true },
      { id: 'me.describe', q: 'How would your closest friends describe you?', long: true },
      { id: 'me.proud', q: 'What are you most proud of?', long: true },
      { id: 'me.now', q: 'What is going on in your life right now?', hint: 'The big things on your mind these weeks', long: true },
    ],
  },
  {
    id: 'family', name: 'Family', emoji: '🏡', blurb: 'The people you come from and the people you live with.',
    qs: [
      { id: 'family.partner', q: 'Do you have a partner? Tell Nova about them.', hint: 'Name, how long together, what they do, what they love', long: true },
      { id: 'family.parents', q: 'Your parents: names, where they live, how you get along.', long: true },
      { id: 'family.siblings', q: 'Brothers and sisters: names, ages, where they are, what they do.', long: true },
      { id: 'family.kids', q: 'Kids, or plans for kids?' },
      { id: 'family.extended', q: 'Grandparents, cousins, in-laws worth knowing about?', long: true },
      { id: 'family.pets', q: 'Any pets?' },
      { id: 'family.contact', q: 'How often do you talk to or see your family? Would you like it to be more?', long: true },
      { id: 'family.traditions', q: 'Family traditions: holidays, name days, summers, food.', long: true },
    ],
  },
  {
    id: 'people', name: 'Friends & people', emoji: '🤝', blurb: 'Friends, colleagues, and the people who matter.',
    qs: [
      { id: 'people.close', q: 'Who are your closest friends? A line about each.', long: true },
      { id: 'people.groups', q: 'Friend groups: where each is from and what you do together.', long: true },
      { id: 'people.work', q: 'Colleagues you work closely with or want to keep in touch with.', long: true },
      { id: 'people.mentors', q: 'People you look up to or learn from.' },
      { id: 'people.reconnect', q: 'Anyone you have lost touch with but would like to reconnect with?' },
      { id: 'people.social', q: 'How social are you? How much time with people versus alone feels right?', long: true },
    ],
  },
  {
    id: 'work', name: 'Work & career', emoji: '💼', blurb: 'What you do, how you like to work, where you are heading.',
    qs: [
      { id: 'work.role', q: 'Your current job: company, role, team, and since when.' },
      { id: 'work.day', q: 'What does a normal work week look like?', hint: 'Office or home days, on-call, meetings, focus time', long: true },
      { id: 'work.stack', q: 'Your skills and tools: what you are great at, what you are learning.', long: true },
      { id: 'work.history', q: 'Your career so far: previous jobs and studies.', long: true },
      { id: 'work.likes', q: 'What do you enjoy most about your work, and what drains you?', long: true },
      { id: 'work.next', q: 'Where do you want your career to go in 1, 3 and 5 years?', long: true },
      { id: 'work.side', q: 'Side projects and businesses: what you are building or dreaming of.', long: true },
      { id: 'work.manager', q: 'Your manager and how you work together.' },
    ],
  },
  {
    id: 'money', name: 'Money', emoji: '💶', blurb: 'The full picture, so Nova can help you plan. Private to you.',
    qs: [
      { id: 'money.income', q: 'Your income: salary, bonus, holiday pay, anything on the side.', long: true },
      { id: 'money.fixed', q: 'Fixed monthly costs: rent or mortgage, insurance, subscriptions, loans.', long: true },
      { id: 'money.accounts', q: 'Your accounts and what each is for.', hint: 'e.g. ABN for bills, Revolut for spending, savings at…', long: true },
      { id: 'money.savings', q: 'Savings and investments today, roughly.', long: true },
      { id: 'money.debts', q: 'Any debts or loans? Amounts and terms.', long: true },
      { id: 'money.goals', q: 'Money goals: what you are saving for and by when.', long: true },
      { id: 'money.habits', q: 'Your spending habits: where money goes that you would like to change.', long: true },
      { id: 'money.style', q: 'How do you feel about money and risk?', hint: 'Saver or spender, cautious or bold', long: true },
      { id: 'money.taxes', q: 'Anything about taxes, benefits or paperwork Nova should keep in mind?', hint: '30% ruling, tax returns, allowances…', long: true },
    ],
  },
  {
    id: 'home', name: 'Home & living', emoji: '🏠', blurb: 'Where and how you live, and where you want to live next.',
    qs: [
      { id: 'home.now', q: 'Your home now: type, area, who you live with, rent or own.', long: true },
      { id: 'home.search', q: 'Are you looking to buy or move? What exactly are you looking for?', long: true },
      { id: 'home.city', q: 'What do you love and dislike about where you live?', long: true },
      { id: 'home.future', q: 'Where do you see yourself living in five years?', hint: 'City, country, kind of place', long: true },
      { id: 'home.chores', q: 'Household routines: cleaning, groceries, laundry, who does what.', long: true },
    ],
  },
  {
    id: 'health', name: 'Health & body', emoji: '💪', blurb: 'Fitness, sleep and energy. Share only what you want Nova to use.',
    qs: [
      { id: 'health.fitness', q: 'How do you work out, and how often?', long: true },
      { id: 'health.goals', q: 'Health and fitness goals right now.', hint: 'Weight, strength, running, flexibility…', long: true },
      { id: 'health.sleep', q: 'Your sleep: when you go to bed and wake up, and how well you sleep.' },
      { id: 'health.energy', q: 'When in the day do you have the most and least energy?' },
      { id: 'health.care', q: 'Anything health-related Nova should keep in mind when planning?', hint: 'Optional', long: true },
      { id: 'health.mind', q: 'What helps you reset when you are stressed?', long: true },
    ],
  },
  {
    id: 'hobbies', name: 'Hobbies & interests', emoji: '🎨', blurb: 'What you do for fun and what you are curious about.',
    qs: [
      { id: 'hobbies.main', q: 'Your hobbies, and how much time you spend on each.', long: true },
      { id: 'hobbies.media', q: 'Favourite music, series, films, books, games, podcasts.', long: true },
      { id: 'hobbies.sports', q: 'Sports you play or follow, teams you support.' },
      { id: 'hobbies.learn', q: 'Things you want to learn or get better at.', long: true },
      { id: 'hobbies.weekend', q: 'Your perfect weekend, from Friday evening to Sunday night.', long: true },
    ],
  },
  {
    id: 'food', name: 'Food & taste', emoji: '🥐', blurb: 'What you love to eat, cook and drink.',
    qs: [
      { id: 'food.love', q: 'Favourite foods, dishes and cuisines.', long: true },
      { id: 'food.avoid', q: 'Anything you do not eat or drink? Allergies or dislikes?' },
      { id: 'food.cook', q: 'Do you cook? What are your go-to meals?', long: true },
      { id: 'food.places', q: 'Favourite restaurants, cafés and bars.', long: true },
      { id: 'food.coffee', q: 'Coffee, tea, drinks: how do you take them?' },
    ],
  },
  {
    id: 'travel', name: 'Travel', emoji: '✈️', blurb: 'How you like to travel and where you want to go.',
    qs: [
      { id: 'travel.style', q: 'Your travel style: city or nature, planned or spontaneous, hostel or hotel.', long: true },
      { id: 'travel.best', q: 'Best trips you have taken and why.', long: true },
      { id: 'travel.dream', q: 'Dream destinations and trips you want to do soon.', long: true },
      { id: 'travel.home', q: 'How often do you go back home, and when?' },
      { id: 'travel.practical', q: 'Practical stuff: home airport, favourite airlines, loyalty programmes.', long: true },
    ],
  },
  {
    id: 'routines', name: 'Routines & habits', emoji: '⏰', blurb: 'How your days run, and the habits you want to build.',
    qs: [
      { id: 'routines.morning', q: 'Your morning routine on a work day.', long: true },
      { id: 'routines.evening', q: 'Your evening routine.', long: true },
      { id: 'routines.week', q: 'Your weekly rhythm: fixed things on certain days.', hint: 'Gym on Mon/Wed, office on Tue/Thu, groceries on Sunday…', long: true },
      { id: 'routines.build', q: 'Habits you want to build.', long: true },
      { id: 'routines.break', q: 'Habits you want to break.', long: true },
      { id: 'routines.focus', q: 'How do you get things done best? Lists, time blocks, deadlines?', long: true },
    ],
  },
  {
    id: 'goals', name: 'Goals & dreams', emoji: '🌠', blurb: 'Where you want your life to go.',
    qs: [
      { id: 'goals.year', q: 'What would make the next 12 months a great year?', long: true },
      { id: 'goals.five', q: 'Where do you want to be in five years?', long: true },
      { id: 'goals.big', q: 'Big life dreams, however far away.', long: true },
      { id: 'goals.decisions', q: 'Big decisions you are weighing right now.', long: true },
      { id: 'goals.fears', q: 'What worries you or holds you back?', long: true },
    ],
  },
  {
    id: 'values', name: 'Values & personality', emoji: '🧭', blurb: 'What matters to you and how you tick.',
    qs: [
      { id: 'values.core', q: 'The values that matter most to you.', long: true },
      { id: 'values.happy', q: 'What makes you truly happy?', long: true },
      { id: 'values.annoy', q: 'What annoys you or drains your energy?', long: true },
      { id: 'values.decide', q: 'How do you make decisions: gut or analysis, fast or slow?', long: true },
      { id: 'values.beliefs', q: 'Anything about your beliefs, culture or faith you want Nova to respect?', hint: 'Optional', long: true },
    ],
  },
  {
    id: 'nova', name: 'How Nova helps', emoji: '✨', blurb: 'How you want Nova to talk to you and help.',
    qs: [
      { id: 'nova.tone', q: 'How should Nova talk to you?', hint: 'Witty butler, coach, friend, straight to the point…' },
      { id: 'nova.push', q: 'How hard should Nova push you on goals and habits?' },
      { id: 'nova.briefing', q: 'What do you want in your daily briefing?', long: true },
      { id: 'nova.never', q: 'Anything Nova should never do or bring up?', long: true },
      { id: 'nova.help', q: 'Where in your life would help make the biggest difference right now?', long: true },
    ],
  },
];

export const AREA_BY_ID = Object.fromEntries(AREAS.map((a) => [a.id, a])) as Record<ProfileArea, Area>;
export const isArea = (x: unknown): x is ProfileArea => typeof x === 'string' && x in AREA_BY_ID;
const QUESTION_BY_ID = Object.fromEntries(AREAS.flatMap((a) => a.qs.map((q) => [q.id, q])));
export const questionById = (id: string): Question | undefined => QUESTION_BY_ID[id];
export const areaOfQuestion = (id: string) => id.split('.')[0] as ProfileArea;

const filled = (p: Profile, id: string) => (p.answers[id] ?? '').trim() !== '';

/** Share of an area's questions answered (0–1). Facts learned in conversation count a little too. */
export const areaProgress = (p: Profile, area: Area) => {
  const answered = area.qs.filter((q) => filled(p, q.id)).length;
  return { answered, total: area.qs.length, facts: p.facts.filter((f) => f.area === area.id).length };
};
export const totalProgress = (p: Profile) => {
  const all = AREAS.flatMap((a) => a.qs);
  const n = all.filter((q) => filled(p, q.id)).length;
  return { answered: n, total: all.length, pct: Math.round((100 * n) / all.length) };
};
export const unanswered = (p: Profile, area: Area) => area.qs.filter((q) => !filled(p, q.id));

export const setAnswer = (id: string, text: string) =>
  mutate((s) => {
    if (text.trim()) s.profile.answers[id] = text;
    else delete s.profile.answers[id];
  });

export const addFact = (area: ProfileArea, text: string) =>
  mutate((s) => { s.profile.facts.push({ id: uid(), area, text: text.trim(), at: today() }); }, 'saved to your profile');

export const removeFact = (id: string) =>
  mutate((s) => { s.profile.facts = s.profile.facts.filter((f) => f.id !== id); }, 'removed from your profile');

/** Everything Nova knows, as text for its context, grouped by area. */
export function profileText(s: State) {
  const p = s.profile;
  const out: string[] = [];
  const empty: string[] = [];
  for (const a of AREAS) {
    const lines = [
      ...a.qs.filter((q) => filled(p, q.id)).map((q) => `- [${q.id}] ${q.q} → ${p.answers[q.id].trim()}`),
      ...p.facts.filter((f) => f.area === a.id).map((f) => `- (fact ${f.id}, ${f.at}) ${f.text}`),
    ];
    if (lines.length) out.push(`${a.name}:\n${lines.join('\n')}`);
    else empty.push(a.name);
  }
  const t = totalProgress(p);
  return `${out.join('\n\n') || '(nothing yet)'}\n\nGet started: ${t.answered} of ${t.total} questions answered.` +
    (empty.length ? ` Areas with nothing yet: ${empty.join(', ')}.` : '');
}
