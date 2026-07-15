import type { TeamMember } from './types';

const portrait = (name: string): TeamMember['portrait'] => ({
  alt: `${name}，浮光AIGC团队成员`,
  kind: 'placeholder',
  width: 900,
  height: 1120,
});

export const teamMembers: TeamMember[] = [
  {
    id: '5',
    name: '瓦拉',
    role: 'AIGC 讲师',
    location: '中国 · 南京',
    experience: '10 年',
    education: '西安交通大学',
    honors: '小红书特邀种草学讲师 / 年度优秀新媒体实战讲师',
    bio: '操盘乐刻运动、花西子等新消费品牌 AIGC 全域营销战役；AI 辅助广告投放效率提升 40%，累计投放总额超 3000 万，并完成抖音×小红书矩阵运营与学员辅导 2000+。',
    experienceText: [
      '深耕互联网营销、新媒体运营与 AIGC+新媒体营销，熟悉 Midjourney、ChatGPT、即梦等工具。',
      '主讲 AIGC 赋能新媒体营销、爆款内容 SOP、AI 工具降本增效等课程。',
    ],
    portrait: portrait('瓦拉'),
    works: [
      { title: '创意广告片｜玩具套装', kind: 'video' },
      { title: '创意广告片｜安慕希酸奶', kind: 'video' },
    ],
  },
  {
    id: '4',
    name: 'Anson',
    role: 'AIGC 导演',
    location: '中国 · 南京',
    experience: '8 年',
    education: '浙江传媒学院',
    honors: '职业编导 / 微电影执行导演',
    bio: '作品获优酷“青创计划”年度最佳微电影奖、爱奇艺“奇遇·社会单元”优秀作品；自媒体编导作品单条播放量最高超过 3000 万，系列短视频累计全网播放量超过 3 亿。',
    experienceText: [
      '曾任微电影执行导演，负责影视项目调度与拍摄执行。',
      '将传统影视叙事、镜头语言与 AI 生成融合，聚焦剧情类影像、微电影、短片和品牌故事。',
    ],
    portrait: portrait('Anson'),
  },
  {
    id: '6',
    name: '钱多多',
    role: 'AIGC 导演',
    location: '中国 · 南京',
    experience: '3 年',
    education: '南京工业大学',
    bio: '视觉传媒专业背景，擅长商业广告与短片创作，持续寻找技术效率与艺术表达之间的平衡。',
    experienceText: [
      '熟悉视觉设计、Midjourney、Runway / Kling、ControlNet 与 DaVinci。',
      '形成“AI 生图→分镜设计→AI 视频生成→精剪包装”的完整制作流。',
    ],
    portrait: portrait('钱多多'),
    works: [{ title: '商业化视频｜冰淇淋宣传', kind: 'video' }],
  },
  {
    id: '7',
    name: '松松',
    role: '签约 AIGC 导演',
    location: '中国 · 成都',
    experience: '7 年',
    honors:
      'AIGC 影像导演｜商业视觉创作者｜摄像后期全流程制作人｜AI 影像内容解决方案创作者',
    bio: '可独立完成创意策划、脚本分镜、提示词设计、画面生成、视频合成到成片交付，覆盖商业广告、电影感、写实影像、品牌宣传、微电影和新媒体视觉。',
    experienceText: [
      '拥有 5 年以上摄像及后期经验、2 年以上 AIGC 内容制作经验。',
      '熟悉 Premiere Pro、Photoshop、After Effects、剪映与 DaVinci Resolve。',
    ],
    portrait: portrait('松松'),
    works: ['星际归来', '户外品牌', '水烟店', '复古蓝牙音响'].map((title) => ({
      title: `商业化视频｜${title}`,
      kind: 'video' as const,
    })),
  },
];

export const getTeamMember = (id: string) =>
  teamMembers.find((item) => item.id === id);
