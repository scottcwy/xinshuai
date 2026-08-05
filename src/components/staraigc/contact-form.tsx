import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, LoaderCircle, RotateCcw } from 'lucide-react';

import { apiPost } from '@/lib/api-client';
import { usePublicSiteConfig } from '@/lib/staraigc-public-content';
import { usePublicConfig } from '@/hooks/use-public-config';
import type {
  ContactErrors,
  ContactFormValues,
} from '@/content/staraigc/contact';

type Status = 'idle' | 'validating' | 'submitting' | 'success' | 'error';
type Props = {
  initialValues: ContactFormValues;
  validate: (value: ContactFormValues) => ContactErrors;
};

declare global {
  interface Window {
    turnstile?: {
      render: (
        element: HTMLElement,
        options: Record<string, unknown>
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

const TURNSTILE_SCRIPT =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export function ContactForm({ initialValues, validate }: Props) {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<ContactErrors>({});
  const [status, setStatus] = useState<Status>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const challengeRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);
  const submittingRef = useRef(false);
  const configQuery = usePublicConfig();
  const siteConfigQuery = usePublicSiteConfig();
  const turnstileSiteKey = configQuery.data?.turnstile_site_key || '';
  const turnstileConfigMessage = configQuery.isPending
    ? '安全验证配置加载中…'
    : configQuery.isError
      ? '安全验证配置加载失败，暂时无法提交。'
      : turnstileSiteKey
        ? '安全验证已配置，请完成安全验证。'
        : '安全验证未配置，当前无法提交。';
  const inquiryServices = [
    ...(siteConfigQuery.data?.inquiryServices || []),
  ].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

  useEffect(() => {
    if (!turnstileSiteKey || !challengeRef.current) return;
    let cancelled = false;
    const render = () => {
      if (cancelled || !window.turnstile || !challengeRef.current) return;
      if (widgetIdRef.current) window.turnstile.remove(widgetIdRef.current);
      widgetIdRef.current = window.turnstile.render(challengeRef.current, {
        sitekey: turnstileSiteKey,
        action: 'inquiry-submit',
        callback: (token: string) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-staraigc-turnstile]'
    );
    if (window.turnstile) render();
    else if (existing)
      existing.addEventListener('load', render, { once: true });
    else {
      const script = document.createElement('script');
      script.src = TURNSTILE_SCRIPT;
      script.async = true;
      script.defer = true;
      script.dataset.staraigcTurnstile = 'true';
      script.addEventListener('load', render, { once: true });
      document.head.appendChild(script);
    }
    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = undefined;
      }
    };
  }, [turnstileSiteKey]);

  const update = (key: keyof ContactFormValues, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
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
    if (!turnstileSiteKey) {
      setStatus('error');
      setStatusMessage(
        configQuery.isPending
          ? '安全验证配置正在加载，请稍后重试'
          : configQuery.isError
            ? '安全验证配置加载失败，请稍后重试'
            : '安全验证尚未配置，请联系管理员'
      );
      submittingRef.current = false;
      return;
    }
    if (!turnstileToken) {
      setStatus('error');
      setStatusMessage('请先完成安全验证');
      submittingRef.current = false;
      return;
    }
    setStatus('submitting');
    setStatusMessage('');
    try {
      await apiPost('/api/public/inquiries', { ...values, turnstileToken });
      setStatus('success');
      setStatusMessage('咨询已提交，我们会尽快与你联系。');
      setValues(initialValues);
      setTurnstileToken('');
      window.turnstile?.reset(widgetIdRef.current);
    } catch (error) {
      setStatus('error');
      setStatusMessage(
        error instanceof Error ? error.message : '提交失败，请稍后重试'
      );
      setTurnstileToken('');
      window.turnstile?.reset(widgetIdRef.current);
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
      <div ref={challengeRef} className="is-full" />
      <p className="staraigc-form-status" role="status">
        {turnstileConfigMessage}
      </p>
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
