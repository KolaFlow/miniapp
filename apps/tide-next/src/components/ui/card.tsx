import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui 风格 Card 原语（Tailwind v4 语义令牌 + clsx）。
 * 使用 <section> 作为语义容器以兼容现有页面 landmark 与测试查询。
 */
export type CardProps = ComponentProps<'section'>;

export function Card({ className, ...rest }: CardProps) {
  return (
    <section
      className={cn(
        'box-border rounded-card border border-solid border-border bg-surface p-[16px] text-ink shadow-card',
        className,
      )}
      {...rest}
    />
  );
}

export type CardHeaderProps = ComponentProps<'header'>;

export function CardHeader({ className, ...rest }: CardHeaderProps) {
  return (
    <header className={cn('flex items-center justify-between gap-[12px]', className)} {...rest} />
  );
}

export type CardTitleProps = ComponentProps<'h2'>;

export function CardTitle({ className, ...rest }: CardTitleProps) {
  return <h2 className={cn('text-ink', className)} {...rest} />;
}

export type CardActionProps = ComponentProps<'div'>;

export function CardAction({ className, ...rest }: CardActionProps) {
  return <div className={cn('flex gap-[8px]', className)} {...rest} />;
}

export type CardContentProps = ComponentProps<'div'>;

export function CardContent({ className, ...rest }: CardContentProps) {
  return <div className={cn(className)} {...rest} />;
}
