import { describe, expect, it } from 'vitest';
import { parseLaunchQuery } from './launch';

describe('parseLaunchQuery', () => {
  it('解析合法启动参数并忽略未知键', () => {
    const query = parseLaunchQuery(
      '#tgWebAppData=user%3Dtest&tgWebAppPlatform=ios&tgWebAppVersion=8.0&unknown=1',
    );
    expect(query).toEqual({
      tgWebAppData: 'user=test',
      tgWebAppPlatform: 'ios',
      tgWebAppVersion: '8.0',
    });
  });

  it('空 hash 返回空对象', () => {
    expect(parseLaunchQuery('')).toEqual({});
    expect(parseLaunchQuery('#')).toEqual({});
  });

  it('拒绝空字符串字段', () => {
    expect(() => parseLaunchQuery('#tgWebAppPlatform=')).toThrow();
  });
});
