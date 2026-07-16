import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

import { faqContent } from './content';

export function StarFAQ() {
  return (
    <section
      id="faq"
      className="staraigc-section staraigc-faq-section"
      aria-labelledby="staraigc-faq-title"
    >
      <div className="staraigc-container grid gap-12 lg:grid-cols-[0.72fr_1.28fr] lg:gap-20">
        <div className="lg:sticky lg:top-32 lg:self-start">
          <p className="staraigc-eyebrow">{faqContent.label}</p>
          <h2 id="staraigc-faq-title" className="staraigc-section-title">
            关于合作，
            <span className="staraigc-gradient-text">你可能还想知道。</span>
          </h2>
          <p className="staraigc-muted mt-6 max-w-lg text-base leading-8">
            {faqContent.description}
          </p>
        </div>

        <Accordion className="staraigc-faq-list">
          {faqContent.items.map((item, index) => {
            const number = String(index + 1).padStart(2, '0');

            return (
              <AccordionItem
                key={item.question}
                value={`faq-${number}`}
                className="staraigc-glass staraigc-faq-item"
              >
                <AccordionTrigger className="cursor-pointer gap-5 px-5 py-6 text-left hover:no-underline sm:px-7 sm:py-7">
                  <span className="staraigc-faq-number">{number}.</span>
                  <span className="staraigc-faq-question">{item.question}</span>
                </AccordionTrigger>
                <AccordionContent className="px-5 pb-6 sm:px-7 sm:pb-7">
                  <p className="staraigc-faq-answer">{item.answer}</p>
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      </div>
    </section>
  );
}
