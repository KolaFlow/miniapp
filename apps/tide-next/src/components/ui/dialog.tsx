import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui Base UI Dialog（手工审阅落码，仅子路径导入 @base-ui/react/dialog）。
 * 替代 @radix-ui/react-dialog，保持深浅主题高对比度、安全区与减少动效降级。
 */
export const Dialog = BaseDialog.Root;
export const DialogTrigger = BaseDialog.Trigger;
export const DialogPortal = BaseDialog.Portal;
export const DialogClose = BaseDialog.Close;

export type DialogBackdropProps = Omit<ComponentProps<typeof BaseDialog.Backdrop>, 'className'> & {
  className?: string;
};

export function DialogBackdrop({ className, ...rest }: DialogBackdropProps) {
  return (
    <BaseDialog.Backdrop
      className={cn(
        'fixed inset-0 z-50 overflow-hidden overscroll-contain bg-[rgb(10_16_24/55%)]',
        'transition-opacity duration-tide ease-tide',
        'data-[starting-style]:opacity-0 data-[ending-style]:opacity-0',
        'motion-reduce:transition-none motion-reduce:duration-0',
        className,
      )}
      {...rest}
    />
  );
}

export type DialogPopupVariant = 'dialog' | 'sheet';

export type DialogPopupProps = Omit<ComponentProps<typeof BaseDialog.Popup>, 'className'> & {
  className?: string;
  variant?: DialogPopupVariant;
};

export function DialogPopup({ variant = 'dialog', className, ...rest }: DialogPopupProps) {
  const sheet = variant === 'sheet';
  return (
    <BaseDialog.Popup
      className={cn(
        'box-border fixed z-50 overflow-auto overscroll-contain',
        'border border-solid border-border bg-surface text-ink font-sans shadow-float',
        'transition-[opacity,transform] duration-tide ease-tide',
        'motion-reduce:transition-none motion-reduce:duration-0',
        sheet
          ? [
              'inset-x-0 bottom-0 top-auto w-auto max-h-[85dvh] translate-x-0 translate-y-0',
              'rounded-t-sheet rounded-b-none border-b-0',
              'p-[20px] pb-[calc(20px+env(safe-area-inset-bottom,0px))]',
              'data-[starting-style]:translate-y-[12%] data-[starting-style]:opacity-0',
              'data-[ending-style]:translate-y-[12%] data-[ending-style]:opacity-0',
            ]
          : [
              'top-1/2 left-1/2 w-[min(92vw,420px)] max-h-[80dvh] -translate-x-1/2 -translate-y-1/2',
              'rounded-card p-[20px]',
              'data-[starting-style]:scale-95 data-[starting-style]:opacity-0',
              'data-[ending-style]:scale-95 data-[ending-style]:opacity-0',
            ],
        className,
      )}
      {...rest}
    />
  );
}

export type DialogTitleProps = Omit<ComponentProps<typeof BaseDialog.Title>, 'className'> & {
  className?: string;
};

export function DialogTitle({ className, ...rest }: DialogTitleProps) {
  return <BaseDialog.Title className={cn('font-bold text-ink', className)} {...rest} />;
}

export type DialogDescriptionProps = Omit<
  ComponentProps<typeof BaseDialog.Description>,
  'className'
> & {
  className?: string;
};

export function DialogDescription({ className, ...rest }: DialogDescriptionProps) {
  return (
    <BaseDialog.Description
      className={cn('mt-0 mb-[16px] text-[0.92rem] text-muted', className)}
      {...rest}
    />
  );
}
