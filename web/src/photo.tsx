import { useRef, useState } from 'react';
import { photoUrl } from './api';
import { LarButton, Notice } from './components';
import { BAD_TYPE } from './messages';
import { decode, draw } from './photo-canvas';
import type { Photo } from './photo-canvas';

export const PHOTO_SIZE = 512;

export interface Crop {
  x: number;
  y: number;
  side: number;
  /** O lado da foto que sai: até 512 px, sem esticar uma menor. */
  size: number;
}

/** Um quadrado do tamanho do lado menor; `position` (0 a 1) o desliza pelo lado maior. */
export function cropSquare(width: number, height: number, position: number): Crop {
  const side = Math.min(width, height);
  const at = Math.round((Math.max(width, height) - side) * Math.min(1, Math.max(0, position)));
  return { x: width > height ? at : 0, y: height > width ? at : 0, side, size: Math.min(side, PHOTO_SIZE) };
}

/** `undefined`: não mexer. `null`: tirar a foto. */
export type PhotoChoice = Photo | null | undefined;

export function PhotoField({
  current,
  value,
  onChange,
}: {
  current?: string;
  value: PhotoChoice;
  onChange: (value: PhotoChoice) => void;
}) {
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [position, setPosition] = useState(0.5);
  const [error, setError] = useState('');
  // Só o último recorte pedido vale: arrastar pede vários seguidos.
  const latest = useRef(0);

  async function crop(source: ImageBitmap, at: number) {
    const turn = ++latest.current;
    const photo = await draw(source, cropSquare(source.width, source.height, at));
    if (turn === latest.current) onChange(photo);
  }

  async function choose(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      if (!['image/jpeg', 'image/png'].includes(file.type)) throw new Error('tipo');
      const decoded = await decode(file);
      setImage(decoded);
      setPosition(0.5);
      await crop(decoded, 0.5);
    } catch {
      setError(BAD_TYPE);
    }
  }

  const preview = value ? value.preview : value === undefined && current ? photoUrl(current) : null;
  return (
    <fieldset className="photo-field">
      <legend>Foto</legend>
      {preview && <img className="photo-field__preview" src={preview} alt="Foto escolhida" />}
      <label className="entry__remember">
        {preview ? 'Trocar foto' : 'Escolher foto'}
        <input
          type="file"
          accept="image/jpeg,image/png"
          onChange={(event) => {
            void choose(event.target.files?.[0]);
            // Escolher o mesmo arquivo de novo também conta.
            event.target.value = '';
          }}
        />
      </label>
      {value && image && image.width !== image.height && (
        <label className="entry__remember">
          Enquadrar
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(position * 100)}
            onChange={(event) => {
              const at = Number(event.target.value) / 100;
              setPosition(at);
              void crop(image, at);
            }}
          />
        </label>
      )}
      {preview && (
        <LarButton
          variant="ghost"
          onClick={() => {
            latest.current += 1;
            setImage(null);
            onChange(current ? null : undefined);
          }}
        >
          Remover foto
        </LarButton>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </fieldset>
  );
}
