import { ArrowUpRight, Clock3, ListVideo } from 'lucide-react';

import { CloudHero } from '@/components/staraigc/cloud-hero';
import { MediaFrame } from '@/components/staraigc/media-frame';
import { OrbBackground } from '@/components/visuals/orb-background';
import { academyCourses } from '@/content/staraigc/academy';

import { StarPublicShell } from './public-shell';

export function AcademyPageBlock() {
  return (
    <StarPublicShell
      background={<OrbBackground position="fixed" />}
      lead={
        <CloudHero
          dataSection="academy-hero"
          titleId="academy-hero-title"
          eyebrow="项目实战 · 系统进阶"
          title="把 AI 工具"
          accent="练成创作能力。"
          description={
            <>
              不追逐零散技巧，用真实项目把提示、工作流与人的判断组织成
              <strong>可复用的方法</strong>。
            </>
          }
          actionHref="#academy-courses"
          actionLabel="探索学院课程"
          scrollLabel="SCROLL TO LEARN"
        />
      }
      contentId="academy-courses"
      eyebrow="LEARNING PATH"
      title="AIGC学院"
      intro="从单点工具到完整作品，用可跟做、可交付的项目路径建立稳定能力。"
    >
      <div className="staraigc-academy-intro">
        <p>从一条指令到一支完整短片，用项目把工具连接成方法。</p>
        <a
          href="https://academy.staraigc.cn/"
          target="_blank"
          rel="noreferrer"
          className="staraigc-primary"
        >
          进入学院
          <ArrowUpRight />
        </a>
      </div>
      <div className="staraigc-course-list">
        {academyCourses.map((course, index) => (
          <article key={course.id}>
            <div className="staraigc-course-index">0{index + 1}</div>
            <MediaFrame media={course.cover} />
            <div>
              <span>{course.category}</span>
              <a href={course.href} target="_blank" rel="noreferrer">
                <h2>{course.title}</h2>
              </a>
              <p>
                <ListVideo />
                {course.lessons} 课时 <Clock3 />
                {course.duration}
              </p>
              <a
                href={course.href}
                target="_blank"
                rel="noreferrer"
                className="staraigc-text-link"
              >
                立即学习
                <ArrowUpRight />
              </a>
            </div>
          </article>
        ))}
      </div>
    </StarPublicShell>
  );
}
