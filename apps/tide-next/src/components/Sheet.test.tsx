import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Sheet } from './Sheet';

describe('Sheet（基于 Radix Dialog 封装）', () => {
  it('触发器点击后打开底部抽屉，Esc 可关闭', async () => {
    const user = userEvent.setup();
    render(<Sheet trigger="关于本 PoC" title="隔离 PoC 边界" description="PoC 边界说明。" />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '关于本 PoC' }));
    const dialog = screen.getByRole('dialog', { name: '隔离 PoC 边界' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('PoC 边界说明。')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('关闭按钮可退出弹层', async () => {
    const user = userEvent.setup();
    render(<Sheet trigger="打开" title="标题" description="内容" closeLabel="知道了" />);

    await user.click(screen.getByRole('button', { name: '打开' }));
    await user.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
