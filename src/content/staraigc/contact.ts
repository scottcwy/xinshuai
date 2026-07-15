export type ContactFormValues = {
  email: string;
  name: string;
  company: string;
  service: string;
  budget: string;
  message: string;
};
export type ContactErrors = Partial<Record<keyof ContactFormValues, string>>;
export const emptyContactValues: ContactFormValues = {
  email: '',
  name: '',
  company: '',
  service: '',
  budget: '',
  message: '',
};

export function validateContact(values: ContactFormValues): ContactErrors {
  const errors: ContactErrors = {};
  if (!values.email.trim()) errors.email = '请输入邮箱';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
    errors.email = '请输入有效邮箱';
  if (!values.name.trim()) errors.name = '请输入姓名';
  if (!values.service.trim()) errors.service = '请选择服务类型';
  return errors;
}

export function buildContactMailto(values: ContactFormValues) {
  const subject = `${values.service}咨询｜${values.name}`;
  const body = [
    `邮箱：${values.email}`,
    `姓名：${values.name}`,
    `公司名称：${values.company || '未填写'}`,
    `服务类型：${values.service}`,
    `预算范围：${values.budget || '未填写'}`,
    `需求描述：${values.message || '未填写'}`,
  ].join('\n');
  return `mailto:hello@staraigc.cn?${new URLSearchParams({ subject, body }).toString()}`;
}

export const officeLocations = [
  {
    city: '南京',
    address: '南京市建邺区，星枢 AI 总部',
    email: 'nanjing@staraigc.cn',
  },
  {
    city: '上海',
    address: '上海市浦东新区，联合办公空间',
    email: 'shanghai@staraigc.cn',
  },
  {
    city: '北京',
    address: '北京市朝阳区，合作伙伴空间',
    email: 'beijing@staraigc.cn',
  },
] as const;
