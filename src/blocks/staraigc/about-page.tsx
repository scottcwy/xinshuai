import { ArrowUpRight } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { capabilities } from '@/content/staraigc/site';

import { StarPublicShell } from './public-shell';

export function AboutPageBlock() {
  return (
    <StarPublicShell
      eyebrow="关于星枢"
      title={
        <>
          让 AI 成为<span className="staraigc-accent">可复用的生产力</span>
        </>
      }
      intro="星枢 AI 是一家根植南京的 AI 应用落地团队。"
    >
      <div className="staraigc-story">
        <div>
          <h2>从业务目标，而不是工具清单出发。</h2>
          <p>
            我们以业务诊断、内容制作与课程交付能力，帮助企业和个人把 AI
            变成可执行、可交付、可复用的业务解决方案。
          </p>
          <p>
            先看业务目标，再拆工作流程，最后把 AI 能力沉淀为工具、提示词、SOP
            与可复用素材。服务可以从单个项目切入，也能帮助团队建立长期流程资产。
          </p>
          <Link href="/portfolio" className="staraigc-primary">
            案例中心
            <ArrowUpRight />
          </Link>
        </div>
        <div className="staraigc-orbit-mark" aria-hidden="true">
          <span>AI</span>
        </div>
      </div>
      <section className="staraigc-subsection">
        <h2>核心能力</h2>
        <div className="staraigc-capabilities">
          {capabilities.map((item, index) => (
            <article key={item.title}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
            </article>
          ))}
        </div>
      </section>
    </StarPublicShell>
  );
}
