import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Icon, type IconId } from './Icon';

const ALL_IDS: IconId[] = [
  'ti-home',
  'ti-layout-grid',
  'ti-info-circle',
  'ti-brand-telegram',
  'ti-world',
  'ti-moon',
  'ti-sun',
];

describe('Icon（Lucide 迁移）', () => {
  it.each(ALL_IDS)('%s 渲染 Lucide SVG 且默认对辅助技术隐藏', (id) => {
    render(<Icon id={id} />);
    const svg = screen.getByTestId(`icon-${id}`);
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('data-icon', id);
    expect(svg.getAttribute('class')).toContain('lucide');
    expect(svg.querySelector('use')).toBeNull();
    expect(svg.querySelectorAll('path, rect, circle, line, polyline').length).toBeGreaterThan(0);
  });

  it('7 个图标 ID 各自映射到不同的 Lucide 图形', () => {
    const shapes = ALL_IDS.map((id) => {
      const { container, unmount } = render(<Icon id={id} />);
      const html = container.innerHTML.replace(`icon-${id}`, '').replace(`data-icon="${id}"`, '');
      unmount();
      return html;
    });
    expect(new Set(shapes).size).toBe(ALL_IDS.length);
  });

  it('保留测试定位 testid，且不引用旧版 sprite 文件', () => {
    const { container } = render(<Icon id="ti-home" />);
    expect(container.querySelector('use')).toBeNull();
    expect(container.innerHTML).not.toContain('tabler-icons');
  });

  it('独立语义图标传入 aria-label 时提供 role=img 与可访问名称', () => {
    render(<Icon id="ti-brand-telegram" aria-label="Telegram" />);
    const svg = screen.getByRole('img', { name: 'Telegram' });
    expect(svg).not.toHaveAttribute('aria-hidden');
  });
});
