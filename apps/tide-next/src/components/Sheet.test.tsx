import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { Modal } from './Modal';
import { Sheet } from './Sheet';

describe('Sheet / Modal（基于 Base UI Dialog 封装）', () => {
  it('触发器点击后打开底部抽屉，Esc 可关闭并回焦触发器', async () => {
    const user = userEvent.setup();
    render(<Sheet trigger="关于本 PoC" title="隔离 PoC 边界" description="PoC 边界说明。" />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const trigger = screen.getByRole('button', { name: '关于本 PoC' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: '隔离 PoC 边界' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('PoC 边界说明。')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('关闭按钮可退出弹层', async () => {
    const user = userEvent.setup();
    render(<Sheet trigger="打开" title="标题" description="内容" closeLabel="知道了" />);

    await user.click(screen.getByRole('button', { name: '打开' }));
    await user.click(screen.getByRole('button', { name: '知道了' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('支持受控 open/onOpenChange 单参回调，且自定义 Button trigger 不产生嵌套 button', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <Sheet
        trigger={<Button variant="primary">自定义触发</Button>}
        open={false}
        onOpenChange={onOpenChange}
        title="受控抽屉"
      />,
    );

    const trigger = screen.getByRole('button', { name: '自定义触发' });
    expect(trigger.querySelector('button')).toBeNull();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <Sheet
        trigger={<Button variant="primary">自定义触发</Button>}
        open
        onOpenChange={onOpenChange}
        title="受控抽屉"
      />,
    );
    const dialog = screen.getByRole('dialog', { name: '受控抽屉' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).not.toHaveAttribute('aria-describedby');

    await user.click(screen.getByRole('button', { name: '关闭' }));
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onOpenChange.mock.calls[0]).toEqual([false]);
  });

  it('Modal 默认 dialog 变体可打开、无无效 aria-describedby，并支持点击蒙层关闭', async () => {
    const user = userEvent.setup();
    render(
      <Modal trigger="打开弹窗" title="居中弹窗">
        <p>正文内容</p>
      </Modal>,
    );

    await user.click(screen.getByRole('button', { name: '打开弹窗' }));
    const dialog = screen.getByRole('dialog', { name: '居中弹窗' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).not.toHaveAttribute('aria-describedby');
    expect(screen.getByText('正文内容')).toBeInTheDocument();

    // Base UI 会在 Popup 前插入 focus guard span，直接定位带 data-open 的 DialogBackdrop
    const backdrop = document.querySelector('[role="presentation"][data-open]');
    if (!(backdrop instanceof HTMLElement)) {
      throw new Error('未找到 DialogBackdrop 元素');
    }
    await user.click(backdrop);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
