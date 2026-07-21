/**
 * Client-safe spec definitions for settings tests.
 * The server-side runner lives in settings-test.ts and imports these specs.
 *
 * Kept in its own file so the client bundle doesn't pull in provider SDKs.
 */

export interface TestField {
  name: string;
  label: string;
  type: 'text' | 'email' | 'number' | 'textarea';
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
}

export interface TestSpec {
  group: string;
  fields: TestField[];
}

export interface TestResult {
  success: boolean;
  message: string;
  details?: Record<string, string>;
}

export const testSpecs: Record<string, TestSpec> = {
  resend: {
    group: 'resend',
    fields: [
      {
        name: 'to',
        label: '收件邮箱',
        type: 'email',
        placeholder: 'you@example.com',
        required: true,
      },
    ],
  },
  stripe: {
    group: 'stripe',
    fields: [
      {
        name: 'amount',
        label: '金额（分）',
        type: 'number',
        defaultValue: '100',
        required: true,
      },
      {
        name: 'currency',
        label: '货币',
        type: 'text',
        defaultValue: 'usd',
        required: true,
      },
      {
        name: 'description',
        label: '描述',
        type: 'text',
        defaultValue: '测试结账',
      },
    ],
  },
  creem: {
    group: 'creem',
    fields: [
      {
        name: 'productId',
        label: 'Creem 产品 ID',
        type: 'text',
        placeholder: 'prod_xxx',
        required: true,
      },
      {
        name: 'description',
        label: '描述',
        type: 'text',
        defaultValue: '测试结账',
      },
    ],
  },
  paypal: {
    group: 'paypal',
    fields: [
      {
        name: 'amount',
        label: '金额（分）',
        type: 'number',
        defaultValue: '100',
        required: true,
      },
      {
        name: 'currency',
        label: '货币',
        type: 'text',
        defaultValue: 'USD',
        required: true,
      },
      {
        name: 'description',
        label: '描述',
        type: 'text',
        defaultValue: '测试结账',
      },
    ],
  },
  alipay: {
    group: 'alipay',
    fields: [
      {
        name: 'amount',
        label: '金额（分）',
        type: 'number',
        defaultValue: '1',
        required: true,
      },
      {
        name: 'description',
        label: '描述',
        type: 'text',
        defaultValue: '测试结账',
      },
    ],
  },
  wechat: {
    group: 'wechat',
    fields: [
      {
        name: 'amount',
        label: '金额（分）',
        type: 'number',
        defaultValue: '1',
        required: true,
      },
      {
        name: 'description',
        label: '描述',
        type: 'text',
        defaultValue: '测试结账',
      },
    ],
  },
  r2: {
    group: 'r2',
    fields: [
      {
        name: 'filename',
        label: '测试文件名',
        type: 'text',
        defaultValue: 'fuguang-aigc-settings-test.txt',
      },
    ],
  },
  openai: {
    group: 'openai',
    fields: [
      {
        name: 'model',
        label: '模型',
        type: 'text',
        defaultValue: 'gpt-4o-mini',
        required: true,
      },
      {
        name: 'prompt',
        label: '提示词',
        type: 'textarea',
        defaultValue: '请回复一句简短的问候。',
        required: true,
      },
    ],
  },
  anthropic: {
    group: 'anthropic',
    fields: [
      {
        name: 'model',
        label: '模型',
        type: 'text',
        defaultValue: 'claude-haiku-4-5',
        required: true,
      },
      {
        name: 'prompt',
        label: '提示词',
        type: 'textarea',
        defaultValue: '请回复一句简短的问候。',
        required: true,
      },
    ],
  },
  replicate: {
    group: 'replicate',
    fields: [
      {
        name: 'model',
        label: '模型',
        type: 'text',
        defaultValue: 'black-forest-labs/flux-schnell',
        required: true,
      },
      {
        name: 'prompt',
        label: '提示词',
        type: 'textarea',
        defaultValue: '一只小红方块，产品摄影',
        required: true,
      },
    ],
  },
  fal: {
    group: 'fal',
    fields: [
      {
        name: 'model',
        label: '模型',
        type: 'text',
        defaultValue: 'fal-ai/flux/schnell',
        required: true,
      },
      {
        name: 'prompt',
        label: '提示词',
        type: 'textarea',
        defaultValue: '一只小红方块，产品摄影',
        required: true,
      },
    ],
  },
};

export function getTestSpec(group: string): TestSpec | undefined {
  return testSpecs[group];
}

export function getTestableGroups(): string[] {
  return Object.keys(testSpecs);
}
