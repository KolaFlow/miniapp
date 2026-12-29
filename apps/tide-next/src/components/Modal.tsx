import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import styles from './Modal.module.css';

export interface ModalProps {
  trigger: ReactNode;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  variant?: 'dialog' | 'sheet';
  closeLabel?: string;
}

export function Modal({
  trigger,
  title,
  description,
  children,
  variant = 'dialog',
  closeLabel = '关闭',
}: ModalProps) {
  const sheet = variant === 'sheet';
  return (
    <Dialog.Root>
      <Dialog.Trigger className={sheet ? styles.triggerSheet : styles.trigger}>
        {trigger}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={sheet ? `${styles.content} ${styles.sheet}` : styles.content}>
          <Dialog.Title className={styles.title}>{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className={styles.description}>{description}</Dialog.Description>
          ) : null}
          {children}
          <Dialog.Close className={styles.close}>{closeLabel}</Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
