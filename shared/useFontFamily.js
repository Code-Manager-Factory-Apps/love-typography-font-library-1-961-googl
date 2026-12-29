import { useEffect, useRef, useState } from 'react';
import { loadFont } from './fonts.ts';

export function useFontFamily(id, weight, style = 'normal', text = 'Aa', axes) {
  const [family, setFamily] = useState(null);
  const activeKeyRef = useRef('');

  useEffect(() => {
    let current = true;
    if (!id) {
      activeKeyRef.current = '';
      setFamily(null);
      return () => { current = false; };
    }

    const key = `${id}::${weight}::${style}`;
    if (activeKeyRef.current !== key) {
      activeKeyRef.current = key;
      setFamily(null);
    }

    loadFont(id, weight, style, text, axes).then(
      (face) => {
        if (current) setFamily(face.family);
      },
      () => {
        if (current) setFamily('Arial');
      },
    );

    return () => {
      current = false;
    };
  }, [id, weight, style, text, axes]);

  return family;
}
