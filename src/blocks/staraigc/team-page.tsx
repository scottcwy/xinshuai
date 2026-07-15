import { ArrowLeft, ArrowUpRight } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { MediaFrame } from '@/components/staraigc/media-frame';
import { teamMembers, type getTeamMember } from '@/content/staraigc/team';

import { StarPublicShell } from './public-shell';

export function TeamPageBlock() {
  return (
    <StarPublicShell
      eyebrow="共同创造"
      title="我们的团队"
      intro="我们是您的合作伙伴，共同打造卓越的数字体验。"
    >
      <div className="staraigc-team-grid">
        {teamMembers.map((member, index) => (
          <Link
            key={member.id}
            href={`/team/${member.id}`}
            className={`staraigc-person ${index % 3 === 1 ? 'is-offset' : ''}`}
          >
            <MediaFrame media={member.portrait} />
            <span>{member.role}</span>
            <h2>{member.name}</h2>
            <ArrowUpRight />
          </Link>
        ))}
      </div>
    </StarPublicShell>
  );
}
type Member = NonNullable<ReturnType<typeof getTeamMember>>;
export function TeamDetailBlock({ member }: { member: Member }) {
  const details = [
    ['所在地', member.location],
    ['职位', member.role],
    ['从业年限', member.experience],
    ['专业', member.education],
    ['荣誉', member.honors],
  ].filter((item): item is string[] => Boolean(item[1]));
  return (
    <StarPublicShell
      eyebrow="团队详情"
      title={
        <>
          {member.role}
          <span className="staraigc-accent">{member.name}</span>
        </>
      }
      intro="我们是您的合作伙伴，共同打造卓越的数字体验。"
    >
      <Link href="/team" className="staraigc-back">
        <ArrowLeft />
        返回团队
      </Link>
      <div className="staraigc-detail-lead">
        <MediaFrame media={member.portrait} />
        <div>
          <p className="staraigc-lead-copy">{member.bio}</p>
          <dl>
            {details.map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <section className="staraigc-subsection staraigc-prose">
        <h2>工作经历</h2>
        {member.experienceText.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </section>
      {member.works?.length ? (
        <section className="staraigc-subsection">
          <h2>作品集</h2>
          <div className="staraigc-work-grid">
            {member.works.map((work) => (
              <article key={work.title}>
                <MediaFrame
                  media={
                    work.media ?? {
                      alt: work.title,
                      kind: work.kind,
                      width: 16,
                      height: 10,
                    }
                  }
                />
                <h3>{work.title}</h3>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </StarPublicShell>
  );
}
