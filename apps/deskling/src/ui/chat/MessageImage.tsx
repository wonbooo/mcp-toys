import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'react';

/** 历史图片是应用数据目录内的引用。接近视口后再读取，离开时释放大字符串。 */
export function MessageImage({ src, className }: { src: string; className: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const file = src.startsWith('images/');
  const [loaded, setLoaded] = useState<{ name: string; url: string } | null>(null);
  useEffect(() => {
    const node = box.current;
    if (!file || !node) return;
    let generation = 0;
    const show = (visible: boolean) => {
      const mine = ++generation;
      if (!visible) {
        setLoaded(null);
        return;
      }
      void invoke<string>('ai_image', { name: src })
        .catch(() => '')
        .then((url) => {
          if (mine === generation) setLoaded({ name: src, url });
        });
    };
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) show(entry.isIntersecting);
            },
            { rootMargin: '320px' },
          );
    if (observer) observer.observe(node);
    else show(true);
    return () => {
      generation++;
      observer?.disconnect();
    };
  }, [src, file]);
  if (!file) return <img src={src} loading="lazy" alt="附图" className={className} />;
  const url = loaded?.name === src ? loaded.url : undefined;
  return (
    <span
      ref={box}
      className="flex h-[120px] w-[160px] max-w-full items-center justify-center rounded-md bg-black/5 text-xs"
    >
      {url ? (
        <img alt="历史附图" src={url} className="h-full w-full rounded-md object-contain" />
      ) : url === '' ? (
        '图片不可用'
      ) : (
        '附图'
      )}
    </span>
  );
}
