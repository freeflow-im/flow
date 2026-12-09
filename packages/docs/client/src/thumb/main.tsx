// One file's thumbnail on a page of its own (/docs/thumb/<id>?kind=&title=&t=), the same picture as in Docs' thumbnail
// view (components/FileThumb.tsx), for a frame in Chat's card of a Docs link. A second entry of the build (thumb.html),
// so a channel's cards load this small page and not the whole of Docs.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FileThumb } from '../components/FileThumb.tsx';
import { thumbItem } from './thumbItem.ts';
import '../styles.css';
import './thumb.css';

const item = thumbItem(window.location.pathname, window.location.search);
createRoot(document.getElementById('root')!).render(<StrictMode>{item && <FileThumb item={item} />}</StrictMode>);
