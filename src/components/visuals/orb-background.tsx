import { useEffect, useRef, useState, type CSSProperties } from 'react';

type OrbBackgroundConfig = {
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

export const DEFAULT_ORB_BACKGROUND_PROPS = {
  speed: 1,
  rotationSpeed: 1,
  hoverIntensity: 0.2,
  showStars: true,
  starCount: 160,
  starSpeed: 1,
  blurStrength: 32,
  interactive: false,
  reducedMotion: false,
} satisfies OrbBackgroundConfig;

export type OrbBackgroundProps = Partial<OrbBackgroundConfig> & {
  className?: string;
  position?: 'fixed' | 'absolute';
  fixedTime?: number;
};

export type OrbStar = {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  speed: number;
  drift: number;
  twink: number;
};

const STAR_SEED = 0x6d656541;

export function createSeededRandom(seed: number) {
  let state = seed >>> 0;

  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function randomBetween(random: () => number, min: number, max: number) {
  return min + random() * (max - min);
}

export function advanceOrbTime(
  currentTime: number,
  elapsedSeconds: number,
  reducedMotion: boolean
) {
  return reducedMotion ? currentTime : currentTime + elapsedSeconds;
}

export function resolveOrbTime(
  currentTime: number,
  elapsedSeconds: number,
  reducedMotion: boolean,
  fixedTime?: number
) {
  return Number.isFinite(fixedTime)
    ? Math.max(0, fixedTime as number)
    : advanceOrbTime(currentTime, elapsedSeconds, reducedMotion);
}

export function resolveOrbRotation(
  currentRotation: number,
  elapsedSeconds: number,
  reducedMotion: boolean,
  rotationSpeed: number,
  fixedTime?: number
) {
  if (Number.isFinite(fixedTime)) return Math.max(0, fixedTime as number) * 0.3;
  return reducedMotion
    ? currentRotation
    : currentRotation + 0.3 * elapsedSeconds * rotationSpeed;
}

export function createStars(
  count: number,
  width: number,
  height: number,
  seed = STAR_SEED
): OrbStar[] {
  const random = createSeededRandom(seed);

  return Array.from({ length: Math.max(0, Math.floor(count)) }, () => ({
    x: randomBetween(random, 0, width),
    y: randomBetween(random, 0, height),
    radius: randomBetween(random, 0.3, 1.4),
    alpha: randomBetween(random, 0.2, 0.9),
    speed: randomBetween(random, 0.08, 0.22),
    drift: randomBetween(random, -0.04, 0.04),
    twink: randomBetween(random, 0, Math.PI * 2),
  }));
}

const VERTEX_SHADER = `
  attribute vec2 pos;
  varying vec2 vUv;

  void main() {
    vUv = pos * .5 + .5;
    gl_Position = vec4(pos, 0., 1.);
  }
`;

const FRAGMENT_SHADER = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
  #else
    precision mediump float;
  #endif

  uniform float iTime;
  uniform vec2 iRes;
  uniform float hover;
  uniform float rot;
  uniform float hoverIntensity;
  varying vec2 vUv;

  vec3 hash33(vec3 p) {
    p = fract(p * vec3(.1031, .11369, .13787));
    p += dot(p, p.yxz + 19.19);
    return -1. + 2. * fract(
      vec3(p.x + p.y, p.x + p.z, p.y + p.z) * p.zyx
    );
  }

  float snoise(vec3 p) {
    float K1 = .333333;
    float K2 = .166667;
    vec3 i = floor(p + (p.x + p.y + p.z) * K1);
    vec3 d0 = p - (i - (i.x + i.y + i.z) * K2);
    vec3 e = step(vec3(0.), d0 - d0.yzx);
    vec3 i1 = e * (1. - e.zxy);
    vec3 i2 = 1. - e.zxy * (1. - e);
    vec3 d1 = d0 - (i1 - K2);
    vec3 d2 = d0 - (i2 - K1);
    vec3 d3 = d0 - .5;
    vec4 h = max(
      .6 - vec4(dot(d0, d0), dot(d1, d1), dot(d2, d2), dot(d3, d3)),
      0.
    );
    vec4 n = h * h * h * h * vec4(
      dot(d0, hash33(i)),
      dot(d1, hash33(i + i1)),
      dot(d2, hash33(i + i2)),
      dot(d3, hash33(i + 1.))
    );
    return dot(vec4(31.316), n);
  }

  vec4 extractAlpha(vec3 color) {
    float alpha = max(max(color.r, color.g), color.b);
    return vec4(color / (alpha + 1e-5), alpha);
  }

  const vec3 bc1 = vec3(.611765, .262745, .996078);
  const vec3 bc2 = vec3(.298039, .760784, .913725);
  const vec3 bc3 = vec3(.062745, .078431, .600000);
  const float IR = 0.6;
  const float NS = 0.65;

  float L1(float intensity, float amount, float distanceToEdge) {
    return intensity / (1. + distanceToEdge * amount);
  }

  float L2(float intensity, float amount, float distanceToEdge) {
    return intensity / (1. + distanceToEdge * distanceToEdge * amount);
  }

  vec4 draw(vec2 uv) {
    float angle = atan(uv.y, uv.x);
    float lengthUv = length(uv);
    float inverseLength = lengthUv > 0. ? 1. / lengthUv : 0.;
    float noise = snoise(vec3(uv * NS, iTime * .5)) * .5 + .5;
    float radius = mix(mix(IR, 1., .4), mix(IR, 1., .6), noise);
    float edgeDistance = distance(uv, (radius * inverseLength) * uv);
    float body = L1(1., 10., edgeDistance);
    body *= smoothstep(radius * 1.05, radius, lengthUv);
    body *= smoothstep(radius * .8, radius * .95, lengthUv);

    float colorLight = cos(angle + iTime * 2.) * .5 + .5;
    float highlightAngle = iTime * -1.;
    vec2 highlightPosition = vec2(
      cos(highlightAngle),
      sin(highlightAngle)
    ) * radius;
    float highlightDistance = distance(uv, highlightPosition);
    float highlight = L2(1.5, 5., highlightDistance)
      * L1(1., 50., edgeDistance);
    float outerFade = smoothstep(1., mix(IR, 1., noise * .5), lengthUv);
    float innerFade = smoothstep(IR, mix(IR, 1., .5), lengthUv);
    vec3 colorBlend = mix(bc1, bc2, colorLight);
    vec3 color = mix(bc3, colorBlend, body);

    color = (color + highlight) * outerFade * innerFade;
    color = clamp(color, 0., 1.);
    return extractAlpha(color);
  }

  void main() {
    vec2 uv = (vUv * iRes - iRes * .5) / min(iRes.x, iRes.y) * 2.;
    float sinRotation = sin(rot);
    float cosRotation = cos(rot);
    uv = vec2(
      cosRotation * uv.x - sinRotation * uv.y,
      sinRotation * uv.x + cosRotation * uv.y
    );
    uv.x += hover * hoverIntensity * .1 * sin(uv.y * 10. + iTime);
    uv.y += hover * hoverIntensity * .1 * sin(uv.x * 10. + iTime);
    vec4 color = draw(uv);
    gl_FragColor = vec4(color.rgb * color.a, color.a);
  }
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
) {
  const shader = gl.createShader(type);
  if (!shader) return null;

  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn(
      'OrbBackground shader compile failed',
      gl.getShaderInfoLog(shader)
    );
    gl.deleteShader(shader);
    return null;
  }

  return shader;
}

function createProgram(gl: WebGLRenderingContext) {
  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!vertexShader || !fragmentShader) return null;

  const program = gl.createProgram();
  if (!program) return null;

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn(
      'OrbBackground program link failed',
      gl.getProgramInfoLog(program)
    );
    gl.deleteProgram(program);
    return null;
  }

  return program;
}

function drawStars(
  context: CanvasRenderingContext2D,
  stars: OrbStar[],
  width: number,
  height: number,
  phase: number,
  movementScale: number,
  starSpeed: number
) {
  context.clearRect(0, 0, width, height);

  for (const star of stars) {
    const alpha = star.alpha * (0.6 + 0.4 * Math.sin(phase + star.twink));
    context.beginPath();
    context.arc(star.x, star.y, star.radius, 0, Math.PI * 2);
    context.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    context.fill();

    star.y -= star.speed * starSpeed * movementScale;
    star.x += star.drift * starSpeed * movementScale;
    if (star.y < -2) star.y = height + 2;
    if (star.x < -2) star.x = width + 2;
    if (star.x > width + 2) star.x = -2;
  }
}

export function OrbBackground({
  className,
  position = 'fixed',
  fixedTime,
  speed = DEFAULT_ORB_BACKGROUND_PROPS.speed,
  rotationSpeed = DEFAULT_ORB_BACKGROUND_PROPS.rotationSpeed,
  hoverIntensity = DEFAULT_ORB_BACKGROUND_PROPS.hoverIntensity,
  showStars = DEFAULT_ORB_BACKGROUND_PROPS.showStars,
  starCount = DEFAULT_ORB_BACKGROUND_PROPS.starCount,
  starSpeed = DEFAULT_ORB_BACKGROUND_PROPS.starSpeed,
  blurStrength = DEFAULT_ORB_BACKGROUND_PROPS.blurStrength,
  interactive = DEFAULT_ORB_BACKGROUND_PROPS.interactive,
  reducedMotion = DEFAULT_ORB_BACKGROUND_PROPS.reducedMotion,
}: OrbBackgroundProps) {
  const orbCanvasRef = useRef<HTMLCanvasElement>(null);
  const starsCanvasRef = useRef<HTMLCanvasElement>(null);
  const [showFallback, setShowFallback] = useState(false);

  useEffect(() => {
    const orbCanvas = orbCanvasRef.current;
    if (!orbCanvas) return;

    const gl = orbCanvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
    });
    const starsCanvas = starsCanvasRef.current;
    const starsContext = starsCanvas?.getContext('2d');
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let prefersReducedMotion = mediaQuery.matches;
    let animationFrame = 0;
    let previousTimestamp = 0;
    let shaderTime = 0;
    let rotation = 0;
    let starPhase = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let stars: OrbStar[] = [];
    let pointerX = 0;
    let pointerY = 0;
    let targetPointerX = 0;
    let targetPointerY = 0;

    const resizeCanvas = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const isMobile = width <= 767;
      const devicePixelRatio = Math.min(
        window.devicePixelRatio || 1,
        isMobile ? 1.5 : 2
      );

      orbCanvas.width = Math.floor(width * devicePixelRatio);
      orbCanvas.height = Math.floor(height * devicePixelRatio);
      orbCanvas.style.width = `${width}px`;
      orbCanvas.style.height = `${height}px`;

      if (gl) gl.viewport(0, 0, orbCanvas.width, orbCanvas.height);

      if (starsCanvas) {
        starsCanvas.width = Math.floor(width * devicePixelRatio);
        starsCanvas.height = Math.floor(height * devicePixelRatio);
        starsCanvas.style.width = `${width}px`;
        starsCanvas.style.height = `${height}px`;
        starsContext?.setTransform(
          devicePixelRatio,
          0,
          0,
          devicePixelRatio,
          0,
          0
        );
        const renderedStarCount = isMobile
          ? Math.max(24, Math.round(starCount * 0.6))
          : starCount;
        stars = createStars(renderedStarCount, width, height, STAR_SEED);
      }
    };

    const onMediaChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
    };
    const onPointerMove = (event: PointerEvent) => {
      targetPointerX = (event.clientX / Math.max(1, width)) * 2 - 1;
      targetPointerY = (event.clientY / Math.max(1, height)) * 2 - 1;
    };

    resizeCanvas();

    const program = gl ? createProgram(gl) : null;
    setShowFallback(!gl || !program);
    const buffer = gl && program ? gl.createBuffer() : null;
    const positionLocation =
      gl && program ? gl.getAttribLocation(program, 'pos') : -1;
    const timeLocation =
      gl && program ? gl.getUniformLocation(program, 'iTime') : null;
    const resolutionLocation =
      gl && program ? gl.getUniformLocation(program, 'iRes') : null;
    const hoverLocation =
      gl && program ? gl.getUniformLocation(program, 'hover') : null;
    const rotationLocation =
      gl && program ? gl.getUniformLocation(program, 'rot') : null;
    const hoverIntensityLocation =
      gl && program ? gl.getUniformLocation(program, 'hoverIntensity') : null;

    if (gl && program && buffer && positionLocation >= 0) {
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 3, -1, -1, 3]),
        gl.STATIC_DRAW
      );
      gl.enableVertexAttribArray(positionLocation);
      gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
      gl.clearColor(0, 0, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    const render = (timestamp: number) => {
      animationFrame = 0;
      const elapsedSeconds = previousTimestamp
        ? Math.min(0.1, (timestamp - previousTimestamp) / 1000)
        : 1 / 60;
      previousTimestamp = timestamp;
      const isReducedMotion = reducedMotion || prefersReducedMotion;
      const movementScale = elapsedSeconds * 60;

      shaderTime = resolveOrbTime(
        shaderTime,
        elapsedSeconds * speed,
        isReducedMotion,
        fixedTime
      );

      rotation = resolveOrbRotation(
        rotation,
        elapsedSeconds,
        isReducedMotion,
        rotationSpeed,
        fixedTime
      );

      if (!isReducedMotion) {
        starPhase += 0.012 * movementScale;
      }

      if (interactive && !isReducedMotion) {
        pointerX += (targetPointerX - pointerX) * 0.08;
        pointerY += (targetPointerY - pointerY) * 0.08;
      } else {
        pointerX = 0;
        pointerY = 0;
      }

      if (gl && program && buffer && positionLocation >= 0) {
        gl.useProgram(program);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (timeLocation) gl.uniform1f(timeLocation, shaderTime);
        if (resolutionLocation)
          gl.uniform2f(resolutionLocation, orbCanvas.width, orbCanvas.height);
        if (hoverLocation) gl.uniform1f(hoverLocation, 1 + pointerY * 0.35);
        if (rotationLocation)
          gl.uniform1f(rotationLocation, rotation + pointerX * 0.18);
        if (hoverIntensityLocation)
          gl.uniform1f(hoverIntensityLocation, hoverIntensity);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }

      if (starsContext && starsCanvas) {
        drawStars(
          starsContext,
          stars,
          width,
          height,
          starPhase,
          isReducedMotion ? 0 : movementScale,
          starSpeed
        );
      }

      if (isReducedMotion) return;
      if (document.visibilityState === 'visible') {
        animationFrame = window.requestAnimationFrame(render);
      }
    };

    const startRendering = () => {
      if (animationFrame || document.visibilityState !== 'visible') return;
      previousTimestamp = 0;
      animationFrame = window.requestAnimationFrame(render);
    };
    const onMotionPreferenceChange = (event: MediaQueryListEvent) => {
      onMediaChange(event);
      window.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      startRendering();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        startRendering();
      } else {
        window.cancelAnimationFrame(animationFrame);
        animationFrame = 0;
      }
    };
    const onResize = () => {
      resizeCanvas();
      if (reducedMotion || prefersReducedMotion) startRendering();
    };

    mediaQuery.addEventListener?.('change', onMotionPreferenceChange);
    if (!mediaQuery.addEventListener)
      mediaQuery.addListener(onMotionPreferenceChange);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (interactive) window.addEventListener('pointermove', onPointerMove);
    startRendering();

    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      mediaQuery.removeEventListener?.('change', onMotionPreferenceChange);
      if (!mediaQuery.removeEventListener)
        mediaQuery.removeListener(onMotionPreferenceChange);
      if (gl && buffer) gl.deleteBuffer(buffer);
      if (gl && program) gl.deleteProgram(program);
    };
  }, [
    fixedTime,
    hoverIntensity,
    interactive,
    reducedMotion,
    rotationSpeed,
    showStars,
    starCount,
    starSpeed,
    speed,
  ]);

  const style = {
    '--orb-blur-strength': `${Math.max(0, blurStrength)}px`,
  } as CSSProperties;
  const rootClassName = [
    'orb-background',
    position === 'absolute' ? 'orb-background--absolute' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rootClassName} style={style} aria-hidden="true">
      <div
        className="orb-background__fallback"
        data-visible={showFallback ? 'true' : 'false'}
      />
      <canvas
        ref={orbCanvasRef}
        className="orb-background__canvas orb-background__orb"
      />
      <div className="orb-background__blur" />
      {showStars ? (
        <canvas
          ref={starsCanvasRef}
          className="orb-background__canvas orb-background__stars"
        />
      ) : null}
    </div>
  );
}
