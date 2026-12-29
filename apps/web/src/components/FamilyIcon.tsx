import {
  Archive,
  Briefcase,
  Calculator,
  Code2,
  Database,
  FileText,
  Film,
  Image as ImageIcon,
  Palette,
  QrCode,
  Shield,
  Type
} from 'lucide-react';
import type { CategoryId } from '../data/catalog-full.ts';

const ICONS = {
  images: ImageIcon,
  pdf: FileText,
  data: Database,
  developer: Code2,
  text: Type,
  design: Palette,
  files: Archive,
  utilities: Calculator,
  business: Briefcase,
  social: QrCode,
  security: Shield,
  media: Film
} as const;

interface FamilyIconProps {
  readonly category: CategoryId;
  readonly size?: 'sm' | 'md';
}

export function FamilyIcon({ category, size = 'sm' }: FamilyIconProps) {
  const Icon = ICONS[category];
  const box = size === 'md' ? 'h-9 w-9 rounded-lg' : 'h-7 w-7 rounded-md';
  const iconCls = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  return (
    <span className={`cq-icon-well inline-flex shrink-0 items-center justify-center ${box}`} aria-hidden="true">
      <Icon className={iconCls} />
    </span>
  );
}
