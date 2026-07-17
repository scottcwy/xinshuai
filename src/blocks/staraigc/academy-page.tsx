import { ArrowUpRight, Clock3, ListVideo } from 'lucide-react';

import { MediaFrame } from '@/components/staraigc/media-frame';
import { OrbBackground } from '@/components/visuals/orb-background';
import { academyCourses } from '@/content/staraigc/academy';

import { StarPublicShell } from './public-shell';

export function AcademyPageBlock() {
  return (
    <StarPublicShell
      background={<OrbBackground position="fixed" />}
      eyebrow="系统学习"
      title="AIGC 学院"
      intro="掌握最新 AI 技能，洞察行业前沿动态"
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
