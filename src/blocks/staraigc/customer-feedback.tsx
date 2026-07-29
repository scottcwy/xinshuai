import {
  Clapperboard,
  GraduationCap,
  MessageSquareQuote,
  Sparkles,
  Star,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

import type { PublicHomeContent } from '@/lib/staraigc-public-content';
import { Reveal } from '@/components/motion/reveal';

type FeedbackItem = PublicHomeContent['feedback']['items'][number];

// 图标只做视觉点缀，按条目位置轮换，不进内容配置。
const featuredIcon = Workflow;
const supportingIcons: readonly LucideIcon[] = [
  Clapperboard,
  GraduationCap,
  Sparkles,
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

function FeedbackIdentity({
  feedback,
  icon: Icon,
}: {
  feedback: FeedbackItem;
  icon: LucideIcon;
}) {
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

export function CustomerFeedbackSection({
  content,
}: {
  content: PublicHomeContent['feedback'];
}) {
  const [featured, ...supporting] = content.items;
  if (!featured) return null;

  return (
    <section
      className="staraigc-section staraigc-feedback-section"
      aria-labelledby="customer-feedback-title"
    >
      <div className="staraigc-container">
        <Reveal className="staraigc-feedback-heading">
          <div>
            <p className="staraigc-feedback-eyebrow">{content.label}</p>
            <h2 id="customer-feedback-title">
              {content.title}
              <span>{content.accent}</span>
            </h2>
          </div>
          <p>{content.description}</p>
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
                <span>{content.badge}</span>
              </div>
              <blockquote>“{featured.quote}”</blockquote>
              <footer>
                <FeedbackIdentity feedback={featured} icon={featuredIcon} />
                <span className="staraigc-feedback-result">
                  {content.highlight}
                </span>
              </footer>
            </article>
          </Reveal>

          <div className="staraigc-feedback-stack">
            {supporting.map((feedback, index) => (
              <Reveal
                key={feedback.id}
                className="staraigc-feedback-supporting"
                delay={index * 0.08}
                distance={28}
              >
                <article className="staraigc-feedback-card staraigc-feedback-card--compact">
                  <blockquote>“{feedback.quote}”</blockquote>
                  <footer>
                    <FeedbackIdentity
                      feedback={feedback}
                      icon={supportingIcons[index % supportingIcons.length]}
                    />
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
