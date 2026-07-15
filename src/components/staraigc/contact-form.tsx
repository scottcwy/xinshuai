import { useState, type FormEvent } from 'react';
import { ArrowUpRight, LoaderCircle, RotateCcw } from 'lucide-react';

import type {
  ContactErrors,
  ContactFormValues,
} from '@/content/staraigc/contact';

type Status = 'idle' | 'validating' | 'opening' | 'success' | 'error';
type Props = {
  initialValues: ContactFormValues;
  services: readonly string[];
  validate: (value: ContactFormValues) => ContactErrors;
  buildMailto: (value: ContactFormValues) => string;
};

export function ContactForm({
  initialValues,
  services,
  validate,
  buildMailto,
}: Props) {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<ContactErrors>({});
  const [status, setStatus] = useState<Status>('idle');
  const update = (key: keyof ContactFormValues, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setStatus('validating');
    const nextErrors = validate(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setStatus('idle');
      return;
    }
    setStatus('opening');
    await Promise.resolve();
    try {
      window.location.href = buildMailto(values);
      setStatus('success');
    } catch {
      setStatus('error');
    }
  };
  const field = (
    key: keyof ContactFormValues,
    label: string,
    required = false
  ) => (
    <label>
      <span>
        {label}
        {required ? ' *' : ''}
      </span>
      <input
        type={key === 'email' ? 'email' : 'text'}
        value={values[key]}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={errors[key] ? `${key}-error` : undefined}
        onChange={(event) => update(key, event.target.value)}
      />
      {errors[key] ? <small id={`${key}-error`}>{errors[key]}</small> : null}
    </label>
  );
  return (
    <form className="staraigc-contact-form" noValidate onSubmit={submit}>
      <div className="staraigc-form-grid">
        {field('email', '邮箱', true)}
        {field('name', '姓名', true)}
        {field('company', '公司名称')}
        <label>
          <span>服务类型 *</span>
          <select
            value={values.service}
            aria-invalid={Boolean(errors.service)}
            onChange={(event) => update('service', event.target.value)}
          >
            <option value="">请选择服务类型</option>
            {services.map((service) => (
              <option key={service}>{service}</option>
            ))}
          </select>
          {errors.service ? <small>{errors.service}</small> : null}
        </label>
        {field('budget', '预算范围')}
      </div>
      <label>
        <span>需求描述</span>
        <textarea
          rows={6}
          value={values.message}
          placeholder="请描述您的需求..."
          onChange={(event) => update('message', event.target.value)}
        />
      </label>
      <button
        className="staraigc-primary"
        type="submit"
        disabled={status === 'validating' || status === 'opening'}
      >
        {status === 'validating' || status === 'opening' ? (
          <LoaderCircle className="animate-spin" />
        ) : (
          <ArrowUpRight />
        )}
        {status === 'opening' ? '正在打开邮件客户端…' : '发送咨询'}
      </button>
      <div className="staraigc-form-status" aria-live="polite">
        {status === 'success' ? (
          <p>已为你打开邮件客户端。请在邮件应用中确认并发送。</p>
        ) : null}
        {status === 'error' ? (
          <p>
            未能打开邮件客户端，输入已保留。
            <button type="submit">
              <RotateCcw />
              重试
            </button>{' '}
            或发送邮件至{' '}
            <a href="mailto:hello@staraigc.cn">hello@staraigc.cn</a>
          </p>
        ) : null}
      </div>
    </form>
  );
}
