import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ChevronDown } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';

import type { HomeContentFaq } from '@/lib/staraigc-public-content';

interface FAQRevealProps {
  children: ReactNode;
  className?: string;
  duration: number;
}

function FAQReveal({ children, className, duration }: FAQRevealProps) {
  const shouldReduceMotion = useReducedMotion();

  return (
    <motion.div
      className={className}
      initial={shouldReduceMotion ? false : { opacity: 0, y: 100 }}
      whileInView={{ opacity: 1, y: 0, filter: 'none' }}
      viewport={{ once: true, amount: 0.05 }}
      transition={{
        duration: shouldReduceMotion ? 0 : duration,
        ease: [0.25, 0.1, 0.25, 1],
      }}
    >
      {children}
    </motion.div>
  );
}

interface FAQItemProps {
  answer: string;
  number: string;
  open: boolean;
  question: string;
  onToggle: () => void;
}

function FAQItem({ answer, number, open, question, onToggle }: FAQItemProps) {
  const id = useId();
  const panelId = `staraigc-faq-panel-${id}`;
  const triggerId = `staraigc-faq-trigger-${id}`;
  const panelInnerRef = useRef<HTMLDivElement>(null);
  const [panelHeight, setPanelHeight] = useState(0);

  useLayoutEffect(() => {
    const node = panelInnerRef.current;
    if (!node) return;

    const measure = () => setPanelHeight(node.scrollHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <article
      className="staraigc-glass staraigc-faq-item"
      data-open={open || undefined}
    >
      <h3>
        <button
          id={triggerId}
          type="button"
          className="staraigc-faq-trigger"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
        >
          <span className="staraigc-faq-number">{number}.</span>
          <span className="staraigc-faq-question">{question}</span>
          <ChevronDown aria-hidden="true" className="staraigc-faq-icon" />
        </button>
      </h3>
      <div
        id={panelId}
        role="region"
        aria-labelledby={triggerId}
        aria-hidden={!open}
        className="staraigc-faq-panel"
        style={{ height: open ? panelHeight : 0 }}
      >
        <div ref={panelInnerRef} className="staraigc-faq-panel-inner">
          <p className="staraigc-faq-answer">{answer}</p>
        </div>
      </div>
    </article>
  );
}

export function StarFAQ({ content }: { content: HomeContentFaq }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <section
      id="faq"
      className="staraigc-section staraigc-faq-section"
      aria-labelledby="staraigc-faq-title"
    >
      <div className="staraigc-container">
        <FAQReveal className="staraigc-faq-heading" duration={0.8}>
          <p className="staraigc-faq-label">{content.label}</p>
          <h2 id="staraigc-faq-title" className="staraigc-faq-title">
            {content.title}
          </h2>
          <p className="staraigc-faq-description">{content.description}</p>
        </FAQReveal>

        <div className="staraigc-faq-list">
          {content.items.map((item, index) => {
            const number = String(index + 1).padStart(2, '0');

            return (
              <FAQReveal key={item.question} duration={1 + index * 0.2}>
                <FAQItem
                  answer={item.answer}
                  number={number}
                  open={openIndex === index}
                  question={item.question}
                  onToggle={() =>
                    setOpenIndex((current) =>
                      current === index ? null : index
                    )
                  }
                />
              </FAQReveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
