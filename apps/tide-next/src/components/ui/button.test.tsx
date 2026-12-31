import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../Button';
import { IconButton } from './icon-button';

describe('Button（Base UI + CVA）', () => {
  it('默认 variant=ghost 且 type="button"，在 form 内点击不误提交', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    const onClick = vi.fn();
    render(
      <form onSubmit={onSubmit}>
        <Button onClick={onClick}>普通按钮</Button>
      </form>,
    );
    const btn = screen.getByRole('button', { name: '普通按钮' });
    expect(btn).toHaveAttribute('type', 'button');
    expect(btn.className).toContain('bg-tn-card');
    expect(btn.className).toContain('min-h-11');
    await user.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('显式 type="submit" 支持点击、Enter 与 Space 提交表单', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <label>
          前置输入
          <input />
        </label>
        <Button type="submit" variant="primary">
          提交
        </Button>
      </form>,
    );
    const btn = screen.getByRole('button', { name: '提交' });
    expect(btn).toHaveAttribute('type', 'submit');
    expect(btn.className).toContain('bg-tn-accent');
    await user.click(btn);
    expect(onSubmit).toHaveBeenCalledTimes(1);

    const input = screen.getByLabelText('前置输入');
    await user.click(input);
    await user.tab();
    expect(btn).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(2);

    await user.click(input);
    await user.tab();
    expect(btn).toHaveFocus();
    await user.keyboard(' ');
    expect(onSubmit).toHaveBeenCalledTimes(3);
  });

  it('透传 HTML 属性与 React 19 ref，支持 variant=danger 与自定义 className', () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <Button
        ref={ref}
        variant="danger"
        name="op"
        value="delete"
        title="危险操作"
        aria-pressed="false"
        data-testid="danger-btn"
        className="mt-2"
      >
        删除
      </Button>,
    );
    const btn = screen.getByTestId('danger-btn');
    expect(ref.current).toBe(btn);
    expect(btn).toHaveAttribute('name', 'op');
    expect(btn).toHaveAttribute('value', 'delete');
    expect(btn).toHaveAttribute('title', '危险操作');
    expect(btn).toHaveAttribute('aria-pressed', 'false');
    expect(btn.className).toContain('text-tn-danger');
    expect(btn.className).toContain('mt-2');
  });

  it('focus-visible 工具类、hover/active 与 disabled 状态类完整', () => {
    render(
      <Button variant="primary" disabled>
        禁用
      </Button>,
    );
    const btn = screen.getByRole('button', { name: '禁用' });
    expect(btn).toBeDisabled();
    expect(btn.className).toContain('focus-visible:outline-2');
    expect(btn.className).toContain('hover:bg-brand-hover');
    expect(btn.className).toContain('active:bg-brand-active');
    expect(btn.className).toContain('disabled:opacity-55');
    expect(btn.className).toContain('motion-reduce:transition-none');
  });

  it('disabled 时不触发 onClick，且 Tab 焦点跳过禁用按钮', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <>
        <Button disabled onClick={onClick}>
          禁用按钮
        </Button>
        <Button>下一个按钮</Button>
      </>,
    );
    const disabledBtn = screen.getByRole('button', { name: '禁用按钮' });
    await user.click(disabledBtn);
    expect(onClick).not.toHaveBeenCalled();
    await user.tab();
    expect(screen.getByRole('button', { name: '下一个按钮' })).toHaveFocus();
  });

  it('键盘 Tab 聚焦后 Enter 与 Space 各触发一次 onClick（不重复触发）', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>键盘按钮</Button>);
    await user.tab();
    const btn = screen.getByRole('button', { name: '键盘按钮' });
    expect(btn).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('loading 时禁用按钮、设置 aria-busy、渲染装饰 spinner 并保留可访问名称', () => {
    render(<Button loading>保存</Button>);
    const btn = screen.getByRole('button', { name: '保存' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    const spinner = screen.getByTestId('button-loading-spinner');
    expect(spinner).toHaveAttribute('aria-hidden', 'true');
    expect(btn.textContent).toContain('保存');
  });

  it('loading 阻止重复点击提交，退出 loading 后恢复交互且不残留 aria-busy=true', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    const onClick = vi.fn();
    const { rerender } = render(
      <form onSubmit={onSubmit}>
        <Button type="submit" loading onClick={onClick}>
          确认提交
        </Button>
      </form>,
    );
    const btn = screen.getByRole('button', { name: '确认提交' });
    await user.click(btn);
    await user.dblClick(btn);
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();

    rerender(
      <form onSubmit={onSubmit}>
        <Button type="submit" loading={false} onClick={onClick}>
          确认提交
        </Button>
      </form>,
    );
    expect(btn).toBeEnabled();
    expect(btn).not.toHaveAttribute('aria-busy');
    await user.click(btn);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('IconButton', () => {
  it('支持 aria-label 或 aria-labelledby 可访问名称，具备 44×44（size-11）命中区类', () => {
    render(
      <>
        <IconButton aria-label="刷新目录">
          <span data-testid="inner-icon">R</span>
        </IconButton>
        <span id="close-label">关闭面板</span>
        <IconButton aria-labelledby="close-label" variant="primary">
          ×
        </IconButton>
      </>,
    );
    const byLabel = screen.getByRole('button', { name: '刷新目录' });
    const byLabelledBy = screen.getByRole('button', { name: '关闭面板' });
    for (const btn of [byLabel, byLabelledBy]) {
      expect(btn).toHaveAttribute('type', 'button');
      // size-11 = 11 × 0.25rem = 2.75rem = 44 CSS px（根字号 16px 基准）
      expect(btn.className).toContain('size-11');
      expect(btn.className).toContain('min-h-11');
      expect(btn.className).toContain('min-w-11');
    }
  });

  it('IconButton 默认不提交表单，loading 与 disabled 均阻止触发并保留 aria-label 名称', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    const onClick = vi.fn();
    const { rerender } = render(
      <form onSubmit={onSubmit}>
        <IconButton aria-label="收藏" onClick={onClick}>
          ♥
        </IconButton>
      </form>,
    );
    const btn = screen.getByRole('button', { name: '收藏' });
    await user.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();

    rerender(
      <form onSubmit={onSubmit}>
        <IconButton aria-label="收藏" loading onClick={onClick}>
          ♥
        </IconButton>
      </form>,
    );
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    await user.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
