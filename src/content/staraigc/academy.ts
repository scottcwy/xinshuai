import type { AcademyCourse } from './types';

const course = (
  id: string,
  category: string,
  lessons: number,
  duration: string,
  title: string
): AcademyCourse => ({
  id,
  category,
  lessons,
  duration,
  title,
  href: `https://academy.staraigc.cn/courses/${id}`,
  cover: {
    alt: `${title}课程封面`,
    kind: 'placeholder',
    width: 1280,
    height: 800,
  },
});
export const academyCourses = [
  course('3', '入门', 1, '60min', 'Prompt Engineering：AI指令工程精讲'),
  course('4', '进阶', 8, '320min', 'AI影视导演课：从剧本到成片'),
  course('5', '创作', 15, '350min', 'AI图像设计实战课：从入门到商业变现'),
  course('2', '创作', 35, '860min', 'AIGC短片实战营：零基础也能出作品'),
];
