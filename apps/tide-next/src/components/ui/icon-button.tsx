import type { ButtonProps } from './button';
import { Button } from './button';

type AccessibleName =
  | { 'aria-label': string; 'aria-labelledby'?: string }
  | { 'aria-label'?: never; 'aria-labelledby': string };

export type IconButtonProps = Omit<ButtonProps, 'size' | 'aria-label' | 'aria-labelledby'> &
  AccessibleName;

/**
 * 纯图标按钮：TS 层强制 aria-label 或 aria-labelledby 其一；固定 size="icon" 提供 44×44 CSS px 命中区。
 */
export function IconButton({ className, variant = 'ghost', children, ...rest }: IconButtonProps) {
  return (
    <Button variant={variant} size="icon" className={className} {...rest}>
      {children}
    </Button>
  );
}
