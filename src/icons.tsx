/**
 * Interface icons: one line-icon set (lucide) at one stroke weight, sized by font-size (1em).
 * Emojis are kept for things you type yourself (agenda items, notes) and for flags.
 */
import type { LucideIcon } from 'lucide-react';
import type { MarkKind, Status } from './types';
import { Briefcase as BriefcaseI, House as HouseI, PartyPopper as PartyI, Siren as SirenI, TreePalm as PalmI, Users as UsersI } from 'lucide-react';

export {
  AlarmClock, ArrowDown, ArrowRight, ArrowUp, Briefcase, CakeSlice as Cake, CalendarDays, ChartColumn, Check, ChevronLeft, ChevronRight,
  Cloud, CloudOff, Dumbbell, Flame, Gift, Globe, HandCoins, HardDrive, History, Hourglass, House, Laptop, ListChecks, MapPin,
  PartyPopper, PiggyBank, Plane, Plus, RefreshCw, Scale, Search, Settings, Siren, Sparkles, Sun, Target, TreePalm, TreePine,
  Trash2, TriangleAlert, Upload, Download, Users, Wallet, Wifi, WifiOff, X, Building2, Handshake, Heart, Luggage, Banknote,
  Smartphone, ShieldCheck, Package, Archive, Trophy, Unplug, ClipboardList, Flag, CircleSlash,
} from 'lucide-react';

/** An icon sized to the surrounding text. */
export const Ic = ({ i: I, className = '', label }: { i: LucideIcon; className?: string; label?: string }) => (
  <I className={`ic ${className}`} strokeWidth={1.9} aria-hidden={label ? undefined : true} aria-label={label} />
);

/**
 * The status of an agenda item, drawn: a dashed ring (to do), a filled mint ring with a tick (done),
 * a red ring with a cross (missed). Same footprint in every state so rows don't shift.
 */
export function StatusIcon({ status, size = 22 }: { status: Status; size?: number }) {
  return (
    <svg className={`sicon s-${status}`} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {status === 'done' && (<>
        <circle cx="12" cy="12" r="9.5" className="fill" />
        <path d="M7.6 12.3l3 3 5.9-6.2" className="mark" />
      </>)}
      {status === 'missed' && (<>
        <circle cx="12" cy="12" r="9" className="ring" />
        <path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6" className="mark" />
      </>)}
      {(status === 'pending' || status === 'free') && <circle cx="12" cy="12" r="8.6" className="ring" />}
    </svg>
  );
}

/** Day types: same icon everywhere. */
export const MARK_ICON: Record<MarkKind, LucideIcon> = { off: PalmI, oncall: SirenI, holiday: PartyI };
/** Birthday groups. */
export const GROUP_ICON = { family: HouseI, friend: UsersI, colleague: BriefcaseI } as const;
