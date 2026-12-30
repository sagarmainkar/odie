// Every line icon in the app, by name, drawn from one set: Lucide (lucide-react, ISC licence). Each icon has a short name
// ("mail", "cal", "back"…); the visual blocks name theirs from the same list (odie/blocks/catalog.json "icons"), and
// saved chats keep those names, so a name never changes: only how it is drawn.
//
// One look everywhere: four sizes (12, 16, 20, 24 px, plus 32 for a play button over a picture), a 1.5 px line at
// every size (a 16 px icon and a 24 px one draw the same weight as the text beside them), round ends, currentColor,
// and hidden from screen readers unless given a label. components/Icon.tsx draws them.
import {
  ArrowDown, ArrowUp, AudioLines, BedDouble, Bell, BookOpen, Brain, Calendar, ChartLine, Check, ChevronDown,
  ChevronLeft, ChevronRight, Clapperboard, Clock, Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, Copy,
  CreditCard, Equal, FileText, Flame, Footprints, Globe, Heart, House, Image, IndianRupee, Info, Keyboard,
  Leaf, Lock, Mail, MapPin, Maximize2, MessageCircle, Mic, MicOff, Music, Moon, PanelLeft, Pause, Plane, Play, Plus, RotateCw,
  Search, Send, ShoppingBag, SquarePen, Share, SlidersHorizontal, Smile, Sparkle, Square, SquareTerminal, Star, Sun, Sunrise,
  Sunset, TextAlignStart, Ticket, TriangleAlert, Trash2, Trophy, Utensils, Volume2, X, createLucideIcon,
  type LucideIcon,
} from "lucide-react";

// Lucide draws no company logos, so the Gmail "M" stays hand-drawn; createLucideIcon gives it the same line and size.
const GmailMark = createLucideIcon("gmail", [
  ["path", { d: "M4 19V7l8 6 8-6v12", key: "m" }],
]);

export const DRAWN = {
  // The names the visual blocks may use (the catalogue's list): never rename or remove one.
  mail: Mail,
  rupee: IndianRupee,
  bell: Bell,
  cal: Calendar,
  check: Check,
  clock: Clock,
  chart: ChartLine,
  photo: Image,
  spark: Sparkle,
  chat: MessageCircle,
  brain: Brain,
  sun: Sun,
  moon: Moon,
  sunset: Sunset,
  note: FileText,
  globe: Globe,
  search: Search,
  heart: Heart,
  plane: Plane,
  bed: BedDouble,
  food: Utensils,
  walk: Footprints,
  pin: MapPin,
  trophy: Trophy,
  lock: Lock,
  star: Star,
  leaf: Leaf,
  flame: Flame,
  ticket: Ticket,
  info: Info,
  alert: TriangleAlert,
  // The app's own.
  gmail: GmailMark,
  icloud: Cloud,
  sunrise: Sunrise,
  mic: Mic,
  "mic-off": MicOff,
  up: ArrowUp,
  down: ArrowDown,
  plus: Plus,
  back: ChevronLeft,
  next: ChevronRight,
  expand: ChevronDown,
  menu: Equal,  // two lines, as the app always drew it: three looked busy in the top bar
  sidebar: PanelLeft,
  pencil: SquarePen,  // New chat on the wide Crisp sidebar
  play: Play,
  pause: Pause,
  stop: Square,
  speaker: Volume2,
  copy: Copy,
  terminal: SquareTerminal,
  gear: SlidersHorizontal,  // sliders: a gear looked like the sun
  x: X,
  trash: Trash2,
  send: Send,
  refresh: RotateCw,
  wave: AudioLines,
  share: Share,
  smile: Smile,
  enlarge: Maximize2,
  keyboard: Keyboard,
  card: CreditCard,
  lines: TextAlignStart,
  // Pulse's sky (sky.ts skyIcon) and the chats' marks (marks.ts).
  cloud: Cloud,
  rain: CloudRain,
  fog: CloudFog,
  snow: CloudSnow,
  storm: CloudLightning,
  book: BookOpen,
  home: House,
  bag: ShoppingBag,
  music: Music,
  film: Clapperboard,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof DRAWN;
export const ICON_NAMES = Object.keys(DRAWN) as IconName[];

/** The sizes an icon comes in, in px: 12 in small badges and stamps, 16 beside body text, 20 in buttons and tiles,
 *  24 for the big round controls, 32 for a play button laid over a picture, 40 for a chat's mark on its title band. */
export type IconSize = 12 | 16 | 20 | 24 | 32 | 40;

/** The line every icon draws, in screen px, whatever its size. */
export const LINE_PX = 1.5;

/** The stroke width to give Lucide (it draws on a 24-unit square) so the line comes out LINE_PX wide on screen.
 *  Worked examples: 24 px -> 1.5 units; 16 px -> 2.25 units; 12 px -> 3 units. All three draw a 1.5 px line. */
export function strokeFor(size: IconSize): number {
  return (LINE_PX * 24) / size;
}

/** Whether a name is one this app can draw. Worked examples: "mail" -> true; "gmail" -> true; "rocket" -> false (a
 *  model may write any word inside a block; an unknown one shows nothing rather than breaking the reply). */
export function isIconName(name: unknown): name is IconName {
  return typeof name === "string" && Object.hasOwn(DRAWN, name);
}
