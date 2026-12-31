import { Globe, Home, Info, LayoutGrid, type LucideIcon, Moon, Send, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';

export type IconId =
  | 'ti-home'
  | 'ti-layout-grid'
  | 'ti-info-circle'
  | 'ti-brand-telegram'
  | 'ti-world'
  | 'ti-moon'
  | 'ti-sun';

/** @deprecated 仅为类型向后兼容保留；底层已切换为 Lucide React 1.97.0。 */
export type TablerIconId = IconId;

const ICONS: Record<IconId, LucideIcon> = {
  'ti-home': Home,
  'ti-layout-grid': LayoutGrid,
  'ti-info-circle': Info,
  // Lucide 1.x 已移除品牌图标；Send 纸飞机与 Tabler brand-telegram 轮廓最接近，保留 Telegram 辨识度
  'ti-brand-telegram': Send,
  'ti-world': Globe,
  'ti-moon': Moon,
  'ti-sun': Sun,
};

export interface IconProps {
  id: IconId;
  className?: string;
  /** 传入时为独立语义图标（role="img" + aria-label）；默认装饰性 aria-hidden="true" */
  'aria-label'?: string;
}

export function Icon({ id, className, 'aria-label': ariaLabel }: IconProps) {
  const LucideComponent = ICONS[id];
  const labelProps = ariaLabel
    ? { role: 'img' as const, 'aria-label': ariaLabel }
    : { 'aria-hidden': true as const, focusable: 'false' as const };
  return (
    <LucideComponent
      size="1.15em"
      strokeWidth={2}
      className={cn('inline-block size-[1.15em] flex-none align-[-0.15em]', className)}
      data-testid={`icon-${id}`}
      data-icon={id}
      {...labelProps}
    />
  );
}
