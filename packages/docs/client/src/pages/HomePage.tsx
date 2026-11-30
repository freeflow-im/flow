import { useEffect, useRef, useState } from 'react';
import { appUrl } from '../basePath.ts';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { isHtmlName, type DeletedFile, type StoredFile } from '../../../shared/types.ts';
import { AgentButton } from '../agent/AgentPanel.tsx';
import { useAgent } from '../agent/AgentProvider.tsx';
import { api, placeFields as placeFieldsOf, type ContentHit, type FolderInfo, type Place, type RecentFile } from '../api.ts';
import { filePath } from '../../../shared/pages.ts';
import { OrganizationPicker, scopeActionLabels } from '../components/OrganizationActions.tsx';
import { ShareWithDialog } from '../components/ShareWithDialog.tsx';
import { useOrganization } from '../organization.ts';
import { ORG_PARAM, RootSwitch } from '../components/RootSwitch.tsx';
import { useAuth } from '../auth.tsx';
import { Account } from '../components/Account.tsx';
import { StarButton } from '../components/FavoriteStar.tsx';
import { FileSearchButton } from '../components/FileSearch.tsx';
import { FileLibrary, formatWhen, kindIcon, type LibraryItem } from '../components/FileLibrary.tsx';
import { FileThumb } from '../components/FileThumb.tsx';
import { foldersChanged } from '../components/DocsNav.tsx';
import { FILE_MOVED, setDraggedFile } from '../libraryDrag.ts';
import { HomeIcon } from '../components/Logo.tsx';
import { Modal, PromptModal } from '../components/Modal.tsx';
import { MoveModal } from '../components/MoveModal.tsx';
import { useHost } from '../host.tsx';
import { useFavicon } from '../favicon.ts';
import { FAVORITES_PARAM, RECENTS_PARAM, SHARED_WITH_ME_PARAM, newFileShared, rememberListing, rememberReturn, returnTo, useListingScroll } from '../listing.ts';
import { LocalFolderMenu, LocalFolderParent, parentDir } from '../components/LocalFolderMenu.tsx';
import { ScratchPadTile } from '../components/ScratchPadTile.tsx';
import { openFromRecents } from './OpenLocalFile.tsx';
import { FilePreviewFrame } from '../components/FilePreviewFrame.tsx';
import { runImports, type ImportQueue } from '../importQueue.ts';
import { uploadKeyOf } from '../uploadKey.ts';
import { checkImportFile, imageTypeOf, isKnownImport, isCsvFile, isHtmlFile, isImageFile, isMarkdownFile, isPdfFile, isPowerPointFile, isVideoFile, isWordFile, titleFromFileName } from '../importFile.ts';
import { csvTitle } from '../../../shared/csv.ts';
import { cleanFolderPath, folderTrail } from '../../../shared/folders.ts';
import { markdownTitle } from '../../../shared/markdown.ts';
import { appName } from '../brand.ts';
import { inDesktopApp, PlaceSwitch } from '../components/PlaceSwitch.tsx';
import { downloadLink, DownloadFromWebDialog, pathOfFile, UploadToWebDialog } from '../components/WebCopyDialogs.tsx';
import { downloadPdf } from '../print.ts';
import { listen } from '../liveEvents.ts';

const pathOf = (s: LibraryItem) => filePath(s.kind, s.id);

/** The last "Find files" search and its results, kept while the list is unchanged. */
let lastFind: { text: string; result: Promise<{ folders: FolderInfo[]; items: LibraryItem[]; truncated: boolean }> } | null = null;

/** A stored file as a row of the list. */
/**
 * "Find files": the files and folders whose name has the text (GET /api/library/search) and the documents whose words do
 * (GET /api/search, server/search.ts), in the root shown. A document found both ways is listed once, with the text
 * around its words; one found only by its words carries that text too. The words search failing leaves the names.
 */
async function findEverywhere(q: string, place: Place): Promise<{ folders: { name: string; path: string }[]; items: LibraryItem[]; truncated: boolean }> {
  const [names, words] = await Promise.all([api.searchLibrary(q, place), api.searchContent(q, place).catch(() => ({ hits: [] as ContentHit[] }))]);
  const snippets = new Map(words.hits.map((h) => [h.id, h.snippet]));
  const items: LibraryItem[] = [...names.docs.map((d) => (snippets.has(d.id) ? { ...d, snippet: snippets.get(d.id) } : d)), ...names.files.map(fileItem)];
  const listed = new Set(items.map((i) => i.id));
  for (const h of words.hits) {
    if (listed.has(h.id)) continue;
    // In the root shown, as the names search lists its files: its organization, and shared when that root is.
    const org = placeFieldsOf(place).workspace;
    items.push({ id: h.id, kind: h.kind, title: h.title, ...(h.container ? { folder: h.container } : {}), ...(org ? { workspaceId: org } : {}), ...(typeof place === 'object' && place.shared ? { shared: true as const } : {}), snippet: h.snippet, createdAt: h.at, updatedAt: h.at });
  }
  return { folders: names.folders, items, truncated: names.truncated };
}

const fileItem = (x: StoredFile): LibraryItem => ({ id: x.id, title: x.filename, kind: 'file', folder: x.folder, ...(x.workspaceId ? { workspaceId: x.workspaceId } : {}), ...(x.shared ? { shared: true } : {}), ...(x.role ? { role: x.role } : {}), ...(x.text ? { text: true } : {}), createdAt: x.createdAt, updatedAt: x.createdAt });

/** A stored file a guest can be shown with a link (server/publicLinks.ts' isSharableVideo), by its name. */
const isLinkableVideo = (name: string) => /\.(mp4|m4v|webm|mov|ogv)$/i.test(name);

/** The last part of a directory's path, to name the desktop app's mounted folder. */
const dirName = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir;

/**
 * The file list. In a window that moved to a scratch pad's folder to show it, a way back to a list (breadcrumbs,
 * the logo, Home) moves the window back to the folder it came from instead (listing.ts' returnTo).
 */
export function HomePage() {
  const [params] = useSearchParams();
  const [back, setBack] = useState(returnTo);
  useEffect(() => {
    if (!back) return;
    rememberReturn(null);
    api.returnToFolder(back.dir, params.get(RECENTS_PARAM) ? '' : (params.get('folder') ?? '')).catch(() => setBack(null));
    // Once, as the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return back ? <div className="page-loading">Opening…</div> : <FileList />;
}

function FileList() {
  const { local, user, suite } = useAuth();
  const { desktop } = useHost();
  const navigate = useNavigate();
  useFavicon('home');
  // The folder being shown is part of the address (/?folder=reports/2026), so Back and links work.
  // So is the search (&q=plan, and &find=1 for "Find files"): coming back from a file shows the same results.
  const [params, setParams] = useSearchParams();
  const folder = cleanFolderPath(params.get('folder') ?? '') ?? '';
  // The FreeFlow suite: the organization selected in the bar, and which of its two roots is shown (?org=<id>:
  // Organization files; none: My files). Outside the suite, or for a user in no organization, the one list as before.
  const org = useOrganization();
  const inOrg = !!suite && !!org.active;
  const sharedRoot = inOrg && params.has(ORG_PARAM);
  // Until the bar knows the organization, nothing is listed (it would be the wrong list for a moment).
  const orgPending = !!suite && !org.ready && !org.active;
  /** Where the list is: its folder, in the root shown. */
  const place: Place = sharedRoot ? { folder, shared: true } : folder;
  const placeAt = (path: string): Place => (sharedRoot ? { folder: path, shared: true } : path);
  // Where a file made, imported or uploaded here goes: private, unless made in Organization files' own list (listing.ts);
  // from a list shown over Organization files (Recents, Favorites), the top of My files, since the folder is not there.
  const newPlace: Place = newFileShared(`/?${params.toString()}`, inOrg) ? { folder, shared: true } : sharedRoot ? '' : folder;
  const rootKey = `${org.active?.id ?? ''}:${sharedRoot ? 'org' : 'me'}`;
  // The bar selecting another organization while its Organization files are shown shows the new one's.
  useEffect(() => {
    if (!sharedRoot || !org.active || params.get(ORG_PARAM) === org.active.id) return;
    setParams(
      (cur) => {
        const next = new URLSearchParams(cur);
        next.set(ORG_PARAM, org.active!.id);
        next.delete('folder');
        return next;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedRoot, org.active?.id]);
  const selectRoot = (shared: boolean) =>
    setParams((cur) => {
      const next = new URLSearchParams();
      if (shared && org.active) next.set(ORG_PARAM, org.active.id);
      // The search and the other lists stay as they were; the folder is the new root's top.
      for (const k of ['q', 'find', RECENTS_PARAM, FAVORITES_PARAM]) if (cur.has(k)) next.set(k, cur.get(k)!);
      return next;
    });
  const search = { text: params.get('q') ?? '', find: params.get('find') === '1' };
  const query = params.toString();
  useEffect(() => rememberListing(query ? `?${query}` : ''), [query]);
  const setSearch = (text: string, find: boolean) =>
    setParams(
      (cur) => {
        const next = new URLSearchParams(cur);
        if (text) next.set('q', text);
        else next.delete('q');
        if (text && find) next.set('find', '1');
        else next.delete('find');
        return next;
      },
      { replace: true },
    );
  // Recents (&recents=1), listed in place of the folder's: the files last opened in the app, and in the desktop
  // app then the ones last opened on this computer in any app. There a file of Recents is named by its path,
  // and opening one that is in another folder makes that folder the open one.
  const recents = params.get(RECENTS_PARAM) === '1';
  // Favorites (&favorites=1), also in place of the folder's: the folders and files the user keeps at hand. In the
  // desktop app they are named by their paths, as Recents' are, and may be anywhere.
  const favoritesShown = !recents && params.get(FAVORITES_PARAM) === '1';
  // Shared with me (&withme=1, FreeFlow suite): what others shared with the user (server/access.ts); &in= a shared folder's contents.
  const sharedShown = !recents && !favoritesShown && inOrg && !local && params.get(SHARED_WITH_ME_PARAM) === '1';
  const sharedIn = sharedShown ? (params.get('in') ?? '') : '';
  // A list other than the folder's is shown: its rows can only be opened, or what its menu offers.
  const otherShown = recents || favoritesShown || sharedShown;
  const elsewhere = otherShown && !!local;
  const showList = (list: typeof RECENTS_PARAM | typeof FAVORITES_PARAM | typeof SHARED_WITH_ME_PARAM, on: boolean) =>
    setParams((cur) => {
      const next = new URLSearchParams(cur);
      next.delete(RECENTS_PARAM);
      next.delete(FAVORITES_PARAM);
      next.delete(SHARED_WITH_ME_PARAM);
      next.delete('in');
      if (on) next.set(list, '1');
      return next;
    });
  const showRecents = (on: boolean) => showList(RECENTS_PARAM, on);

  const [favorites, setFavorites] = useState<{ items: LibraryItem[]; folders: FolderInfo[]; where: Map<string, string>; keys: Set<string>; sharedFolders: Set<string> } | null>(null);
  const [favoritesError, setFavoritesError] = useState<string | null>(null);
  const loadFavorites = () =>
    api.favorites(place).then(
      (r) => {
        const keyOf = (f: RecentFile) => f.id ?? f.path ?? '';
        const where = new Map<string, string>();
        for (const f of r.files) where.set(keyOf(f), f.where ?? (suite ? `${f.shared ? 'Organization files' : 'My files'}${f.folder ? ` / ${f.folder}` : ''}` : f.folder || 'Your files'));
        for (const f of r.folders) where.set(`folder:${f.path}`, f.where || (local ? '' : 'Your files'));
        const items = r.files.map(
          (f): LibraryItem => ({
            id: keyOf(f),
            kind: f.kind,
            ...(f.format ? { format: f.format } : /\.csv$/i.test(f.name) && f.path ? { format: 'csv' as const } : {}),
            ...(f.text ? { text: true } : {}),
            ...(f.folder ? { folder: f.folder } : {}),
            ...(f.workspaceId ? { workspaceId: f.workspaceId } : {}),
            ...(f.shared ? { shared: true as const } : {}),
            title: f.name,
            updatedAt: f.lastUsed,
            createdAt: f.lastUsed,
          }),
        );
        if (inOrg) for (const f of r.folders) where.set(`folder:${f.path}`, `${f.shared ? 'Organization files' : 'My files'}${f.where ? ` / ${f.where}` : ''}`);
        setFavorites({ items, folders: r.folders.map(({ name, path }) => ({ name, path })), where, keys: new Set(r.keys), sharedFolders: new Set(r.folders.filter((f) => f.shared).map((f) => f.path)) });
        setFavoritesError(null);
      },
      (e: Error) => setFavoritesError(e.message),
    );
  // Read once (the menus say whether each file is one), and again when the list is shown.
  useEffect(() => {
    if (user && !orgPending) void loadFavorites();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, favoritesShown, rootKey, orgPending]);
  const [sharedList, setSharedList] = useState<{ folders: FolderInfo[]; items: LibraryItem[] } | null>(null);
  const [sharedError, setSharedError] = useState<string | null>(null);
  const loadShared = () =>
    api.sharedWithMe(sharedIn || undefined).then(
      (r) => (setSharedList({ folders: r.folders, items: [...r.docs, ...r.files.map(fileItem)] }), setSharedError(null)),
      (e: Error) => (setSharedList({ folders: [], items: [] }), setSharedError(e.message)),
    );
  useEffect(() => {
    setSharedList(null);
    if (sharedShown && !orgPending) void loadShared();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedShown, sharedIn, org.active?.id, orgPending]);
  // Share… (ShareWithDialog): the file or folder whose grants are shown.
  const [sharingWith, setSharingWith] = useState<{ kind: 'sheet' | 'file' | 'folder'; id: string; name: string; linkable: boolean } | null>(null);
  const shareItem = (s: LibraryItem) => ({ label: 'Share…', onClick: () => setSharingWith({ kind: s.kind === 'file' ? 'file' : 'sheet', id: s.id, name: s.title, linkable: s.kind === 'deck' || (s.kind === 'file' && isLinkableVideo(s.title)) }) });
  const shareFolder = (f: FolderInfo | undefined) => (f?.id ? [{ label: 'Share…', onClick: () => setSharingWith({ kind: 'folder', id: f.id!, name: f.name, linkable: false }) }] : []);
  // The suite's share intent (`/docs/?share=<org>/docs/<kind>/<id>`, @flow/suite-bar intents, platform phase 6.4):
  // Share… on that file or folder, then taken off the address.
  const shareAsked = params.get('share');
  useEffect(() => {
    const m = shareAsked ? /^[^/]+\/docs\/(sheet|file|folder)\/(.+)$/.exec(shareAsked) : null;
    if (!shareAsked) return;
    setParams((cur) => { const next = new URLSearchParams(cur); next.delete('share'); return next; }, { replace: true });
    if (!m) return;
    const kind = m[1] as 'sheet' | 'file' | 'folder', id = m[2]!;
    if (kind === 'folder') return setSharingWith({ kind, id, name: id.split('/').pop() || 'Folder', linkable: false });
    api.place(id).then(
      (p) => setSharingWith({ kind, id, name: p.title, linkable: p.kind === 'deck' || (p.kind === 'file' && isLinkableVideo(p.title)) }),
      (e: Error) => setError(e.message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareAsked]);
  const setFavorite = (what: Parameters<typeof api.setFavorite>[0], on: boolean) =>
    api.setFavorite(what, on).then(loadFavorites, (e: Error) => setError(e.message));
  const favoriteAction = (key: string, what: Parameters<typeof api.setFavorite>[0]) => {
    const on = !!favorites?.keys.has(key);
    return { label: on ? 'Remove from Favorites' : 'Add to Favorites', onClick: () => setFavorite(what, !on) };
  };
  // A favorite of the desktop app is opened by its path: in the open folder it is shown here, otherwise the window
  // moves to its folder.
  // The star before the folder's name: whether the folder shown is one of the Favorites (on the web the top of the
  // library is not a folder that can be). Not while another list is shown.
  const folderStar =
    user && !otherShown && (local || folder) ? (
      <StarButton on={favorites ? favorites.keys.has(`folder:${folder}`) : null} onClick={() => void setFavorite({ folder, root: place }, !favorites?.keys.has(`folder:${folder}`))} />
    ) : null;
  const openFavorite = async (s: LibraryItem) => {
    if (!local) return navigate(pathOf(s));
    try {
      const res = await api.openLocalPath(s.id);
      if (res.file !== undefined) navigate(openFromRecents(res.file, FAVORITES_PARAM));
    } catch (e) {
      setFavoritesError(e instanceof Error ? e.message : String(e));
    }
  };
  const openFavoriteFolder = async (path: string) => {
    if (!local) return openFolder(path, !!favorites?.sharedFolders.has(path));
    try {
      const res = await api.openLocalPath(path);
      if (res.folder !== undefined) openFolder(res.folder);
    } catch (e) {
      setFavoritesError(e instanceof Error ? e.message : String(e));
    }
  };
  const [recentFiles, setRecentFiles] = useState<{ items: LibraryItem[]; where: Map<string, string>; app: Set<string>; blocked: string[] } | null>(null);
  // The desktop app's files from Spotlight, which can take seconds: the app's own (and Spotlight's last answer) are shown while it looks.
  const [recentsSearching, setRecentsSearching] = useState(false);
  const [recentsError, setRecentsError] = useState<string | null>(null);
  const [openingRecent, setOpeningRecent] = useState<string | null>(null);
  useEffect(() => {
    if (!recents) return;
    let gone = false;
    setRecentsError(null);
    setRecentsSearching(false);
    const fail = (e: unknown) => !gone && (setRecentsError(e instanceof Error ? e.message : String(e)), setRecentsSearching(false));
    // In the desktop app a file of Recents is named by its path: it has no id here until its folder is the open one.
    const keyOf = (f: RecentFile) => f.id ?? f.path ?? '';
    const itemOf = (f: RecentFile): LibraryItem => ({
      id: keyOf(f),
      kind: f.kind,
      ...(f.format ? { format: f.format } : /\.csv$/i.test(f.name) && f.path ? { format: 'csv' as const } : {}),
      ...(f.text ? { text: true } : {}),
      ...(f.folder ? { folder: f.folder } : {}),
      ...(f.workspaceId ? { workspaceId: f.workspaceId } : {}),
      ...(f.shared ? { shared: true as const } : {}),
      title: f.name,
      updatedAt: f.lastUsed,
      createdAt: f.lastUsed,
    });
    // In the suite a file of Recents may be in either root, of any organization: it says which.
    const rootOf = (f: RecentFile) => (f.shared ? 'Organization files' : 'My files');
    const whereOf = (f: RecentFile) => f.where ?? (suite ? `${rootOf(f)}${f.folder ? ` / ${f.folder}` : ''}` : f.folder ? f.folder : 'Your files');
    api
      .recents()
      .then((mine) => {
        if (gone) return;
        const app = new Set(mine.files.map(keyOf));
        // The app's own first, then the system's that are not among them.
        const show = (system?: { files: RecentFile[]; blocked: string[] }) => {
          const all = [...mine.files, ...(system?.files ?? []).filter((f) => !app.has(keyOf(f)))];
          setRecentFiles({ items: all.map(itemOf), where: new Map(all.map((f) => [keyOf(f), whereOf(f)])), app, blocked: system?.blocked ?? [] });
        };
        // Spotlight's last answer is shown until the new one comes; without one, a spinner says it is coming.
        show(mine.cached);
        if (!mine.system) return;
        setRecentsSearching(!mine.cached);
        return api.recentsSystem().then((system) => {
          if (gone) return;
          show(system);
          setRecentsSearching(false);
        });
      })
      .catch((e: unknown) => {
        if (!gone) setRecentFiles((cur) => cur ?? { items: [], where: new Map(), app: new Set(), blocked: [] });
        fail(e);
      });
    return () => {
      gone = true;
    };
  }, [recents]);
  const openRecent = async (s: LibraryItem) => {
    if (!local) return navigate(pathOf(s));
    if (openingRecent) return;
    setOpeningRecent(s.title);
    setRecentsError(null);
    try {
      const res = await api.openLocal(s.id);
      // In the open folder already: shown here. Otherwise the app is switching folders and this window is about to be replaced.
      if (res.file) navigate(openFromRecents(res.file));
    } catch (e) {
      setRecentsError(e instanceof Error ? e.message : String(e));
      setOpeningRecent(null);
    }
  };
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  // The folder the rows are of: for a moment after another folder is opened they are still the last one's.
  const [listed, setListed] = useState<string | null>(null);
  const [folders, setFolders] = useState<FolderInfo[]>([]);
  const [moving, setMoving] = useState<LibraryItem | null>(null);
  const [uploading, setUploading] = useState<LibraryItem | null>(null);
  // A web file to download into the folder (desktop app): the app opens the home page with it.
  const webKind = (['doc', 'deck', 'sheet', 'markdown', 'file'] as const).find((k) => k === params.get('kind'));
  const webDownload = local && params.get('webDownload') && webKind ? { id: params.get('webDownload')!, kind: webKind, title: params.get('title') ?? '' } : null;
  const closeWebDownload = () =>
    setParams(
      (cur) => {
        const next = new URLSearchParams(cur);
        for (const k of ['webDownload', 'kind', 'title']) next.delete(k);
        return next;
      },
      { replace: true },
    );
  const [error, setError] = useState<string | null>(null);
  // A file or folder being moved to another organization (FreeFlow suite): the picker is open for it.
  const [orgMoving, setOrgMoving] = useState<{ kind: 'file' | 'folder'; id: string; title: string; workspaceId?: string; shared: boolean } | null>(null);
  // Share with organization / Make private / Move to organization… (FreeFlow suite; OrganizationActions.tsx).
  // Share… for everyone; the root changes for those who may make them (a manager; another organization, the owner).
  const fileScopeActions = (s: LibraryItem) => {
    if (!inOrg || local) return [];
    const labels = scopeActionLabels(s, org.organizations.length);
    return [
      shareItem(s),
      ...(!s.role || s.role === 'manager' ? [{ label: labels.share, onClick: () => api.setFileScope(s.id, { shared: !s.shared, workspace: s.workspaceId ?? org.active!.id }).then(() => load(), (e: Error) => setError(e.message)) }] : []),
      ...(labels.move && !s.role ? [{ label: labels.move, onClick: () => setOrgMoving({ kind: 'file', id: s.id, title: s.title, workspaceId: s.workspaceId, shared: !!s.shared }) }] : []),
    ];
  };
  const folderScopeActions = (path: string) => {
    if (!inOrg || local || otherShown) return [];
    const labels = scopeActionLabels(sharedRoot ? { shared: true } : {}, org.organizations.length);
    const name = path.slice(path.lastIndexOf('/') + 1);
    return [
      ...shareFolder(folders.find((f) => f.path === path)),
      { label: labels.share, onClick: () => api.setFolderScope(path, place, { shared: !sharedRoot }).then(() => load(), (e: Error) => setError(e.message)) },
      ...(labels.move ? [{ label: labels.move, onClick: () => setOrgMoving({ kind: 'folder', id: path, title: name, workspaceId: org.active!.id, shared: sharedRoot }) }] : []),
    ];
  };
  const [importing, setImporting] = useState<string | null>(null);
  const [branching, setBranching] = useState<LibraryItem | null>(null);

  // The guide is a presentation of the user's own: the first click makes their copy of it (on the server).
  const openingGuide = useRef(false);
  const openGuide = async () => {
    if (openingGuide.current) return;
    openingGuide.current = true;
    try {
      navigate(`/d/${(await api.gettingStarted()).deck.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      openingGuide.current = false;
    }
  };
  // Deleted files kept in the off-box copy for 30 days; null while closed.
  const [trash, setTrash] = useState<{ files: DeletedFile[]; available: boolean } | 'loading' | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  /**
   * Stores one imported file in this folder; resolves to the page that opens it (none for a file only listed), and
   * for a file the app made a document of, that document's id.
   */
  const storeImport = async (file: File): Promise<{ to?: string; warnings?: string[]; docId?: string }> => {
    if (isPowerPointFile(file)) {
      const { deck, warnings } = await api.importPptx(file, titleFromFileName(file.name), newPlace);
      return { to: `/d/${deck.id}`, warnings, docId: deck.id };
    }
    if (isVideoFile(file)) {
      // Stored as the file it is and played in its own page.
      const stored = await api.uploadFile(file.name, file, newPlace);
      return { to: `/f/${stored.id}` };
    }
    if (isImageFile(file)) {
      // Stored as the picture it is and shown in its own page.
      const stored = await api.uploadFile(file.name, new Blob([file], { type: imageTypeOf(file.name)! }), newPlace);
      return { to: `/f/${stored.id}` };
    }
    if (isHtmlFile(file)) {
      // Stored as the page it is and shown in a sandboxed frame. Sent as plain bytes: the server names its type.
      const stored = await api.uploadFile(file.name, new Blob([file], { type: 'application/octet-stream' }), newPlace);
      return { to: `/f/${stored.id}` };
    }
    if (isPdfFile(file)) {
      const { file: stored } = await api.importPdf(file, newPlace);
      return { to: `/f/${stored.id}` };
    }
    if (isWordFile(file)) {
      const { doc, warnings } = await api.importDocx(file, titleFromFileName(file.name), newPlace);
      return { to: `/doc/${doc.id}`, warnings, docId: doc.id };
    }
    if (isMarkdownFile(file)) {
      const text = await file.text();
      const { doc } = await api.createMarkdown(markdownTitle(text, file.name), text, newPlace);
      return { to: `/md/${doc.id}`, docId: doc.id };
    }
    if (isCsvFile(file)) {
      // Stored as the CSV file it is, and opened in the spreadsheet editor.
      const { sheet } = await api.importCsv(csvTitle(file.name), await file.text(), newPlace);
      return { to: `/s/${sheet.id}`, docId: sheet.id };
    }
    if (!isKnownImport(file)) {
      // Any other file is kept as it is: it is listed here, to download, move or delete, but not opened.
      await api.uploadFile(file.name, new Blob([file], { type: 'application/octet-stream' }), newPlace);
      return {};
    }
    const { sheet, warnings } = await api.importXlsx(file, titleFromFileName(file.name), newPlace);
    return { to: `/s/${sheet.id}`, warnings, docId: sheet.id };
  };

  const [importQueue, setImportQueue] = useState<ImportQueue | null>(null);
  /**
   * Stores an upload unless this folder already has it: a file of the same name and the same bytes (server/uploads.ts)
   * is not added again, and 'skipped' is said instead. Web only: the desktop app's folder numbers a copy.
   */
  const addImport = async (file: File): Promise<Awaited<ReturnType<typeof storeImport>> | 'skipped'> => {
    const key = local ? null : await uploadKeyOf(file);
    // A check that fails (an older server, say) does not stop the upload: it is added as before.
    if (key && (await api.uploadMatch(newPlace, key).catch(() => null))?.match) return 'skipped';
    const stored = await storeImport(file);
    // Before the document opens (and can be saved): the record counts only while the document is as imported.
    if (key && stored.docId) await api.uploadRecord(newPlace, stored.docId, key).catch(() => {});
    return stored;
  };

  /** Says that a file was not added because the folder has it already: the progress card, closing itself. */
  const showSkipped = (name: string) => {
    const q: ImportQueue = [{ name, state: 'skipped' }];
    setImportQueue(q);
    setTimeout(() => setImportQueue((cur) => (cur === q ? null : cur)), 4000);
  };

  /** One file: imported, then opened (a file that only gets listed is not). */
  const importFile = async (file: File) => {
    const problem = checkImportFile(file);
    if (problem) return setError(problem);
    setError(null);
    setImporting(file.name);
    try {
      const opened = await addImport(file);
      if (opened === 'skipped') {
        setImporting(null);
        return showSkipped(file.name);
      }
      if (opened.to) return navigate(opened.to, opened.warnings ? { state: { importWarnings: opened.warnings } } : undefined);
      setImporting(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setImporting(null);
    }
  };

  /** Several files dropped at once: imported one after another into this folder, with the progress card; none is opened. */
  const importFiles = async (files: File[]) => {
    setError(null);
    const q = await runImports(
      files,
      async (file) => {
        const problem = checkImportFile(file);
        if (problem) throw new Error(problem);
        if ((await addImport(file)) === 'skipped') return 'skipped';
        void load(false); // each file shows up in the list as it arrives
      },
      setImportQueue,
    );
    await load();
    // A clean run closes itself (a file already there is no failure); one with a failure stays until closed, so its reasons can be read.
    if (q.every((i) => i.state !== 'failed')) setTimeout(() => setImportQueue((cur) => (cur === q ? null : cur)), 4000);
  };

  // The folder's folders, and its spreadsheets, presentations, documents, Markdown documents and stored files in one list.
  const arrived = useRef(false);
  const listKey = `${rootKey}/${folder}`;
  const shown = useRef(listKey);
  shown.current = listKey;
  const load = (changed = true) => {
    if (changed) lastFind = null;
    if (orgPending) return Promise.resolve();
    return api
      .library(place)
      .then((r) => {
        if (shown.current !== listKey) return; // Another folder (or root) was opened meanwhile.
        setFolders(r.folders);
        setItems([...r.docs, ...r.files.map(fileItem)]);
        setListed(folder);
        setError(null);
        // The suite's folder tree (DocsNav) reads its folders again.
        if (changed && suite) foldersChanged();
      })
      .catch((e: Error) => {
        if (shown.current !== listKey) return;
        // Nothing to list, and the reason: not a list that looks empty or one still loading.
        setFolders([]);
        setItems([]);
        setListed(folder);
        setError(e.message);
      });
  };
  const openFolder = (path: string, shared = sharedRoot) => {
    const q = new URLSearchParams();
    if (shared && org.active) q.set(ORG_PARAM, org.active.id);
    if (path) q.set('folder', path);
    navigate(q.size ? `/?${q}` : '/');
  };

  const openTrash = () => {
    setTrash('loading');
    api.listTrash().then(setTrash, (e: Error) => (setError(e.message), setTrash(null)));
  };
  const restoreFile = async (f: DeletedFile) => {
    setRestoring(f.id);
    try {
      await api.restoreFromTrash(f.id);
      setTrash((t) => (t && t !== 'loading' ? { ...t, files: t.files.filter((x) => x.id !== f.id) } : t));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRestoring(null);
    }
  };

  // Reload after the assistant finishes a request, in case it created a spreadsheet.
  const { running: agentRunning, setOpen: setAgentOpen } = useAgent();
  // ?assistant (the suite bar's Assistant on Chat sends people here): the panel opens once, and the address forgets it.
  const askedForAssistant = params.has('assistant');
  useEffect(() => {
    if (!askedForAssistant) return;
    setAgentOpen(true);
    setParams(
      (cur) => {
        const next = new URLSearchParams(cur);
        next.delete('assistant');
        return next;
      },
      { replace: true },
    );
  }, [askedForAssistant, setAgentOpen, setParams]);
  useEffect(() => {
    // Arriving at the list is not a change to it; the assistant finishing may be. While the organization is not known
    // yet nothing is listed, so that is not an arrival: the list's first read must not make the folder tree read again.
    if (!agentRunning) void load(arrived.current);
    if (!orgPending) arrived.current = true;
  }, [agentRunning, folder, rootKey, orgPending]);
  useEffect(() => setItems(null), [folder, rootKey]);
  // In the desktop app, other programs add, remove and change files in the folder too: the list follows them.
  useEffect(() => {
    if (!local || otherShown) return;
    return listen(`/api/local/folder-changes?folder=${encodeURIComponent(folder)}`, () => void load());
  }, [local, otherShown, folder]);
  // A file dragged from the list to a folder of the suite's tree (DocsNav) moved: the list (and the tree) read again.
  const loadNow = useRef(load);
  loadNow.current = load;
  useEffect(() => {
    const moved = () => void loadNow.current();
    window.addEventListener(FILE_MOVED, moved);
    return () => window.removeEventListener(FILE_MOVED, moved);
  }, []);
  // Back at a list, it is where it was scrolled to.
  useListingScroll(query, recents ? recentFiles !== null : favoritesShown ? favorites !== null : items !== null && listed === folder);

  useEffect(() => {
    document.title = appName();
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMoreOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  return (
    <FileLibrary
      // In the FreeFlow suite the suite bar is the brand, and has the Assistant and the account (DocsSuiteBar.tsx).
      brand={
        suite ? undefined : (
          <>
            <HomeIcon />
            <span>{appName()}</span>
            <PlaceSwitch />
          </>
        )
      }
      listTitle={local ? dirName(local.dir) : inOrg ? (sharedRoot ? 'Organization files' : 'My files') : undefined}
      // In the suite the folder tree on the left (DocsNav) has the roots, Recents and Favorites.
      roots={inOrg && !local && !suite ? <RootSwitch organization={org.active!.name} shared={sharedRoot} onSelect={selectRoot} /> : undefined}
      listTabs={!suite || !!local}
      crumbsShown={local ? 2 : undefined}
      crumbTitle={local ? (p) => (p ? `${local.dir.replace(/[\\/]+$/, '')}/${p}` : local.dir) : undefined}
      listIcon={
        local ? (
          <>
            <LocalFolderMenu folder={folder} onFile={(rel) => navigate(`/open?file=${encodeURIComponent(rel)}`)} onFolder={openFolder} />
            {folderStar}
            {/* At the folder's top the folder above it on disk is the parent crumb; below, the trail has one. */}
            {!folder && <LocalFolderParent dir={local.dir} />}
          </>
        ) : (
          folderStar
        )
      }
      folder={folderTrail(folder)}
      folders={recents ? [] : favoritesShown ? (favorites?.folders ?? []) : sharedShown ? (sharedList?.folders ?? []) : folders}
      onOpenFolder={favoritesShown ? (p) => void openFavoriteFolder(p) : sharedShown ? (p) => navigate(`/?${SHARED_WITH_ME_PARAM}=1&in=${encodeURIComponent(p)}`) : openFolder}
      up={
        otherShown
          ? undefined
          : folder
            ? { folder: folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '', onOpen: () => openFolder(folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '') }
            : // At the top of the desktop app's folder: its parent, which the window moves to.
              local && parentDir(local.dir)
              ? { onOpen: () => void api.openLocalPath(parentDir(local.dir)!).catch((e: Error) => setError(e.message)) }
              : undefined
      }
      otherLists={
        user
          ? [{
              label: 'Recents',
              active: recents,
              onSelect: showRecents,
              where: (s) => recentFiles?.where.get(s.id) ?? '',
              // The files opened in this app come first, then the ones Spotlight knows were opened elsewhere.
              first: (s) => !!recentFiles?.app.has(s.id),
              footer: recentsSearching ? (
                <div className="list-more" role="status">
                  <div className="spinner" />
                  Looking for files opened in other apps…
                </div>
              ) : undefined,
              when: 'Last opened',
              empty: local ? 'No file this app can show was opened lately.' : 'The files you open show here.',
              notice: (
                <>
                  {openingRecent && (
                    <div className="import-banner" role="status">
                      Opening “{openingRecent}” and its folder…
                    </div>
                  )}
                  {!!recentFiles?.blocked.length && (
                    <div className="import-banner" role="status">
                      <div>
                        <strong>Files in {recentFiles.blocked.join(', ').replace(/, ([^,]*)$/, ' and $1')} are not listed.</strong> macOS has not let this app read {recentFiles.blocked.length === 1 ? 'that folder' : 'those folders'}. Allow it in System Settings › Privacy &amp; Security › Files and Folders, then open Recents again.
                      </div>
                    </div>
                  )}
                </>
              ),
            },
            {
              label: 'Favorites',
              active: favoritesShown,
              onSelect: (on) => showList(FAVORITES_PARAM, on),
              where: (s) => favorites?.where.get(s.id) ?? '',
              folderWhere: (p) => favorites?.where.get(`folder:${p}`) ?? '',
              when: 'Added',
              empty: 'Add a folder or file with its menu (⋮) › Add to Favorites.',
              notice: favoritesError ? <div className="form-error">{favoritesError}</div> : undefined,
              actions: (s) => [{ label: 'Remove from Favorites', onClick: () => setFavorite(local ? { path: s.id } : { kind: s.kind, id: s.id }, false) }],
              folderActions: (p) => [{ label: 'Remove from Favorites', onClick: () => setFavorite(local ? { path: p } : { folder: p }, false) }],
            },
            ...(inOrg && !local
              ? [{
                  label: 'Shared with me',
                  active: sharedShown,
                  onSelect: (on: boolean) => showList(SHARED_WITH_ME_PARAM, on),
                  where: (s: LibraryItem) => (s.role === 'viewer' ? 'Can view' : s.role === 'manager' ? 'Can share' : 'Can edit'),
                  when: 'Modified',
                  empty: sharedIn ? 'This folder is empty.' : 'Files and folders others share with you show here.',
                  notice: sharedError ? <div className="form-error">{sharedError}</div> : undefined,
                  actions: (s: LibraryItem) => [shareItem(s)],
                  folderActions: (p: string) => shareFolder(sharedList?.folders.find((f) => f.path === p)),
                }]
              : [])]
          : undefined
      }
      // A file of the desktop app's Recents is somewhere else: no thumbnail, folder or row menu until its folder is open.
      thumbnail={elsewhere ? undefined : (s) => <FileThumb item={s} />}
      // Documents, presentations, spreadsheets and web pages show in their own page, drawn small; a picture,
      // video or PDF is quicker as its thumbnail, which shows it just as well.
      preview={
        elsewhere
          ? undefined
          : (s) => (s.kind === 'file' && !isHtmlName(s.title) && !s.text ? <FileThumb item={s} /> : <FilePreviewFrame href={pathOf(s)} title={s.title} text={s.kind === 'doc' || s.kind === 'markdown' || s.kind === 'sheet' || !!s.text} />)
      }
      onGettingStarted={() => void openGuide()}
      searchInBar={!!suite}
      search={search}
      onSearchChange={setSearch}
      onFind={otherShown ? undefined : async (q) => {
        // Coming back to results that were just shown does not search again; a change to the list does.
        if (lastFind?.text !== `${rootKey}:${q}`) lastFind = { text: `${rootKey}:${q}`, result: findEverywhere(q, place) };
        const mine = lastFind;
        return mine.result.catch((e: unknown) => {
          if (lastFind === mine) lastFind = null;
          throw e;
        });
      }}
      onCreateFolder={otherShown ? undefined : async (name) => {
        await api.createFolder(place, name);
        await load();
      }}
      onRenameFolder={otherShown ? undefined : async (path, name) => {
        await api.renameFolder(placeAt(path), name);
        await load();
      }}
      onDeleteFolder={async (path) => {
        await api.deleteFolder(placeAt(path));
        await load();
      }}
      cloud={!local}
      onDownloadFolder={(path) => window.location.assign(`/api/folders/download?${new URLSearchParams(placeFieldsOf(placeAt(path)))}`)}
      onMove={otherShown ? undefined : async (s, to) => {
        await api.moveToFolder(s.kind, s.id, placeAt(to));
        await load();
      }}
      // The suite's folder tree beside the list (DocsNav) takes a file dragged from it, into a folder of the same root.
      onDragFile={suite && !otherShown && !local ? (s) => setDraggedFile(s && { kind: s.kind, id: s.id, title: s.title, folder: s.folder ?? '', root: sharedRoot ? 'org' : 'me' }) : undefined}
      // The desktop app: a file dragged out of the list is the file itself to other apps (Finder, a video editor).
      onDragOut={local && !otherShown ? (s) => void api.dragOutLocal(s.kind, s.id).catch((e: Error) => setError(e.message)) : undefined}
      folderActions={(path) => [
        ...(user ? [favoriteAction(`folder:${path}`, { folder: path, root: place })] : []),
        ...folderScopeActions(path),
        ...(desktop ? [{ label: `Open in ${desktop.fileBrowser}`, onClick: () => void api.revealLocal({ folder: path }).catch((e: Error) => setError(e.message)) }] : []),
      ]}
      headerActions={
        <>
          {/* Find a file (⌘P) in every folder, as in the editors; the search box beside it filters this list. */}
          <FileSearchButton />
          <div className="home-more" ref={moreRef}>
            <button className="btn home-more-btn" aria-label="More" aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)}>
              ⋯
            </button>
            {moreOpen && (
              <div className="home-more-menu" role="menu">
                <a role="menuitem" href="/api/export.zip" onClick={() => setMoreOpen(false)} title="Download every document, presentation and spreadsheet as a zip (Markdown, PowerPoint, Excel and JSON)">
                  Export all
                </a>
                {/* The desktop app has no off-box copy to restore from and no app-change jobs. */}
                {!local && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      openTrash();
                    }}
                    title="Files deleted in the last 30 days"
                  >
                    Trash
                  </button>
                )}
                <button
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    void openGuide();
                  }}
                  title="A short guide to the app, as a presentation in your files"
                >
                  Getting started
                </button>
                <Link role="menuitem" to="/connectors" title="Connect data sources such as Brex">
                  Connectors
                </Link>
                {!local && (
                  <Link role="menuitem" to="/changes" title="Changes the assistant made to the app">
                    Changes
                  </Link>
                )}
                <Link role="menuitem" to="/settings" title="What the assistant runs on, and connecting your agent">
                  Settings
                </Link>
              </div>
            )}
          </div>
          {!suite && <AgentButton />}
          {!suite && <Account />}
        </>
      }
      items={recents ? (recentFiles?.items ?? null) : favoritesShown ? (favorites?.items ?? null) : sharedShown ? (sharedList?.items ?? null) : items}
      error={recents ? recentsError : error}
      onCreate={async (kind, title) => {
        // In Organization files (its top or a folder of it) a new file is the organization's; anywhere else it is the user's own.
        if (kind === 'sheet') navigate(`/s/${(await api.createSheet(title, newPlace)).sheet.id}`);
        else if (kind === 'deck') navigate(`/d/${(await api.createDeck(title, undefined, newPlace)).deck.id}`);
        else if (kind === 'markdown') navigate(`/md/${(await api.createMarkdown(title, '', newPlace)).doc.id}`);
        else if (kind === 'whiteboard') navigate(`/w/${(await api.createWhiteboard(title, newPlace)).board.id}`);
        else navigate(`/doc/${(await api.createDoc(title, undefined, newPlace)).doc.id}`);
      }}
      // Any file can be added: the kinds the app knows open in it, the rest are kept to download, move or delete.
      importAccept=""
      importLabel="Import file"
      tiles={
        local || user ? (
          <>
            <div>
              {/* Settings has the MCP address (the desktop app's own, or the hosted one) and the agents connected. */}
              <button className="new-sheet-tile help-tile agent-tile" onClick={() => navigate('/settings#agents')}>
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 3v4M15 3v4M7 7h10v4a5 5 0 0 1-10 0zM12 16v5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="help-tile-title">Connect your agent</span>
                <span className="help-tile-sub">
                  Claude Code &amp; more <span aria-hidden="true">→</span>
                </span>
              </button>
            </div>
            <div>
              <ScratchPadTile local={!!local} folder={folder} onError={setError} />
            </div>
          </>
        ) : undefined
      }
      importing={importing}
      onImport={(file) => void importFile(file)}
      onImportMany={(files) => void importFiles(files)}
      importQueue={importQueue}
      onDismissImportQueue={() => setImportQueue(null)}
      onOpen={(s) => (recents ? void openRecent(s) : favoritesShown ? void openFavorite(s) : navigate(pathOf(s)))}
      onOpenInNewTab={elsewhere ? undefined : (s) => void window.open(appUrl(pathOf(s)), '_blank')}
      titleLink={elsewhere ? undefined : (s, children) => (
        <Link to={pathOf(s)} className="sheet-title" onClick={(e) => e.stopPropagation()}>
          {children}
        </Link>
      )}
      rowActions={(s) => [
        ...(user ? [favoriteAction(`${s.kind}:${s.id}`, { kind: s.kind, id: s.id })] : []),
        {
          label: s.kind === 'deck' ? 'Download as PowerPoint' : s.kind === 'doc' || s.kind === 'markdown' ? 'Download as Markdown' : s.kind === 'file' ? 'Download' : s.format === 'csv' ? 'Download as CSV' : 'Download as Excel',
          onClick: () => window.location.assign(s.kind === 'file' ? `/api/files/${s.id}/download` : `/api/files/${s.id}/export`),
        },
        ...(s.kind === 'sheet' && s.format !== 'csv' ? [{ label: 'Download as CSV', onClick: () => window.location.assign(`/api/files/${s.id}/export?format=csv`) }] : []),
        ...(s.kind === 'doc' || s.kind === 'deck' || s.kind === 'markdown' || (s.kind === 'file' && /\.html?$/i.test(s.title))
          ? [{ label: 'Download as PDF', onClick: () => void downloadPdf(s.id).catch((e: Error) => setError(e.message)) }]
          : []),
        ...(s.kind === 'sheet' ? [{ label: 'Create branch', onClick: () => setBranching(s) }] : []),
        ...(s.kind === 'file' && /\.pdf$/i.test(s.title)
          ? [{ label: 'Convert to Markdown', onClick: () => api.pdfToMarkdown(s.id).then(({ doc, warnings }) => navigate(`/md/${doc.id}`, { state: { importWarnings: warnings } }), (e: Error) => setError(e.message)) }]
          : []),
        { label: 'Move to…', onClick: () => setMoving(s) },
        ...fileScopeActions(s),
        ...(desktop ? [{ label: `Open in ${desktop.fileBrowser}`, onClick: () => void api.revealLocal({ kind: s.kind, id: s.id }).catch((e: Error) => setError(e.message)) }] : []),
        // Copies between the folder and the web (desktop app): from a folder here, from the web to a folder.
        ...(local
          ? [{ label: 'Upload to Web…', onClick: () => setUploading(s) }]
          : [{ label: inDesktopApp() ? 'Download to Folder…' : 'Download to MCP Docs', onClick: () => void (window.location.href = downloadLink(s)) }]),
      ]}
      onRename={async (s, title) => {
        await (s.kind === 'file' ? api.renameFile(s.id, title) : s.kind === 'deck' ? api.renameDeck(s.id, title) : s.kind === 'doc' ? api.renameDoc(s.id, title) : s.kind === 'markdown' ? api.renameMarkdown(s.id, title) : s.kind === 'whiteboard' ? api.renameWhiteboard(s.id, title) : api.renameSheet(s.id, title));
        await load();
      }}
      onDelete={async (s) => {
        await (s.kind === 'deck' ? api.deleteDeck(s.id) : s.kind === 'doc' ? api.deleteDoc(s.id) : s.kind === 'markdown' ? api.deleteMarkdown(s.id) : s.kind === 'whiteboard' ? api.deleteWhiteboard(s.id) : s.kind === 'file' ? api.deleteFile(s.id) : api.deleteSheet(s.id));
        await load();
      }}
    >
      {sharingWith && <ShareWithDialog {...sharingWith} onClose={() => setSharingWith(null)} onMoved={() => void load()} />}
      {trash && (
        <Modal title="Trash" onClose={() => setTrash(null)}>
          {trash === 'loading' ? (
            <p>Loading…</p>
          ) : !trash.available ? (
            <p>Deleted files cannot be restored on this server: no backup store is configured.</p>
          ) : trash.files.length === 0 ? (
            <p>Nothing has been deleted in the last 30 days.</p>
          ) : (
            <table className="sheet-list trash-list">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Deleted</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {trash.files.map((f) => (
                  <tr key={f.id}>
                    <td>
                      {kindIcon(f)} {f.title}
                    </td>
                    <td>{formatWhen(f.deletedAt)}</td>
                    <td>
                      <button className="btn" disabled={restoring === f.id} onClick={() => void restoreFile(f)}>
                        {restoring === f.id ? 'Restoring…' : 'Restore'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Modal>
      )}
      {moving && (
        <MoveModal
          title={moving.title}
          from={moving.folder ?? ''}
          rootName={local ? dirName(local.dir) : inOrg ? (moving.shared ? 'Organization files' : 'My files') : 'Your files'}
          shared={!!moving.shared}
          workspace={moving.workspaceId}
          onMove={async (to) => {
            await api.moveToFolder(moving.kind, moving.id, moving.shared ? { folder: to, shared: true, workspace: moving.workspaceId } : moving.workspaceId ? { folder: to, workspace: moving.workspaceId } : to);
            await load();
          }}
          onClose={() => setMoving(null)}
        />
      )}
      {uploading && <UploadToWebDialog file={uploading} onClose={() => setUploading(null)} />}
      {orgMoving && (
        <OrganizationPicker
          title={orgMoving.title}
          current={orgMoving.workspaceId ?? org.active?.id ?? null}
          shared={orgMoving.shared}
          onPick={async (workspace) => {
            if (orgMoving.kind === 'folder') await api.setFolderScope(orgMoving.id, place, { shared: orgMoving.shared, workspace });
            else await api.setFileScope(orgMoving.id, { shared: orgMoving.shared, workspace });
            await load();
          }}
          onClose={() => setOrgMoving(null)}
        />
      )}
      {webDownload && local && (
        <DownloadFromWebDialog
          file={webDownload}
          rootName={dirName(local.dir)}
          startIn={folder}
          onDone={(made) => navigate(pathOfFile(made.kind, made.id))}
          onClose={closeWebDownload}
        />
      )}
      {branching && (
        <PromptModal
          title="Create branch"
          label="Branch name"
          initial={`${branching.title} (branch)`}
          confirmText="Create branch"
          onConfirm={async (title) => {
            const { sheet } = await api.branchSheet(branching.id, title);
            navigate(`/s/${sheet.id}`);
          }}
          onClose={() => setBranching(null)}
        />
      )}
    </FileLibrary>
  );
}
