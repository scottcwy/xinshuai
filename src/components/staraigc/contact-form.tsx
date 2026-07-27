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
    required = false,
    className?: string
  ) => (
    <label className={className}>
      <span>
        {label}
        {required ? ' *' : ''}
      </span>
      <input
        type={key === 'email' ? 'email' : 'text'}
        value={values[key]}
        name={key}
        autoComplete={
          key === 'email'
            ? 'email'
            : key === 'name'
              ? 'name'
              : key === 'company'
                ? 'organization'
                : 'off'
        }
        aria-invalid={Boolean(errors[key])}
        aria-describedby={errors[key] ? `${key}-error` : undefined}
        onChange={(event) => update(key, event.target.value)}
      />
      {errors[key] ? <small id={`${key}-error`}>{errors[key]}</small> : null}
    </label>
  );
  return (
    <form className="staraigc-contact-form" noValidate onSubmit={submit}>
      <h2 className="staraigc-contact-form__title">聊聊你的项目</h2>
      <div className="staraigc-contact-form__fields">
        {field('name', '姓名', true)}
        {field('company', '公司名称')}
        {field('email', '邮箱', true, 'is-full')}
        {field('budget', '预算范围', false, 'is-full')}
        <label className="is-full">
          <span>服务类型 *</span>
          <select
            value={values.service}
            name="service"
            aria-invalid={Boolean(errors.service)}
            aria-describedby={errors.service ? 'service-error' : undefined}
            onChange={(event) => update('service', event.target.value)}
          >
            <option value="">请选择服务类型</option>
            {services.map((service) => (
              <option key={service}>{service}</option>
            ))}
          </select>
          {errors.service ? (
            <small id="service-error">{errors.service}</small>
          ) : null}
        </label>
        <label className="is-full">
          <span>需求描述</span>
          <textarea
            rows={6}
            name="message"
            value={values.message}
            placeholder="请描述您的业务目标与当前挑战…"
            onChange={(event) => update('message', event.target.value)}
          />
        </label>
      </div>
      <button
        className="staraigc-contact-form__submit"
        type="submit"
        disabled={status === 'validating' || status === 'opening'}
      >
        <span>{status === 'opening' ? '正在打开邮件客户端…' : '发送咨询'}</span>
        <span className="staraigc-contact-form__submit-icon">
          {status === 'validating' || status === 'opening' ? (
            <LoaderCircle className="animate-spin" />
          ) : (
            <ArrowUpRight />
          )}
        </span>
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
