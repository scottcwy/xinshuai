import type { PortfolioCase, PortfolioCategory } from './types';

const cover = (title: string): PortfolioCase['cover'] => ({
  alt: `${title}项目封面`,
  kind: 'placeholder',
  width: 1600,
  height: 1000,
});
const workflowSections = (
  problem: string,
  items: string[],
  result?: string
): PortfolioCase['sections'] => [
  { title: '业务问题', body: problem },
  { title: '工作流亮点', items },
  ...(result ? [{ title: '成果展示', body: result }] : []),
];

export const portfolioCases: PortfolioCase[] = [
  {
    id: '5',
    category: '商业影像',
    classification: '商业影像品牌策划',
    title: '商业化广告短片：夏日冰淇淋宣传片',
    client: '冷饮厂商',
    completedAt: '2026 年 05 月',
    lead: '钱多多',
    cover: cover('夏日冰淇淋宣传片'),
  },
  {
    id: '4',
    category: '商业影像',
    classification: '商业影像品牌策划',
    title: '商业化广告短片：超人怪兽玩具套装',
    client: '玩具正斗村',
    completedAt: '2026 年 04 月',
    lead: '瓦拉',
    cover: cover('超人怪兽玩具套装'),
  },
  {
    id: '3',
    category: 'AI 工作流',
    classification: 'AI 工作流自动化',
    title: 'AI 内容生产工作流：自媒体文图自动化',
    client: '品牌内容运营团队',
    completedAt: '2026 年 04 月',
    lead: 'sseeaa',
    cover: cover('自媒体文图自动化'),
    overview:
      '将内容团队日常生产拆解成 AI 工作流，让一个选题快速生成多平台、多格式、多版本内容资产。',
    sections: workflowSections(
      '选题、检索、写作、改写、视觉生成与数据复盘分散在不同工具，协作成本高。',
      [
        '生成结合热点、用户问题与历史数据的选题池',
        '从企业知识库检索案例、课程与历史文章',
        '同步生成公众号、小红书和多版本视觉素材',
        '分析阅读、收藏、评论和转化数据并优化下一轮选题',
      ],
      '公众号文章、小红书笔记、封面、首图、步骤信息图与发布素材包。'
    ),
  },
  {
    id: '2',
    category: 'AI 工作流',
    classification: 'AI 工作流自动化',
    title: '本地部署 AI 客服：小红书私信自动回复',
    client: '小红书品牌方',
    completedAt: '2026 年 02 月',
    lead: 'sseeaa',
    cover: cover('小红书私信自动回复'),
    overview:
      '通过本地 AI 客服系统处理小红书品牌私信，降低重复客服成本和数据外传风险。',
    sections: workflowSections(
      '重复咨询占用客服时间，私信数据与品牌知识分散，敏感承诺缺少审核。',
      [
        '识别课程、价格、商务合作、投诉售后等意图',
        '从本地知识库检索产品、活动与常见问题',
        '按品牌语气生成候选回复并支持人工接管',
        '审核价格承诺、退款、敏感词和负面情绪',
        '将高意向客户沉淀为销售线索并同步 CRM',
      ],
      '小红书私信进入→AI 生成回复→人工接管与线索沉淀。'
    ),
  },
  {
    id: '1',
    category: 'AI 工作流',
    classification: 'AI 工作流自动化',
    title: '企业 AI 销售 CRM 管理系统',
    client: '中大型销售团队',
    completedAt: '2026 年 05 月',
    lead: 'sseeaa',
    cover: cover('企业 AI 销售 CRM 管理系统'),
    overview:
      '面向中大型销售团队的 AI 销售经营中台，统一管理线索、客户、商机、跟进任务、销售预测和团队协同。',
    sections: workflowSections(
      '线索来源分散、客户跟进不及时、商机阶段不透明、销售动作难复盘。',
      [
        'AI 线索评分与客户等级/跟进优先级推荐',
        '汇总沟通记录生成客户画像',
        '按客户阶段生成跟进建议、话术和推荐案例',
        '预测商机赢单概率并提醒主管介入',
        '将会议纪要、报价、合同、回款转成任务',
      ],
      '销售驾驶舱、商机漏斗、客户档案、AI 工作流与自动化规则。'
    ),
  },
];

export const portfolioCategories: PortfolioCategory[] = [
  '全部',
  'AI 工作流',
  '商业影像',
  'AIGC 培训',
];
export const getPortfolioCase = (id: string) =>
  portfolioCases.find((item) => item.id === id);
export const filterPortfolio = (category: PortfolioCategory) =>
  category === '全部'
    ? portfolioCases
    : portfolioCases.filter((item) => item.category === category);

export const PORTFOLIO_PAGE_SIZE = 6;

export function paginatePortfolio<T>(
  items: readonly T[],
  requestedPage: number
) {
  const pageCount = Math.ceil(items.length / PORTFOLIO_PAGE_SIZE);
  const page = pageCount
    ? Math.min(Math.max(1, Math.floor(requestedPage)), pageCount)
    : 1;
  const start = (page - 1) * PORTFOLIO_PAGE_SIZE;

  return {
    items: items.slice(start, start + PORTFOLIO_PAGE_SIZE),
    page,
    pageCount,
  };
}
