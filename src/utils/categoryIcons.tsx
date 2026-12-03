import React from 'react';
import {
  Package,
  Coffee,
  Sparkles,
  Milk,
  Droplets,
  Cookie,
  Wheat,
  ShoppingBag,
  Utensils,
  Candy,
  Apple,
  Layers,
  LayoutGrid,
  LucideIcon,
} from 'lucide-react';

export interface CategoryIconOption {
  key: string;
  label: string;
  Icon: LucideIcon;
}

export const CATEGORY_ICON_OPTIONS: CategoryIconOption[] = [
  { key: 'Package', label: 'Package', Icon: Package },
  { key: 'Coffee', label: 'Coffee / Tea', Icon: Coffee },
  { key: 'Sparkles', label: 'Personal / Care', Icon: Sparkles },
  { key: 'Milk', label: 'Dairy / Milk', Icon: Milk },
  { key: 'Droplets', label: 'Oils / Liquids', Icon: Droplets },
  { key: 'Cookie', label: 'Snacks / Bakery', Icon: Cookie },
  { key: 'Wheat', label: 'Grains / Atta', Icon: Wheat },
  { key: 'ShoppingBag', label: 'Retail / Bag', Icon: ShoppingBag },
  { key: 'Utensils', label: 'Kitchen / Food', Icon: Utensils },
  { key: 'Candy', label: 'Sweets / Candy', Icon: Candy },
  { key: 'Apple', label: 'Fresh / Produce', Icon: Apple },
  { key: 'Layers', label: 'Mixed / Layers', Icon: Layers },
];

const ICON_MAP: Record<string, LucideIcon> = CATEGORY_ICON_OPTIONS.reduce(
  (acc, item) => {
    acc[item.key] = item.Icon;
    acc[item.key.toLowerCase()] = item.Icon;
    return acc;
  },
  {} as Record<string, LucideIcon>
);

export const guessCategoryIconKey = (categoryName: string): string => {
  const lower = (categoryName || '').toLowerCase();
  if (lower.includes('dairy') || lower.includes('milk') || lower.includes('egg')) return 'Milk';
  if (lower.includes('oil') || lower.includes('ghee') || lower.includes('liquid')) return 'Droplets';
  if (lower.includes('tea') || lower.includes('coffee') || lower.includes('bever') || lower.includes('drink')) return 'Coffee';
  if (lower.includes('snack') || lower.includes('biscuit') || lower.includes('bakery')) return 'Cookie';
  if (lower.includes('candy') || lower.includes('sweet') || lower.includes('choc') || lower.includes('confec')) return 'Candy';
  if (lower.includes('grain') || lower.includes('rice') || lower.includes('atta') || lower.includes('staple')) return 'Wheat';
  if (lower.includes('fruit') || lower.includes('veg') || lower.includes('fresh')) return 'Apple';
  if (lower.includes('spice') || lower.includes('masala') || lower.includes('food') || lower.includes('noodle')) return 'Utensils';
  if (lower.includes('clean') || lower.includes('care') || lower.includes('hygiene') || lower.includes('beauty')) return 'Sparkles';
  if (lower.includes('general')) return 'ShoppingBag';
  return 'Package';
};

export const getCategoryIconComponent = (
  iconKey?: string | null,
  categoryName?: string
): LucideIcon => {
  if (categoryName === '__ALL__') return LayoutGrid;
  if (iconKey && ICON_MAP[iconKey]) return ICON_MAP[iconKey];
  if (iconKey && ICON_MAP[iconKey.toLowerCase()]) return ICON_MAP[iconKey.toLowerCase()];
  if (categoryName) {
    const guessed = guessCategoryIconKey(categoryName);
    return ICON_MAP[guessed] || Package;
  }
  return Package;
};

export const renderCategoryIcon = (
  iconKey?: string | null,
  categoryName?: string,
  className = 'w-4 h-4'
): React.ReactElement => {
  const IconComp = getCategoryIconComponent(iconKey, categoryName);
  return <IconComp className={className} />;
};
