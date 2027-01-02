import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { Button } from './Button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogDescription,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';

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
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange ? (nextOpen) => onOpenChange(nextOpen) : undefined}
    >
      {trigger != null ? (
        <DialogTrigger
          render={isValidElement(trigger) ? (trigger as ReactElement) : <Button>{trigger}</Button>}
        />
      ) : null}
      <DialogPortal>
        <DialogBackdrop />
        <DialogPopup variant={variant}>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
          {children}
          <DialogClose render={<Button>{closeLabel}</Button>} />
        </DialogPopup>
      </DialogPortal>
    </Dialog>
  );
}
