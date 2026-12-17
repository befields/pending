import logoReverse from '../../assets/brand/redhat-logo-reverse.svg?logo';
import logoStandard from '../../assets/brand/redhat-logo.svg?logo';
import { OPEN_EDITION } from '../brand.ts';

/**
 * The official Red Hat logo as a flat 2D overlay: the file inlined unchanged (sanitized at build
 * time) in an <img>, never redrawn, recolored, stretched, animated or put in the 3D scene. The
 * wrapper's padding is the clear space. The general edition shows no logo at all.
 */
export function createLogo(variant: 'reverse' | 'standard'): HTMLElement | null {
  if (OPEN_EDITION) return null;
  const wrap = document.createElement('div');
  wrap.className = 'logo';
  const img = document.createElement('img');
  img.src = variant === 'reverse' ? logoReverse : logoStandard;
  img.alt = 'Red Hat';
  img.draggable = false;
  wrap.append(img);
  return wrap;
}
