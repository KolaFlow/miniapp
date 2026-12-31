import { Button as BaseButton } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import type { ComponentProps, Ref } from 'react';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui Base UI Button（手工审阅落码，来源：签收原型 s3-batch2/src/components/ui/button.tsx）。
 * 适配仓库既有 variant：ghost（默认，保留 1px 边框的中性面）/ primary / danger；尺寸均 ≥44px 命中高度。
 */
export const buttonVariants = cva(
  [
    'box-border inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5',
    'rounded-tn border border-solid font-sans text-sm font-semibold whitespace-nowrap',
    'transition-colors duration-tide ease-tide',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    'disabled:cursor-not-allowed disabled:opacity-55',
    'motion-reduce:transition-none motion-reduce:duration-0',
  ].join(' '),
  {
    variants: {
      variant: {
        ghost:
          'border-tn-border bg-tn-card text-tn-fg hover:border-tn-accent hover:bg-brand-soft active:bg-brand-soft-hover',
        primary:
          'border-tn-accent bg-tn-accent text-tn-accent-fg hover:border-brand-hover hover:bg-brand-hover active:border-brand-active active:bg-brand-active',
        danger:
          'border-tn-danger bg-tn-card text-tn-danger hover:bg-danger-soft active:bg-danger-soft',
      },
      size: {
        default: 'px-4',
        sm: 'min-h-11 px-3 text-xs',
        lg: 'min-h-12 px-5',
        icon: 'size-11 min-h-11 min-w-11 p-0',
      },
    },
    defaultVariants: {
      variant: 'ghost',
      size: 'default',
    },
  },
);

export type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>['variant']>;

type BaseButtonComponentProps = ComponentProps<typeof BaseButton>;

export type ButtonProps = Omit<BaseButtonComponentProps, 'className' | 'ref' | 'size'> &
  VariantProps<typeof buttonVariants> & {
    className?: string;
    /** 加载中：禁用按钮并设置 aria-busy，保留子节点文本以维持可访问名称 */
    loading?: boolean;
    ref?: Ref<HTMLButtonElement>;
  };

export function Button({
  variant = 'ghost',
  size = 'default',
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ref,
  'aria-busy': ariaBusy,
  ...rest
}: ButtonProps) {
  const isDisabled = Boolean(disabled) || loading;
  return (
    <BaseButton
      ref={ref as Ref<HTMLElement>}
      type={type}
      disabled={isDisabled}
      aria-busy={loading ? true : ariaBusy}
      className={cn(buttonVariants({ variant, size }), className)}
      {...rest}
    >
      {loading ? (
        <LoaderCircle
          className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
          focusable="false"
          data-testid="button-loading-spinner"
        />
      ) : null}
      {children}
    </BaseButton>
  );
}
