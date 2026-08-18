import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

import { Link } from '@/core/i18n/navigation';
import { usePublicTeam } from '@/lib/staraigc-public-content';
import { Reveal, usePointerGlow } from '@/components/motion/reveal';
import { CloudHero } from '@/components/staraigc/cloud-hero';
import { Pagination } from '@/components/staraigc/pagination';
import { OrbBackground } from '@/components/visuals/orb-background';
import { capabilities } from '@/content/staraigc/site';

import { ContactCTA, StarAIGCFooter } from './conversion';
import { StarEcosystemMarquee } from './ecosystem-marquee';
import { StarNavigation } from './navigation-hero';

const TEAM_PAGE_SIZE = 3;

const milestones = [
  {
    year: '2018',
    eyebrow: 'THE GENESIS',
    title: '从一个真实问题出发',
    copy: '我们开始探索如何把生成式 AI 从演示工具变成真正参与内容、营销与业务交付的生产力。',
  },
  {
    year: '2021',
    eyebrow: 'THE PRACTICE',
    title: '进入业务现场',
    copy: '从单点内容制作走向完整工作流，持续验证 AI 在品牌传播、商业影像和团队协作中的实际价值。',
  },
  {
    year: '2024',
    eyebrow: 'THE SYSTEM',
    title: '沉淀可复用方法',
    copy: '将项目经验整理为提示词、工具链、课程与 SOP，让个人和团队都能稳定复用并持续优化。',
  },
  {
    year: '2026',
    eyebrow: 'THE FUTURE',
    title: '让 AI 成为基础能力',
    copy: '我们继续连接创作、培训与企业落地，让技术回到人的目标，并成为每个团队可掌握的长期资产。',
  },
] as const;

const impactCards = [
  {
    index: '/ 01',
    tag: 'WORKFLOW',
    value: 'AI',
    suffix: '×',
    title: '工作流定制',
    copy: capabilities[0]?.description ?? '',
  },
  {
    index: '/ 02',
    tag: 'CREATIVE',
    value: '全链路',
    suffix: '',
    title: '商业影像制作',
    copy: capabilities[2]?.description ?? '',
  },
  {
    index: '/ 03',
    tag: 'TRAINING',
    value: '实战',
    suffix: '+',
    title: 'AIGC 培训',
    copy: capabilities[3]?.description ?? '',
  },
] as const;

const awards = [
  {
    year: '2026',
    label: 'BUSINESS AI',
    eyebrow: '核心能力',
    title: 'AI 应用落地',
    source: '— 业务工作流',
    copy: '围绕真实目标拆解流程，把模型、工具与人的判断组合成可执行、可交付、可复用的解决方案。',
    badge: 'WORKFLOW READY',
  },
  {
    year: '2025',
    label: 'CREATIVE SYSTEM',
    eyebrow: '内容生产',
    title: '商业影像创作',
    source: '— AIGC 制作',
    copy: '覆盖策划、脚本、分镜、生成、剪辑与包装，以完整制作流程服务品牌内容与商业传播。',
    badge: 'CREATIVE READY',
  },
  {
    year: '2024',
    label: 'TEAM ENABLEMENT',
    eyebrow: '能力建设',
    title: '团队实战培训',
    source: '— 方法与 SOP',
    copy: '把复杂工具转化为清晰的学习路径，让团队能够在课程之后继续独立应用和迭代。',
    badge: 'TEAM READY',
  },
] as const;

export function AboutPageBlock() {
  const [activeAward, setActiveAward] = useState(0);
  const [page, setPage] = useState(1);
  const shouldReduceMotion = useReducedMotion();
  const award = awards[activeAward];
  const team = usePublicTeam();
  const members = team.data || [];
  const pageCount = Math.max(1, Math.ceil(members.length / TEAM_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleMembers = members.slice(
    (currentPage - 1) * TEAM_PAGE_SIZE,
    currentPage * TEAM_PAGE_SIZE
  );

  return (
    <div className="staraigc-page mee-about isolate min-h-screen">
      <OrbBackground position="fixed" />
      <StarNavigation />

      <main className="relative z-10">
        <CloudHero
          dataSection="about-hero"
          titleId="about-hero-title"
          eyebrow="扎根南京 · 服务全国"
          title="架构属于人的"
          accent="智能生产力。"
          description={
            <>
              我们不只使用 AI 工具，更把人的判断、创意与
              <strong>机器智能</strong>组织成真正可用的业务体验。
            </>
          }
          actionHref="#manifesto"
          actionLabel="探索我们的方式"
        />

        <section
          id="manifesto"
          data-section="about-manifesto"
          className="mee-about-section mee-about-manifesto"
        >
          <div className="staraigc-container mee-about-manifesto-grid">
            <Reveal className="mee-about-image-column" distance={56}>
              <div className="mee-about-image-card">
                <img
                  src="/meeai-index2/about-img.jpg"
                  alt="抽象建筑与未来城市视觉"
                  width={1202}
                  height={800}
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div className="mee-about-image-note">
                <strong>02</strong>
                <span>
                  ELEGANCE IN
                  <br />
                  EXECUTION
                </span>
              </div>
            </Reveal>
            <Reveal
              className="mee-about-manifesto-copy"
              delay={0.08}
              distance={56}
              duration={1}
            >
              <div className="mee-about-kicker">
                <span /> OUR MANIFESTO
              </div>
              <h2>
                简单很<span className="mee-about-outline">难。</span>
                <br />
                但我们<span className="mee-about-gradient">仍然坚持。</span>
              </h2>
              <p>
                复杂很容易堆出来，简单才是最终的精妙。我们层层剥开技术噪音，找到每个项目真正需要解决的
                <strong>核心问题</strong>。
              </p>
              <blockquote>
                “设计不只关乎它看起来如何。”
                <br />
                “设计决定它如何工作。”
              </blockquote>
            </Reveal>
          </div>
        </section>

        <section
          data-section="about-impact"
          className="mee-about-section mee-about-impact"
        >
          <Reveal className="staraigc-container mee-about-impact-grid">
            {impactCards.map((item) => (
              <article key={item.index}>
                <header>
                  <span>{item.index}</span>
                  <b>{item.tag}</b>
                </header>
                <div className="mee-about-impact-value">
                  {item.value}
                  {item.suffix ? <small>{item.suffix}</small> : null}
                </div>
                <h3>{item.title}</h3>
                <p>{item.copy}</p>
              </article>
            ))}
          </Reveal>
        </section>

        <section
          data-section="about-milestones"
          className="mee-about-section mee-about-milestones"
        >
          <div className="staraigc-container">
            <SectionHeading
              badge="Milestone"
              title="浮光AIGC的"
              accent="实践路径。"
              copy="从第一轮工具实验，到真实业务中的系统化应用。每一步都围绕同一件事：让 AI 变得可用、可靠并且可持续。"
            />
            <div className="mee-about-timeline">
              {milestones.map((item, index) => (
                <MilestoneItem key={item.year} item={item} index={index} />
              ))}
            </div>
          </div>
        </section>

        <section
          data-section="about-leadership"
          className="mee-about-section mee-about-leadership"
        >
          <div className="staraigc-container">
            <SectionHeading
              badge="The Leadership"
              title="一群长期主义的"
              accent="实践者。"
              copy="来自营销、影像、内容与教育现场的专业成员，共同把技术能力转化为清晰、有质感的交付。"
            />
            <Reveal className="mee-about-team-grid">
              {visibleMembers.map((member) => (
                <Link key={member.id} href={`/team/${member.id}`}>
                  <div className="mee-about-team-image">
                    {member.portraitImage ? (
                      <img
                        src={member.portraitImage.url}
                        alt={member.name}
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div
                        className="staraigc-media-fallback"
                        role="img"
                        aria-label={member.name}
                      />
                    )}
                    <span>VIEW PROFILE</span>
                  </div>
                  <small>{member.role}</small>
                  <h3>{member.name}</h3>
                </Link>
              ))}
            </Reveal>
            {pageCount > 1 ? (
              <Pagination
                page={currentPage}
                pageCount={pageCount}
                ariaLabel="团队分页"
                onPageChange={setPage}
              />
            ) : null}
          </div>
        </section>

        <section
          data-section="about-network"
          className="mee-about-section mee-about-network"
        >
          <Reveal className="staraigc-container mee-about-network-heading">
            <div>
              <span>NETWORK</span>
              <h2>
                熟悉主流
                <strong>创作生态。</strong>
              </h2>
            </div>
            <p>
              连接模型、平台与内容工具，在不断变化的技术生态里选择适合业务的组合。
            </p>
          </Reveal>
          <StarEcosystemMarquee />
        </section>

        <section
          data-section="about-awards"
          className="mee-about-section mee-about-awards"
        >
          <div className="staraigc-container">
            <Reveal className="mee-about-award-card">
              <div className="mee-about-award-tabs" role="tablist">
                {awards.map((item, index) => (
                  <button
                    key={item.year}
                    type="button"
                    role="tab"
                    aria-selected={activeAward === index}
                    className={activeAward === index ? 'is-active' : ''}
                    onClick={() => setActiveAward(index)}
                  >
                    <strong>{item.year}</strong>
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={award.year}
                  className="mee-about-award-content"
                  role="tabpanel"
                  initial={
                    shouldReduceMotion
                      ? false
                      : { opacity: 0, y: 16, filter: 'blur(8px)' }
                  }
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  exit={
                    shouldReduceMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: -10, filter: 'blur(6px)' }
                  }
                  transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                >
                  <span>{award.eyebrow}</span>
                  <h2>
                    {award.title}
                    <small>{award.source}</small>
                  </h2>
                  <p>{award.copy}</p>
                  <b>{award.badge}</b>
                </motion.div>
              </AnimatePresence>
            </Reveal>
          </div>
        </section>

        <ContactCTA />
      </main>

      {/* 与 public-page-shell 一致：页脚需提升至 orb 背景之上，避免被 fixed 背景画布遮挡 */}
      <div className="relative z-10">
        <StarAIGCFooter />
      </div>
    </div>
  );
}

function MilestoneItem({
  item,
  index,
}: {
  item: (typeof milestones)[number];
  index: number;
}) {
  const pointerGlow = usePointerGlow<HTMLDivElement>();

  return (
    <article>
      <Reveal
        className="mee-about-milestone-reveal"
        delay={Math.min(index * 0.04, 0.12)}
        distance={64}
        duration={0.78}
      >
        <div className="mee-about-year">{item.year}</div>
        <div className="mee-about-milestone-content">
          <span className="mee-about-timeline-dot" />
          <div className="mee-about-milestone-card" {...pointerGlow}>
            <span>{item.eyebrow}</span>
            <h3>{item.title}</h3>
            <p>{item.copy}</p>
          </div>
        </div>
      </Reveal>
    </article>
  );
}

function SectionHeading({
  badge,
  title,
  accent,
  copy,
}: {
  badge: string;
  title: string;
  accent: string;
  copy: string;
}) {
  return (
    <Reveal className="mee-about-section-heading">
      <span>{badge}</span>
      <h2>
        {title}
        <strong>{accent}</strong>
      </h2>
      <p>{copy}</p>
    </Reveal>
  );
}
