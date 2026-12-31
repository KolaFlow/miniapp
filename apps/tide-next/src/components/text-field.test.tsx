import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { Input, TextField } from './TextField';

function ControlledTextField() {
  const [value, setValue] = useState('');
  return (
    <>
      <TextField label="受控" value={value} onChange={(e) => setValue(e.target.value)} />
      <output data-testid="mirror">{value}</output>
    </>
  );
}

describe('TextField 与 Input（Base UI 底层）', () => {
  it('label 通过 id/htmlFor 关联，自定义 id 生效，未传 id 时自动生成且多个字段互不冲突', () => {
    render(
      <>
        <TextField label="自定义" id="custom-field" />
        <TextField label="自动一" />
        <TextField label="自动二" />
      </>,
    );
    expect(screen.getByLabelText('自定义')).toHaveAttribute('id', 'custom-field');
    const auto1 = screen.getByLabelText('自动一') as HTMLInputElement;
    const auto2 = screen.getByLabelText('自动二') as HTMLInputElement;
    expect(auto1.id).toBeTruthy();
    expect(auto2.id).toBeTruthy();
    expect(auto1.id).not.toBe(auto2.id);
  });

  it('hint 与 error 同时存在时均写入 aria-describedby，error 具备 role="alert" 与 aria-invalid', () => {
    render(<TextField label="搜索模块" hint="输入关键词" error="关键词过短" />);
    const input = screen.getByLabelText('搜索模块');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const desc = input.getAttribute('aria-describedby') ?? '';
    const hint = screen.getByText('输入关键词');
    const error = screen.getByRole('alert');
    expect(error).toHaveTextContent('关键词过短');
    expect(desc.split(' ')).toEqual(expect.arrayContaining([hint.id, error.id]));
    // label 只包含标签文字，hint/error 通过 description 关联而不污染可访问名称
    expect(input).toHaveAccessibleName('搜索模块');
    expect(input).toHaveAccessibleDescription('输入关键词 关键词过短');
  });

  it('调用方 aria-describedby 与内部 hint/error id 合并、去重且不覆盖', () => {
    render(
      <>
        <p id="external-desc">外部说明</p>
        <p id="extra-desc">补充说明</p>
        <TextField
          label="绑定码"
          aria-describedby="external-desc extra-desc external-desc"
          hint="五分钟有效"
          error="无效"
        />
      </>,
    );
    const input = screen.getByLabelText('绑定码');
    const ids = (input.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(ids).toEqual(
      expect.arrayContaining([
        'external-desc',
        'extra-desc',
        `${input.id}-hint`,
        `${input.id}-error`,
      ]),
    );
    expect(input).toHaveAccessibleDescription('外部说明 补充说明 五分钟有效 无效');
  });

  it('无 hint/error 且无外部 describedby 时不输出 aria-describedby，非错误态保留调用方 aria-invalid', () => {
    const { rerender } = render(<TextField label="普通输入" />);
    const input = screen.getByLabelText('普通输入');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input).not.toHaveAttribute('aria-invalid');
    rerender(<TextField label="普通输入" aria-invalid="grammar" />);
    expect(input).toHaveAttribute('aria-invalid', 'grammar');
  });

  it('受控输入支持 value/onChange 与输入法 composition 期间输入更新', () => {
    render(<ControlledTextField />);
    const input = screen.getByLabelText('受控') as HTMLInputElement;
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'n' } });
    expect(screen.getByTestId('mirror')).toHaveTextContent('n');
    fireEvent.compositionEnd(input);
    fireEvent.change(input, { target: { value: '你好' } });
    expect(input).toHaveValue('你好');
    expect(screen.getByTestId('mirror')).toHaveTextContent('你好');
  });

  it('非受控输入支持 defaultValue、FormData 提交与原生 reset', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(String(new FormData(e.currentTarget).get('kw')));
        }}
      >
        <TextField label="非受控" name="kw" defaultValue="初始" />
        <Button type="submit" variant="primary">
          提交表单
        </Button>
        <Button type="reset">重置表单</Button>
      </form>,
    );
    const input = screen.getByLabelText('非受控') as HTMLInputElement;
    await user.type(input, '追加');
    expect(input).toHaveValue('初始追加');
    await user.click(screen.getByRole('button', { name: '提交表单' }));
    expect(onSubmit).toHaveBeenCalledWith('初始追加');
    await user.click(screen.getByRole('button', { name: '重置表单' }));
    expect(input).toHaveValue('初始');
  });

  it('用户在输入框按 Enter 触发隐式表单提交一次', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <TextField label="回车搜索" name="q" />
      </form>,
    );
    const input = screen.getByLabelText('回车搜索');
    await user.click(input);
    await user.keyboard('surge{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue('surge');
  });

  it('disabled 输入不可编辑且 Tab 跳过，键盘 Tab 可正常聚焦未禁用输入', async () => {
    const user = userEvent.setup();
    render(
      <>
        <TextField label="禁用输入" disabled defaultValue="锁定" />
        <TextField label="可用输入" defaultValue="" />
      </>,
    );
    const disabledInput = screen.getByLabelText('禁用输入');
    await user.click(disabledInput);
    await user.keyboard('改');
    expect(disabledInput).toHaveValue('锁定');
    expect(disabledInput).not.toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('可用输入')).toHaveFocus();
  });

  it('独立底层 Input 导出可用并透传 placeholder、type 与 className', () => {
    render(
      <Input aria-label="独立输入" placeholder="关键词" type="search" className="custom-input" />,
    );
    const input = screen.getByRole('searchbox', { name: '独立输入' });
    expect(input).toHaveAttribute('placeholder', '关键词');
    expect(input.className).toContain('custom-input');
    expect(input.className).toContain('min-h-11');
  });
});
