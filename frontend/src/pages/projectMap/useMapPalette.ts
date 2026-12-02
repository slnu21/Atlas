import { useEffect, useState } from 'react';
import { buildPalette, readTokens, type MapPalette } from '../../utils/projectMap/palette';

/** 테마(프리셋 class·사용자 지정 인라인 토큰)가 바뀔 때마다 맵 팔레트를 다시 만든다. */
export function useMapPalette(): MapPalette {
  const [pal, setPal] = useState<MapPalette>(() => buildPalette(readTokens()));
  useEffect(() => {
    const root = document.documentElement;
    let raf = 0;
    const update = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setPal(buildPalette(readTokens()))); };
    const mo = new MutationObserver(update);
    mo.observe(root, { attributes: true, attributeFilter: ['class', 'style'] });
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  return pal;
}
