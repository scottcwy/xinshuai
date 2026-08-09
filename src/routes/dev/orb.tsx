import { useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  DEFAULT_ORB_BACKGROUND_PROPS,
  OrbBackground,
} from '@/components/visuals/orb-background';

type OrbSettings = {
  speed: number;
  rotationSpeed: number;
  hoverIntensity: number;
  showStars: boolean;
  starCount: number;
  starSpeed: number;
  blurStrength: number;
  interactive: boolean;
  reducedMotion: boolean;
};

type NumberSettingKey =
  | 'speed'
  | 'rotationSpeed'
  | 'hoverIntensity'
  | 'starCount'
  | 'starSpeed'
  | 'blurStrength';

const REFERENCE_SETTINGS: OrbSettings = {
  ...DEFAULT_ORB_BACKGROUND_PROPS,
};

function RangeControl({
  label,
  setting,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  setting: NumberSettingKey;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (setting: NumberSettingKey, value: number) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4 text-xs">
        <Label htmlFor={`orb-${setting}`} className="text-white/70">
          {label}
        </Label>
        <output className="font-mono text-[11px] text-white/45">{value}</output>
      </div>
      <input
        id={`orb-${setting}`}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(setting, Number(event.target.value))}
        className="orb-playground__range h-1 w-full cursor-ew-resize appearance-none rounded-full bg-white/12 accent-indigo-300"
      />
    </div>
  );
}

function OrbPlayground() {
  const [settings, setSettings] = useState<OrbSettings>(REFERENCE_SETTINGS);

  const updateNumber = (setting: NumberSettingKey, value: number) => {
    setSettings((current) => ({ ...current, [setting]: value }));
  };

  const updateBoolean = (
    setting: 'showStars' | 'interactive' | 'reducedMotion',
    value: boolean
  ) => {
    setSettings((current) => ({ ...current, [setting]: value }));
  };

  return (
    <div className="orb-playground min-h-screen overflow-hidden bg-[#09060e] text-white">
      <OrbBackground {...settings} />
      <main className="relative z-10 flex min-h-screen flex-col items-start justify-between gap-8 p-5 sm:p-8 lg:flex-row lg:p-12">
        <div className="pointer-events-none max-w-xl pt-2 sm:pt-8">
          <p className="mb-4 flex items-center gap-2 text-[10px] font-semibold tracking-[0.24em] text-indigo-200/60 uppercase">
            <span className="size-1.5 rounded-full bg-cyan-300 shadow-[0_0_16px_rgba(103,232,249,0.95)]" />
            WebGL 1.0 / MeeAi orb study
          </p>
          <h1 className="max-w-lg text-4xl font-semibold tracking-[-0.06em] text-white/90 sm:text-6xl">
            A living field of signal.
          </h1>
          <p className="mt-5 max-w-md text-sm leading-7 text-white/45 sm:text-base">
            The default state mirrors the source site. Tune the shader,
            starfield, and ambient veil here without touching the production
            landing page.
          </p>
        </div>

        <aside className="orb-playground__panel w-full max-w-[22rem] shrink-0 rounded-2xl border border-white/12 bg-black/30 p-4 shadow-[0_24px_100px_rgba(0,0,0,0.35)] backdrop-blur-2xl sm:p-5">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-white/85">Orb controls</p>
              <p className="mt-1 text-xs leading-5 text-white/40">
                Live uniforms and layer settings
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSettings({ ...REFERENCE_SETTINGS })}
              className="border-white/15 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white"
            >
              Reset
            </Button>
          </div>

          <div className="flex flex-col gap-5">
            <RangeControl
              label="Time speed"
              setting="speed"
              value={settings.speed}
              min={0}
              max={2}
              step={0.05}
              onChange={updateNumber}
            />
            <RangeControl
              label="Rotation speed"
              setting="rotationSpeed"
              value={settings.rotationSpeed}
              min={0}
              max={3}
              step={0.05}
              onChange={updateNumber}
            />
            <RangeControl
              label="Hover distortion"
              setting="hoverIntensity"
              value={settings.hoverIntensity}
              min={0}
              max={0.6}
              step={0.01}
              onChange={updateNumber}
            />
            <RangeControl
              label="Star count"
              setting="starCount"
              value={settings.starCount}
              min={0}
              max={320}
              step={10}
              onChange={updateNumber}
            />
            <RangeControl
              label="Star speed"
              setting="starSpeed"
              value={settings.starSpeed}
              min={0}
              max={3}
              step={0.1}
              onChange={updateNumber}
            />
            <RangeControl
              label="Ambient blur"
              setting="blurStrength"
              value={settings.blurStrength}
              min={0}
              max={64}
              step={1}
              onChange={updateNumber}
            />
          </div>

          <div className="mt-6 flex flex-col gap-3 border-t border-white/8 pt-5">
            <div className="flex items-center justify-between gap-4">
              <Label
                htmlFor="orb-interactive"
                className="text-xs text-white/65"
              >
                Pointer interaction
              </Label>
              <Switch
                id="orb-interactive"
                checked={settings.interactive}
                onCheckedChange={(value) => updateBoolean('interactive', value)}
                aria-label="Toggle pointer interaction"
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="orb-stars" className="text-xs text-white/65">
                Show starfield
              </Label>
              <Switch
                id="orb-stars"
                checked={settings.showStars}
                onCheckedChange={(value) => updateBoolean('showStars', value)}
                aria-label="Toggle starfield"
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label
                htmlFor="orb-reduced-motion"
                className="text-xs text-white/65"
              >
                Reduced-motion preview
              </Label>
              <Switch
                id="orb-reduced-motion"
                checked={settings.reducedMotion}
                onCheckedChange={(value) =>
                  updateBoolean('reducedMotion', value)
                }
                aria-label="Toggle reduced-motion preview"
              />
            </div>
          </div>

          <p className="mt-5 text-[11px] leading-5 text-white/30">
            Pointer events are opt-in. The source state keeps the shader hover
            uniform at 1 and rotates at 0.3 radians per second.
          </p>
        </aside>
      </main>
    </div>
  );
}

export const Route = createFileRoute('/dev/orb')({
  beforeLoad: () => {
    if (import.meta.env.PROD) {
      throw redirect({ to: '/' });
    }
  },
  head: () => ({
    meta: [{ title: 'WebGL Orb Playground' }],
  }),
  component: OrbPlayground,
});
