// A contact's avatar: the photo when there is one (and it loads), else the name's initials on a tint.
import { useState } from 'react';
import { contactsApi } from '../api';
import { initials } from '../lib/contacts';

export function Avatar({ name, photoUrl, size }: { name: string; photoUrl?: string; size: number }) {
  const [broken, setBroken] = useState<string | null>(null);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  if (photoUrl && broken !== photoUrl)
    return <img src={contactsApi.photoSrc(photoUrl)} alt="" style={style} className="shrink-0 rounded-full object-cover" onError={() => setBroken(photoUrl)} data-testid="contact-photo" />;
  return (
    <span style={style} className="inline-flex shrink-0 items-center justify-center rounded-full bg-primary-tint font-semibold text-primary-deep" aria-hidden>
      {initials(name)}
    </span>
  );
}
