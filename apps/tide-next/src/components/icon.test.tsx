import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Icon } from './Icon';

describe('Icon（Tabler sprite 占位）', () => {
  it('引用共享 sprite 的 symbol 片段且对辅助技术隐藏', () => {
    const { getByTestId } = render(<Icon id="ti-home" />);
    const svg = getByTestId('icon-ti-home');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    const use = svg.querySelector('use');
    expect(use?.getAttribute('href')).toMatch(/tabler-icons[^#]*#ti-home$/);
  });
});
