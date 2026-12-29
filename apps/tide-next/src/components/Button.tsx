import type { ComponentProps } from 'react';
import styles from './Button.module.css';

export type ButtonVariant = 'ghost' | 'primary' | 'danger';

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
}

export function Button({ variant = 'ghost', className, type = 'button', ...rest }: ButtonProps) {
  const composed = [styles.button, styles[variant], className].filter(Boolean).join(' ');
  return <button type={type} className={composed} {...rest} />;
}
