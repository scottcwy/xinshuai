import {
  useCallback,
  useEffect,
  useRef,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  motion,
  useAnimationControls,
  useInView,
  useReducedMotion,
} from 'motion/react';

interface RevealProps {
  children: ReactNode;
  className?: string;
  delay?: number;
  distance?: number;
  duration?: number;
}

export function Reveal({
  children,
  className,
  delay = 0,
  distance = 44,
  duration = 0.72,
}: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const controls = useAnimationControls();
  const shouldReduceMotion = useReducedMotion();
  const isInView = useInView(ref, {
    once: true,
    amount: 0.18,
    margin: '0px 0px -8% 0px',
  });

  useEffect(() => {
    if (shouldReduceMotion) {
      controls.set('visible');
      return;
    }

    if (isInView) {
      void controls.start('visible');
      return;
    }

    controls.set('hidden');
  }, [controls, isInView, shouldReduceMotion]);

  return (
    <motion.div
      ref={ref}
      className={className}
      initial={false}
      animate={controls}
      variants={{
        hidden: {
          opacity: 0,
          y: distance,
          filter: 'blur(10px)',
        },
        visible: {
          opacity: 1,
          y: 0,
          filter: 'blur(0px)',
          transition: {
            delay,
            duration,
            ease: [0.16, 1, 0.3, 1],
          },
        },
      }}
    >
      {children}
    </motion.div>
  );
}

export function usePointerGlow<T extends HTMLElement>() {
  const onPointerMove = useCallback((event: PointerEvent<T>) => {
    if (event.pointerType === 'touch') return;

    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty(
      '--motion-pointer-x',
      `${event.clientX - rect.left}px`
    );
    event.currentTarget.style.setProperty(
      '--motion-pointer-y',
      `${event.clientY - rect.top}px`
    );
  }, []);

  return { onPointerMove };
}
