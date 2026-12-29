import { Modal, type ModalProps } from './Modal';

export function Sheet(props: ModalProps) {
  return <Modal {...props} variant="sheet" />;
}
