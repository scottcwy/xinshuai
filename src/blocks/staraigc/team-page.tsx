import { useState } from 'react';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import {
  usePublicTeam,
  type PublicTeamMember,
} from '@/lib/staraigc-public-content';
import { MediaFrame } from '@/components/staraigc/media-frame';
import { Pagination } from '@/components/staraigc/pagination';

import { StarPublicShell } from './public-shell';

const TEAM_PAGE_SIZE = 6;
const WORK_PAGE_SIZE = 3;

export function TeamPageBlock() {
  const team = usePublicTeam();
  const [page, setPage] = useState(1);

  return (
    <StarPublicShell
      eyebrow="共同创造"
      title="我们的团队"
      intro="我们是您的合作伙伴，共同打造卓越的数字体验。"
    >
      {team.isPending ? (
        <div className="staraigc-empty" role="status">
          <h2>正在加载团队成员</h2>
        </div>
      ) : team.isError ? (
        <div className="staraigc-empty" role="alert">
          <h2>团队信息暂时无法加载</h2>
        </div>
      ) : team.data.length === 0 ? (
        <div className="staraigc-empty">
          <h2>团队信息正在整理中</h2>
        </div>
      ) : (
        <TeamMemberGrid
          members={team.data}
          page={page}
          onPageChange={setPage}
        />
      )}
    </StarPublicShell>
  );
}

function TeamMemberGrid({
  members,
  page,
  onPageChange,
}: {
  members: readonly PublicTeamMember[];
  page: number;
  onPageChange: (page: number) => void;
}) {
  const pageCount = Math.ceil(members.length / TEAM_PAGE_SIZE);
  const currentPage = Math.min(page, pageCount);
  const visibleMembers = members.slice(
    (currentPage - 1) * TEAM_PAGE_SIZE,
    currentPage * TEAM_PAGE_SIZE
  );

  return (
    <>
      <div className="staraigc-team-grid">
        {visibleMembers.map((member) => (
          <Link
            key={member.id}
            href={`/team/${member.id}`}
            className="staraigc-person"
          >
            <MediaFrame
              media={{
                src: member.portraitImage?.url,
                alt: `${member.name}，团队成员`,
                kind: member.portraitImage ? 'image' : 'placeholder',
                width: 900,
                height: 1120,
              }}
            />
            <span>{member.role}</span>
            <h2>{member.name}</h2>
            <ArrowUpRight />
          </Link>
        ))}
      </div>
      <Pagination
        page={currentPage}
        pageCount={pageCount}
        ariaLabel="团队成员翻页"
        onPageChange={onPageChange}
      />
    </>
  );
}

export function PublicTeamDetailPage({ memberId }: { memberId: string }) {
  const team = usePublicTeam();
  const member = team.data?.find((item) => item.id === memberId);

  if (team.isPending) return <TeamDetailState title="正在加载团队成员" />;
  if (team.isError || !member) {
    return <TeamDetailState title="团队成员不存在或暂时无法加载" />;
  }
  return <TeamDetailBlock key={member.id} member={member} />;
}

function TeamDetailState({ title }: { title: string }) {
  return (
    <StarPublicShell eyebrow="TEAM" title={title} intro="">
      <Link href="/team" className="staraigc-back">
        <ArrowLeft />
        返回团队
      </Link>
    </StarPublicShell>
  );
}

function TeamDetailBlock({ member }: { member: PublicTeamMember }) {
  const [workPage, setWorkPage] = useState(1);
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
        <MediaFrame
          media={{
            src: member.portraitImage?.url,
            alt: `${member.name}，团队成员`,
            kind: member.portraitImage ? 'image' : 'placeholder',
            width: 900,
            height: 1120,
          }}
        />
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
        {member.experienceItems.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </section>
      {member.portfolioCases.length ? (
        <MemberWorkGrid
          member={member}
          page={workPage}
          onPageChange={setWorkPage}
        />
      ) : null}
    </StarPublicShell>
  );
}

function MemberWorkGrid({
  member,
  page,
  onPageChange,
}: {
  member: PublicTeamMember;
  page: number;
  onPageChange: (page: number) => void;
}) {
  const works = member.portfolioCases;
  const pageCount = Math.ceil(works.length / WORK_PAGE_SIZE);
  const currentPage = Math.min(page, pageCount);
  const visibleWorks = works.slice(
    (currentPage - 1) * WORK_PAGE_SIZE,
    currentPage * WORK_PAGE_SIZE
  );

  return (
    <section className="staraigc-subsection">
      <h2>作品集</h2>
      <div className="staraigc-work-grid">
        {visibleWorks.map((work) => (
          <article key={work.id}>
            <MediaFrame
              media={{
                src: work.coverImage?.url,
                alt: work.title,
                kind: work.coverImage ? 'image' : 'placeholder',
                width: 16,
                height: 10,
              }}
            />
            <h3>
              <Link href={`/portfolio/${work.id}`}>{work.title}</Link>
            </h3>
          </article>
        ))}
      </div>
      <Pagination
        page={currentPage}
        pageCount={pageCount}
        ariaLabel="作品集翻页"
        onPageChange={onPageChange}
      />
    </section>
  );
}
