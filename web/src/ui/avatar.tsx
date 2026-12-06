import { useState } from 'react';
import { cx } from './cx';
import { personColor } from './person';

const SIZES = {
  24: 'size-6 text-label-sm',
  28: 'size-7 text-label-md',
  32: 'size-8 text-label-lg',
  40: 'size-10 text-title-md',
  56: 'size-14 text-headline-sm',
  64: 'size-16 text-headline-md',
  76: 'size-19 text-headline-md',
  96: 'size-24 text-headline-lg',
} as const;

export type AvatarSize = keyof typeof SIZES;

/** Fundo pastel da pessoa, inicial escura e um anel fino na cor cheia. Com foto, a foto no lugar da inicial. */
export function PersonAvatar({
  name,
  color = 'person.1',
  photo,
  size = 28,
  decorative = false,
}: {
  name: string;
  color?: string;
  /** Endereço da foto, quando há. */
  photo?: string;
  size?: AvatarSize;
  /** Quando o nome já está escrito ao lado, o avatar não é lido de novo. */
  decorative?: boolean;
}) {
  // Foto que não carregou volta à inicial; uma foto nova tenta de novo.
  const [broken, setBroken] = useState('');
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-display font-extrabold ring-2',
        SIZES[size],
        personColor(color).box,
      )}
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
    >
      {photo && photo !== broken ? (
        <img src={photo} alt="" className="size-full object-cover" onError={() => setBroken(photo)} />
      ) : (
        [...name][0]?.toUpperCase()
      )}
    </span>
  );
}
