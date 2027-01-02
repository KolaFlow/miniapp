import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from '../Button';
import { Card } from '../Card';
import { CardAction, CardContent, CardHeader, CardTitle, Card as UiCard } from './card';

describe('Card 兼容层与 ui/card 原语', () => {
  it('Card 渲染语义 section、aria-label、data-testid、标题、actions 并保留子元素直属关系', () => {
    render(
      <Card
        label="测试卡片"
        testId="card-test"
        title="卡片标题"
        actions={<Button>操作</Button>}
        className="custom-panel"
      >
        <button type="button">直属按钮</button>
      </Card>,
    );

    const section = screen.getByRole('region', { name: '测试卡片' });
    expect(section).toHaveAttribute('data-testid', 'card-test');
    expect(section.className).toContain('custom-panel');
    expect(screen.getByRole('heading', { level: 2, name: '卡片标题' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '操作' })).toBeInTheDocument();
    // Card 保留 children 直接挂载于 <section> 的扁平 DOM 结构（批 3 已移除 SyncPanel.module.css）
    const directBtn = screen.getByRole('button', { name: '直属按钮' });
    expect(directBtn.parentElement).toBe(section);
  });

  it('Card 无标题时不渲染 header', () => {
    const { container } = render(
      <Card testId="no-title">
        <p>无标题内容</p>
      </Card>,
    );

    expect(container.querySelector('header')).toBeNull();
    expect(screen.getByText('无标题内容')).toBeInTheDocument();
  });

  it('ui/card 组合原语正常渲染', () => {
    render(
      <UiCard aria-label="组合卡片">
        <CardHeader>
          <CardTitle>组合标题</CardTitle>
          <CardAction>
            <span>动作</span>
          </CardAction>
        </CardHeader>
        <CardContent>
          <p>组合正文</p>
        </CardContent>
      </UiCard>,
    );

    expect(screen.getByRole('region', { name: '组合卡片' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '组合标题' })).toBeInTheDocument();
    expect(screen.getByText('动作')).toBeInTheDocument();
    expect(screen.getByText('组合正文')).toBeInTheDocument();
  });
});
