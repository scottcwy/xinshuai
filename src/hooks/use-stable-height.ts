import { useLayoutEffect, useRef, useState } from 'react';

/**
 * 稳定异步内容容器高度，消除 loading 骨架切换到数据态时的布局跳变（CLS）。
 *
 * 用法：把 ref/style 挂到同时承载「骨架」与「数据/空态」的容器上。
 * 容器每次渲染后记录 offsetHeight；骨架态记录骨架高度，数据态沿用该
 * min-height，因此无论数据量为 0 还是 N，容器高度都不跳变。
 */
export function useStableHeight() {
  const containerRef = useRef<HTMLDivElement>(null);
  const lastHeight = useRef<number | null>(null);
  const [stableHeight, setStableHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const height = element.offsetHeight;
    if (lastHeight.current !== height) {
      lastHeight.current = height;
      setStableHeight(height);
    }
  });

  return {
    ref: containerRef,
    style:
      stableHeight === null
        ? undefined
        : ({ minHeight: stableHeight } as React.CSSProperties),
  };
}
