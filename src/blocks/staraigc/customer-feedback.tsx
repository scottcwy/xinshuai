import {
  Clapperboard,
  GraduationCap,
  MessageSquareQuote,
  Sparkles,
  Star,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

import { Reveal } from '@/components/motion/reveal';

type Feedback = {
  quote: string;
  author: string;
  project: string;
  icon: LucideIcon;
};

const featuredFeedback: Feedback = {
  quote:
    '以前团队讨论的是该用哪个 AI 工具，现在我们会先把业务问题拆成流程，再判断 AI 应该进入哪个环节。方案更容易执行，也更容易持续优化。',
  author: '企业 AI 工作流合作方（匿名）',
  project: '销售运营项目',
  icon: Workflow,
};

const supportingFeedback: Feedback[] = [
  {
    quote:
      '从创意方向、生成素材到后期交付都被放进同一套标准里，沟通不再停留在“感觉差不多”，每一步都有明确依据。',
    author: '商业影像合作方（匿名）',
    project: '品牌内容项目',
    icon: Clapperboard,
  },
  {
    quote:
      '培训没有堆工具清单，而是直接围绕岗位任务练习。团队回到工作现场后，知道下一步应该怎么用。',
    author: '企业培训合作方（匿名）',
    project: '团队能力建设',
    icon: GraduationCap,
  },
  {
    quote:
      '内容生产终于从零散尝试变成稳定流程，选题、资料检索和多平台改写之间的衔接清楚了很多。',
    author: '内容运营合作方（匿名）',
    project: '内容工作流项目',
    icon: Sparkles,
  },
];

function Rating({ labelled = false }: { labelled?: boolean }) {
  return (
    <span
      className="staraigc-feedback-rating"
      aria-label={labelled ? '5 星评价' : undefined}
      aria-hidden={labelled ? undefined : 'true'}
    >
      {Array.from({ length: 5 }, (_, index) => (
        <Star key={index} fill="currentColor" strokeWidth={1.5} />
      ))}
    </span>
  );
}

function FeedbackIdentity({ feedback }: { feedback: Feedback }) {
  const Icon = feedback.icon;

  return (
    <div className="staraigc-feedback-identity">
      <span className="staraigc-feedback-mark" aria-hidden="true">
        <Icon />
      </span>
      <span>
        <strong>{feedback.author}</strong>
        <small>{feedback.project}</small>
      </span>
    </div>
  );
}

export function CustomerFeedbackSection() {
  return (
    <section
      className="staraigc-section staraigc-feedback-section"
      aria-labelledby="customer-feedback-title"
    >
      <div className="staraigc-container">
        <Reveal className="staraigc-feedback-heading">
          <div>
            <p className="staraigc-feedback-eyebrow">合作反馈</p>
            <h2 id="customer-feedback-title">
              来自项目现场的
              <span>真实回声。</span>
            </h2>
          </div>
          <p>
            工具会更新，业务目标不会。我们更关心方案进入团队后，是否真的变得清楚、稳定、可执行。
          </p>
        </Reveal>

        <div className="staraigc-feedback-grid">
          <Reveal className="staraigc-feedback-featured" distance={36}>
            <article className="staraigc-feedback-card staraigc-feedback-card--featured">
              <MessageSquareQuote
                className="staraigc-feedback-quote-mark"
                aria-hidden="true"
              />
              <div className="staraigc-feedback-rating-row">
                <Rating labelled />
                <span>项目合作反馈</span>
              </div>
              <blockquote>“{featuredFeedback.quote}”</blockquote>
              <footer>
                <FeedbackIdentity feedback={featuredFeedback} />
                <span className="staraigc-feedback-result">流程更清晰</span>
              </footer>
            </article>
          </Reveal>

          <div className="staraigc-feedback-stack">
            {supportingFeedback.map((feedback, index) => (
              <Reveal
                key={feedback.author}
                className="staraigc-feedback-supporting"
                delay={index * 0.08}
                distance={28}
              >
                <article className="staraigc-feedback-card staraigc-feedback-card--compact">
                  <blockquote>“{feedback.quote}”</blockquote>
                  <footer>
                    <FeedbackIdentity feedback={feedback} />
                    <Rating />
                  </footer>
                </article>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
