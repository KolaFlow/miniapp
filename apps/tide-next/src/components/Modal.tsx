import * as Dialog from '@radix-ui/react-dialog';
import { isValidElement, type ReactNode } from 'react';
import { Button } from './Button';
import styles from './Modal.module.css';

export interface ModalProps {
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  variant?: 'dialog' | 'sheet';
  closeLabel?: string;
}

export function Modal({
  trigger,
  open,
  onOpenChange,
  title,
  description,
  children,
  variant = 'dialog',
  closeLabel = '关闭',
}: ModalProps) {
  const sheet = variant === 'sheet';
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger != null ? (
        <Dialog.Trigger asChild>
          {isValidElement(trigger) ? trigger : <Button>{trigger}</Button>}
        </Dialog.Trigger>
      ) : null}
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content
          className={sheet ? `${styles.content} ${styles.sheet}` : styles.content}
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <Dialog.Title className={styles.title}>{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className={styles.description}>{description}</Dialog.Description>
          ) : null}
          {children}
          <Dialog.Close asChild>
            <Button>{closeLabel}</Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
