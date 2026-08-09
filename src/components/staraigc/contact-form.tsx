import { useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, LoaderCircle, RotateCcw } from 'lucide-react';

import { apiPost } from '@/lib/api-client';
import { usePublicSiteConfig } from '@/lib/staraigc-public-content';
import type {
  ContactErrors,
  ContactFormValues,
} from '@/content/staraigc/contact';

type Status = 'idle' | 'validating' | 'submitting' | 'success' | 'error';
type Props = {
  initialValues: ContactFormValues;
  validate: (value: ContactFormValues) => ContactErrors;
};

export function ContactForm({ initialValues, validate }: Props) {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<ContactErrors>({});
  const [status, setStatus] = useState<Status>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const submittingRef = useRef(false);
  const siteConfigQuery = usePublicSiteConfig();
  const inquiryServices = [
    ...(siteConfigQuery.data?.inquiryServices || []),
  ].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

  const update = (key: keyof ContactFormValues, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setStatus('validating');
    const nextErrors = validate(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setStatus('idle');
      submittingRef.current = false;
      return;
    }
    // Honeypot: website is invisible to humans; bots that fill it get
    // rejected server-side with 400 INQUIRY_INVALID before anything is stored.
    const formData = new FormData(event.currentTarget);
    const website = String(formData.get('website') ?? '');
    setStatus('submitting');
    setStatusMessage('');
    try {
      await apiPost('/api/public/inquiries', { ...values, website });
      setStatus('success');
      setStatusMessage('咨询已提交，我们会尽快与你联系。');
      setValues(initialValues);
    } catch (error) {
      setStatus('error');
      setStatusMessage(
        error instanceof Error ? error.message : '提交失败，请稍后重试'
      );
    } finally {
      submittingRef.current = false;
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
            {inquiryServices.map((service) => (
              <option key={service.id} value={service.id}>
                {service.label}
              </option>
            ))}
          </select>
          {errors.service ? (
            <small id="service-error">{errors.service}</small>
          ) : null}
        </label>
        {field('budget', '预算范围', false, 'is-full')}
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
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          style={{ display: 'none' }}
        />
      </div>
      <button
        className="staraigc-contact-form__submit"
        type="submit"
        disabled={
          status === 'validating' ||
          status === 'submitting' ||
          siteConfigQuery.isLoading
        }
      >
        <span>{status === 'submitting' ? '正在提交…' : '发送咨询'}</span>
        <span className="staraigc-contact-form__submit-icon">
          {status === 'validating' || status === 'submitting' ? (
            <LoaderCircle className="animate-spin" />
          ) : (
            <ArrowUpRight />
          )}
        </span>
      </button>
      <div className="staraigc-form-status" aria-live="polite">
        {status === 'success' ? <p>{statusMessage}</p> : null}
        {status === 'error' ? (
          <p>
            {statusMessage}，输入已保留。
            <button type="submit">
              <RotateCcw />
              重试
            </button>
          </p>
        ) : null}
      </div>
    </form>
  );
}
