import spriteUrl from '../../../../miniapp/tabler-icons.svg?url';
import styles from './Icon.module.css';

// 单一来源：旧版 miniapp/tabler-icons.svg（@tabler/icons 3.52.0 outline，76 symbol）。
// 经 Vite ?url 以内容哈希产出资产，tide-next 不复制 sprite 文件。
export type TablerIconId =
  | 'ti-home'
  | 'ti-layout-grid'
  | 'ti-info-circle'
  | 'ti-brand-telegram'
  | 'ti-world'
  | 'ti-moon'
  | 'ti-sun';

export function Icon({ id }: { id: TablerIconId }) {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      data-testid={`icon-${id}`}
    >
      <use href={`${spriteUrl}#${id}`} />
    </svg>
  );
}
