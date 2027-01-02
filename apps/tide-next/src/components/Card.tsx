import type { ReactNode } from 'react';
import { CardAction, CardHeader, CardTitle, Card as UiCard } from './ui/card';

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
    <UiCard aria-label={label} className={className} data-testid={testId}>
      {title ? (
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          {actions ? <CardAction>{actions}</CardAction> : null}
        </CardHeader>
      ) : null}
      {children}
    </UiCard>
  );
}
