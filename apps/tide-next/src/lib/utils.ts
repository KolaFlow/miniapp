import { type ClassValue, clsx } from 'clsx';

/**
 * 轻量 className 合并：Preflight 关闭且组件变体由 CVA 互斥输出，
 * 调用方仅叠加无冲突的单用途工具类，避免在首屏热路径加载完整 tailwind-merge 词典。
 */
export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}
