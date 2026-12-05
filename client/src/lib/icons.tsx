import {
  House, Utensils, ShoppingBasket, Car, ShoppingBag, Zap, Clapperboard, HeartPulse, Repeat, Plane, Shield, Sparkles, GraduationCap, Gift, Hammer,
  Landmark, Receipt, FileText, Briefcase, CircleHelp, Banknote, Percent, CirclePlus, ArrowLeftRight, CreditCard, Tag, Target, Laptop, LayoutDashboard,
  Route, TrendingUp, Coffee, PiggyBank, Wallet, Heart, Music, Gamepad2, Dumbbell, Bus, Fuel, Baby, PawPrint, Phone, Wifi, Lightbulb, Gem, Bike, Camera, Palmtree,
  Check, Sun, Moon, Bell, CalendarDays, NotebookPen, Scale, Droplets, BookOpen, Smartphone, TrendingDown, Flame, TriangleAlert, Gauge, Search, Copy, Leaf, Inbox,
  type LucideIcon,
} from 'lucide-react';

export const ICONS: Record<string, LucideIcon> = {
  home: House, utensils: Utensils, 'shopping-basket': ShoppingBasket, car: Car, 'shopping-bag': ShoppingBag, zap: Zap, clapperboard: Clapperboard,
  'heart-pulse': HeartPulse, repeat: Repeat, plane: Plane, shield: Shield, sparkles: Sparkles, 'graduation-cap': GraduationCap, gift: Gift, hammer: Hammer,
  landmark: Landmark, receipt: Receipt, 'file-text': FileText, briefcase: Briefcase, 'circle-help': CircleHelp, banknote: Banknote, percent: Percent,
  'plus-circle': CirclePlus, 'arrow-left-right': ArrowLeftRight, 'credit-card': CreditCard, tag: Tag, target: Target, laptop: Laptop,
  'layout-dashboard': LayoutDashboard, route: Route, 'trending-up': TrendingUp, coffee: Coffee, 'piggy-bank': PiggyBank, wallet: Wallet, heart: Heart,
  music: Music, gamepad: Gamepad2, dumbbell: Dumbbell, bus: Bus, fuel: Fuel, baby: Baby, paw: PawPrint, phone: Phone, wifi: Wifi, lightbulb: Lightbulb,
  gem: Gem, bike: Bike, camera: Camera, palm: Palmtree,
  check: Check, sun: Sun, moon: Moon, bell: Bell, calendar: CalendarDays, notebook: NotebookPen, scale: Scale, droplets: Droplets, book: BookOpen, smartphone: Smartphone,
  'trending-down': TrendingDown, flame: Flame, 'alert-triangle': TriangleAlert, gauge: Gauge, search: Search, copy: Copy, leaf: Leaf, inbox: Inbox,
};
export const ICON_CHOICES = Object.keys(ICONS);

export function Icon({ name, className, size = 18, strokeWidth = 2 }: { name?: string | null; className?: string; size?: number; strokeWidth?: number }) {
  const C = ICONS[name || 'tag'] ?? Tag;
  return <C className={className} size={size} strokeWidth={strokeWidth} aria-hidden />;
}
