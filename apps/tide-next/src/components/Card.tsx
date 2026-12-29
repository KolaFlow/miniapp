import type { ReactNode } from 'react';
import styles from './Card.module.css';

export interface CardProps {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
  label?: string;
}

export function Card({ title, actions, children, className, testId, label }: CardProps) {
  return (
    <section
      aria-label={label}
      className={[styles.card, className].filter(Boolean).join(' ')}
      data-testid={testId}
    >
      {title ? (
        <header className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
          {actions ? <div className={styles.actions}>{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}
