import { createLazyRoute } from '@tanstack/react-router';
import { Sheet } from '../components/Sheet';

function AboutPage() {
  return (
    <section className="grid justify-items-start gap-[12px]">
      <h1>关于 Tide Next</h1>
      <p className="m-0 max-w-[65ch] text-ink">
        Tide Next 是 R1 阶段的隔离 PoC 竖切：独立 Web
        入口与测试登录、账户绑定、跨端同步将在后续切片接入。
      </p>
      <Sheet
        trigger="关于本 PoC"
        title="隔离 PoC 边界"
        description="生产凭据与真实用户数据不进 PoC；未绑定 GitHub 无 TG 权益；旧版 miniapp/ 目录与 Pages 上传路径保持不变。"
      />
    </section>
  );
}

export default createLazyRoute('/about')({ component: AboutPage });
