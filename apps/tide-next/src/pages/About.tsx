import * as Dialog from '@radix-ui/react-dialog';
import styles from './About.module.css';

export default function AboutPage() {
  return (
    <section className={styles.about}>
      <h1>关于 Tide Next</h1>
      <p>
        Tide Next 是 R1 阶段的隔离 PoC 竖切：独立 Web
        入口与测试登录、账户绑定、跨端同步将在后续切片接入。
      </p>
      <Dialog.Root>
        <Dialog.Trigger className={styles.trigger}>关于本 PoC</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className={styles.overlay} />
          <Dialog.Content className={styles.content}>
            <Dialog.Title className={styles.title}>隔离 PoC 边界</Dialog.Title>
            <Dialog.Description className={styles.description}>
              生产凭据与真实用户数据不进 PoC；未绑定 GitHub 无 TG 权益；旧版 miniapp/ 目录与 Pages
              上传路径保持不变。
            </Dialog.Description>
            <Dialog.Close className={styles.close}>关闭</Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
