// The Background picker (lib/background.ts), on the check screen and in the room's Audio and video settings: no
// background, light or strong blur, a built-in picture, or a picture of your own. Not shown where the browser cannot
// run the effect.
import { useRef, useState } from 'react';
import { Ban, ImagePlus, Sparkles } from 'lucide-react';
import { ownImage, OWN_IMAGE, PRESETS, rememberOwnImage, sameBackground, type Background } from '../lib/background';
import { prepareOwnImage } from '../lib/backgroundEffect';

/** One choice (a radio in the group), or with `action` a plain button (Upload). */
function Tile({ label, selected, onClick, style, action, children }: { label: string; selected: boolean; onClick: () => void; style?: React.CSSProperties; action?: boolean; children?: React.ReactNode }) {
  return (
    <button
      type="button"
      role={action ? undefined : 'radio'}
      aria-checked={action ? undefined : selected}
      aria-label={label}
      title={label}
      onClick={onClick}
      style={style}
      className={`relative flex h-11 w-[4.5rem] flex-none cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 bg-[#3c4043] bg-cover bg-center p-0 text-[#e8eaed] ${selected ? 'border-[#8ab4f8]' : 'border-transparent hover:border-[#5f6368]'}`}
    >
      {children}
    </button>
  );
}

export function BackgroundPicker({ value, onChange }: { value: Background; onChange: (b: Background) => void }) {
  const [own, setOwn] = useState<string | null>(ownImage);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const is = (b: Background) => sameBackground(value, b);
  const pick = (b: Background) => {
    setError(null);
    onChange(b);
  };

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      const url = await prepareOwnImage(f);
      if (!rememberOwnImage(url)) throw new Error('This browser would not keep the picture. Try a smaller one.');
      setOwn(url);
      onChange({ kind: 'image', id: OWN_IMAGE });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="flex w-full flex-col gap-1">
      <span id="meet-background-label" className="text-xs text-[#bdc1c6]">
        Background
      </span>
      <div role="radiogroup" aria-labelledby="meet-background-label" className="flex flex-wrap gap-2">
        <Tile label="No background effect" selected={is({ kind: 'none' })} onClick={() => pick({ kind: 'none' })}>
          <Ban size={18} aria-hidden="true" />
        </Tile>
        <Tile label="Slight blur" selected={is({ kind: 'blur', strength: 'light' })} onClick={() => pick({ kind: 'blur', strength: 'light' })}>
          <Sparkles size={15} aria-hidden="true" />
        </Tile>
        <Tile label="Blur" selected={is({ kind: 'blur', strength: 'strong' })} onClick={() => pick({ kind: 'blur', strength: 'strong' })}>
          <Sparkles size={20} aria-hidden="true" />
        </Tile>
        {PRESETS.map((p) => (
          <Tile
            key={p.id}
            label={`${p.label} background`}
            selected={is({ kind: 'image', id: p.id })}
            onClick={() => pick({ kind: 'image', id: p.id })}
            style={{ backgroundImage: `linear-gradient(45deg, ${p.from}, ${p.to})` }}
          />
        ))}
        {own && (
          <Tile label="Your picture" selected={is({ kind: 'image', id: OWN_IMAGE })} onClick={() => pick({ kind: 'image', id: OWN_IMAGE })} style={{ backgroundImage: `url("${own}")` }} />
        )}
        <Tile label={own ? 'Upload a different picture' : 'Upload a picture'} selected={false} action onClick={() => file.current?.click()}>
          <ImagePlus size={18} aria-hidden="true" />
        </Tile>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      {error && (
        <p role="alert" className="m-0 text-xs text-[#f28b82]">
          {error}
        </p>
      )}
    </div>
  );
}
