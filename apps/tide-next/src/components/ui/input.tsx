import { Input as BaseInput } from '@base-ui/react/input';
import type { ComponentProps, Ref } from 'react';
import { cn } from '@/lib/utils';

export const inputBaseClassName = [
  'box-border min-h-11 w-full rounded-tn border border-solid border-tn-border bg-tn-card',
  'px-3 py-2 font-sans text-base text-tn-fg placeholder:text-tn-muted',
  'transition-colors duration-tide ease-tide',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
  'aria-invalid:border-danger disabled:cursor-not-allowed disabled:opacity-55',
  'motion-reduce:transition-none motion-reduce:duration-0',
].join(' ');

type BaseInputComponentProps = ComponentProps<typeof BaseInput>;

export type InputProps = Omit<BaseInputComponentProps, 'className' | 'ref'> & {
  className?: string;
  ref?: Ref<HTMLInputElement>;
};

/** shadcn/ui Base UI Input（来源：签收原型 s3-batch2/src/components/ui/input.tsx），min-h-11 保证 44px 触控高度。 */
export function Input({ className, ref, ...props }: InputProps) {
  return (
    <BaseInput
      ref={ref as Ref<HTMLElement>}
      className={cn(inputBaseClassName, className)}
      {...props}
    />
  );
}
