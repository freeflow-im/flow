// The suite bar (docs/specs/freeflow-suite.md §2.5): one 56px bar above every signed-in page of Chat and Docs.
// Left, where you are: the mark, "FreeFlow", the organization's name with its switcher. Centre, which app: Docs,
// Chat, Mail, Calendar, then any app added since (⌘1 onwards, by the manifests). Right, tools then you: search (opens in place, ⌘K), the Assistant,
// the scratchpad, notifications, the account menu. Presentational: every app passes its data and callbacks, the bar fetches nothing.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { BOOKING_SETTINGS_PATH, useBookingLink } from './bookingLink';
import { isInHome, routeLinksToHome } from './lib/embed';
import { SuiteMark } from './SuiteMark';
import { SuiteAlerts, useClosedAlerts, useMeetingAlerts, type SuiteAlert } from './alerts';
import { SpeechChip, useSpeech } from './speech';
import { useServerAlerts } from './serverAlerts';
import { ReconnectLabels, useReconnectNotices } from './calendarAlerts';
import { useAlertNotifications, useDesktopOff, useDesktopPermission } from './desktopNotify';
import { Scratchpad } from './Scratchpad';
import './suite-bar.css';

/** One entry of a tab's menu: a link, or a line apart (`divider`). */
export interface SuiteTabMenuItem { id: string; label: string; href: string; current?: boolean; divider?: boolean; /** An emoji before the label. */ icon?: string; /** An image before the label (an installed app's icon). */ iconUrl?: string }

export interface SuiteTab {
  id: string;
  label: string;
  /** Where the tab goes. A disabled tab has none to go to. */
  href: string;
  active?: boolean;
  /** An unread count, drawn as a blue pill after the label when above 0. */
  badge?: number;
  /** A placeholder: grey, not clickable, "Coming soon" on hover (or `title`). */
  disabled?: boolean;
  title?: string;
  /** Instead of following `href` (an app's own router, or nothing for the tab you are on). */
  onSelect?: () => void;
  /** The digit after ⌘ that opens it (its manifest's), when 1–9. Tabs given none are numbered by their place. */
  shortcut?: string;
  /** A menu instead of a link (the installed apps, docs/specs/user-apps.md §6): its entries, each a link. */
  menu?: SuiteTabMenuItem[];
}

/** Each tab's ⌘ digit: its own `shortcut` when the tabs carry them (a tab outside 1–9, Home's 0, has none), else its place. */
export function tabKeys(tabs: readonly SuiteTab[]): (string | null)[] {
  const own = tabs.some((t) => t.shortcut !== undefined);
  return tabs.map((t, i) => (own ? (t.shortcut && /^[1-9]$/.test(t.shortcut) ? t.shortcut : null) : i < 9 ? String(i + 1) : null));
}

export interface SuiteOrganizationEntry {
  id: string;
  name: string;
  unread: number;
  active: boolean;
  avatarUrl?: string | null;
  /** The server it lives on; rows are grouped by it when there is more than one. */
  group?: string;
}

export interface SuiteOrganization {
  /** The selected organization's name ('' for none). */
  name: string;
  entries: SuiteOrganizationEntry[];
  onSelect(id: string): void;
  /** "Add an organization…" (create, join, or answer an invitation). */
  onAdd(): void;
  /** A count on "Add an organization…" (pending invitations). */
  addBadge?: number;
  /** "Organization settings", for someone who may change them. */
  onSettings?: () => void;
  /** "Automations" (the Admin app's section every member may open, docs/specs/workspace-admin.md §2). */
  onAutomations?: () => void;
  /** "Invite people". */
  onInvite?: () => void;
}

export interface SuiteSearch {
  placeholder: string;
  onSubmit(query: string): void;
  /**
   * A live search (Docs' file list): the app keeps the text (`value`) and hears each change, so a page can filter as
   * the person types. The field then stays open while it has text, and Enter does not clear it. Without it the field
   * is only a way to submit, and closes after.
   */
  value?: string;
  onChange?(query: string): void;
}

/** Opens the bar's search from elsewhere on the page, with the text already typed (a key pressed on a list). */
export const SUITE_SEARCH_EVENT = 'suite-search';
export const openSuiteSearch = (text = '') => window.dispatchEvent(new CustomEvent(SUITE_SEARCH_EVENT, { detail: text }));

export interface SuiteAccount {
  name: string;
  email: string;
  avatarUrl?: string | null;
  /** The user's status, shown on the avatar and in the menu. */
  status?: { emoji: string; text: string } | null;
  /** The presence row: Active (with Set away) or Away (with Set active). */
  presence?: { active: boolean; onToggle(): void };
  onSetStatus?: () => void;
  onProfile(): void;
  onSettings(): void;
  onLogout(): void;
  /** More rows after Settings (Chat's Help). */
  extra?: { label: string; onSelect(): void }[];
}

export interface SuiteBarProps {
  tabs: SuiteTab[];
  organization?: SuiteOrganization;
  search?: SuiteSearch;
  assistant?: { onOpen(): void; active?: boolean };
  notifications?: { onOpen(): void; badge?: number };
  account: SuiteAccount;
  /**
   * Where the FreeFlow logo goes: the home of the app you are in (Docs' file list, Chat's #general, Mail's inbox).
   * Without it, the active tab's own link.
   */
  home?: { href: string; onSelect?: () => void };
  /** The page's own alerts, slid down under the bar beside the meeting alerts (alerts.tsx). */
  alerts?: SuiteAlert[];
  /** `false`: no meeting alerts on this page (a page with no calendar). On by default, for the organization the bar shows. */
  meetingAlerts?: false;
  /** `false`: no scratchpad button (Scratchpad.tsx). On by default, beside the bell. */
  scratchpad?: false;
}

type Menu = 'org' | 'account' | 'apps' | null;

/** Initials for an avatar without a picture: the first letters of the first two words (one for a single word). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? '?').slice(0, 1)).toUpperCase();
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

function Badge({ count, label }: { count: number | undefined; label?: string }) {
  if (!count || count <= 0) return null;
  return (
    <span className="sb-badge" aria-label={label ?? `${count} unread`}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

function Picture({ src, name, className }: { src?: string | null | undefined; name: string; className: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <span className={className} aria-hidden="true">
      {src && !failed ? <img src={src} alt="" onError={() => setFailed(true)} /> : initials(name)}
    </span>
  );
}

const Caret = ({ up }: { up?: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="sb-caret">
    <path d={up ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const SearchIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
    <path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);
const Spark = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="sb-spark">
    <path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z" fill="currentColor" />
    <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" fill="currentColor" />
  </svg>
);
const Bell = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    <path d="M10 20a2 2 0 0 0 4 0" fill="none" stroke="currentColor" strokeWidth="2" />
  </svg>
);
const Check = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="sb-check">
    <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const ICONS: Record<string, ReactNode> = {
  booking: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M9 15l2 2 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  status: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="9" cy="10" r="1.2" fill="currentColor" />
      <circle cx="15" cy="10" r="1.2" fill="currentColor" />
    </svg>
  ),
  profile: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M4 21a8 8 0 0 1 16 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
  settings: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
      <path
        d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  ),
  help: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="17" r="1.1" fill="currentColor" />
    </svg>
  ),
  logout: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M16 17l5-5-5-5M21 12H9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
};

/** ⌘ on a Mac, Ctrl elsewhere: the modifier the bar's shortcuts use. */
function isMod(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
}

/**
 * In a browser, another app opens in a browser tab of its own, named for the app, so choosing it again from any tab
 * returns to that one rather than opening more. The desktop and native apps show one page at a time, so they stay.
 */
export function appsOpenApart(): boolean {
  if (typeof window === 'undefined' || window.top !== window.self) return false;
  if (/Electron/.test(navigator.userAgent)) return false;
  return !(window as { webkit?: { messageHandlers?: unknown } }).webkit?.messageHandlers;
}

/** The browser tab an app opens in (window.name). */
export const appWindowName = (appId: string) => `freeflow-${appId}`;

function followTab(tab: SuiteTab): void {
  if (tab.disabled) return;
  if (tab.onSelect) tab.onSelect();
  else if (tab.active) return;
  else if (appsOpenApart()) window.open(tab.href, appWindowName(tab.id));
  else window.location.assign(tab.href);
}

/**
 * The bar, or nothing inside Home (lib/embed.ts): Home's own bar is above the frame, and there a link to another app
 * opens in Home instead of in the frame.
 */
export function SuiteBar(props: SuiteBarProps) {
  const [inHome] = useState(isInHome);
  const ownApp = props.tabs.find((t) => t.active)?.id ?? '';
  useEffect(() => (inHome ? routeLinksToHome(ownApp) : undefined), [inHome, ownApp]);
  // This browser tab is the app's own: another app's bar sends this app here instead of to a new tab.
  useEffect(() => {
    if (!inHome && ownApp && appsOpenApart()) window.name = appWindowName(ownApp);
  }, [inHome, ownApp]);
  return inHome ? null : <TheSuiteBar {...props} />;
}

function TheSuiteBar({ tabs, organization, search, assistant, notifications, account, home, alerts, meetingAlerts, scratchpad }: SuiteBarProps) {
  // The alerts under the bar (Taskboard task 12): the page's own, then the meetings about to start, then the server's (an
  // agent's show_alert, pushed as it happens); closed ones stay closed, and a server one is closed on the server too.
  const [closedAlerts, closeLocally] = useClosedAlerts();
  const activeOrganization = organization?.entries.find((e) => e.active)?.id ?? null;
  const meetings = useMeetingAlerts(meetingAlerts === false ? null : activeOrganization, closedAlerts);
  const [fromServer, closeOnServer] = useServerAlerts(activeOrganization);
  // An agent reading aloud (speech.tsx): one tab plays, every tab shows who is speaking, a click stops it.
  const speech = useSpeech(activeOrganization);
  // A connected calendar that stopped letting FreeFlow in: a short label under the bar, with Reconnect (task 38).
  // Not on Calendar's own page, which has its own banner for this.
  const onCalendar = tabs.find((t) => t.active)?.id === 'calendar';
  const reconnects = useReconnectNotices(meetingAlerts === false || onCalendar ? null : activeOrganization, closedAlerts);
  const shownAlerts = [...(alerts ?? []).filter((a) => !closedAlerts.has(a.id)), ...meetings, ...fromServer];
  const closeAlert = (id: string) => { if (!closeOnServer(id)) closeLocally(id); };
  // …and each meeting alert as a desktop notification too, once across tabs (task 15); permission is asked from a click.
  const [desktopPermission, askDesktop] = useDesktopPermission();
  const [desktopOff, setDesktopOff] = useDesktopOff();
  const notified = useMemo(() => [...meetings, ...fromServer], [meetings, fromServer]);
  useAlertNotifications(notified, desktopPermission, desktopOff);
  const turnOnDesktop = () => { setDesktopOff(false); askDesktop(); };
  const [menu, setMenu] = useState<Menu>(null);
  const [searching, setSearching] = useState(false);
  const [ownQuery, setOwnQuery] = useState('');
  const live = !!search?.onChange;
  const query = live ? (search?.value ?? '') : ownQuery;
  const setQuery = (q: string) => (live ? search!.onChange!(q) : setOwnQuery(q));
  // A live search with text stays open, so the text that filters the page stays in view.
  const open = searching || (live && !!query);
  const orgRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const appsRef = useRef<HTMLSpanElement>(null);
  // The booking page row: asked for when the account menu opens, in the organization the bar shows.
  const booking = useBookingLink(menu === 'account', activeOrganization);
  const [copied, setCopied] = useState(false);
  const copyBooking = (url: string) => {
    void navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    // The row says so for a moment, then the menu closes.
    setTimeout(() => { setCopied(false); setMenu(null); }, 900);
  };
  const searchRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const keys = tabKeys(tabs);
  const [apart] = useState(appsOpenApart);

  const closeSearch = () => {
    setSearching(false);
    setQuery('');
  };
  const searchRefs = useRef({ query, setQuery });
  searchRefs.current = { query, setQuery };

  // Another part of the page opens the search with what was typed there (openSuiteSearch).
  useEffect(() => {
    if (!search) return;
    const onOpen = (e: Event) => {
      const text = String((e as CustomEvent).detail ?? '');
      setMenu(null);
      setSearching(true);
      // Typed while the field had no focus: it goes after the text already there.
      if (text) searchRefs.current.setQuery(searchRefs.current.query + text);
      inputRef.current?.focus();
    };
    window.addEventListener(SUITE_SEARCH_EVENT, onOpen);
    return () => window.removeEventListener(SUITE_SEARCH_EVENT, onOpen);
  }, [!!search]);

  // ⌘1 to ⌘9 switch apps (one per tab, in the manifests' shortcut order), ⌘K opens the search. An app that already used the key (an editor's own ⌘K) wins.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isMod(e)) return;
      if (/^[1-9]$/.test(e.key)) {
        const keys = tabKeys(tabsRef.current);
        const tab = tabsRef.current[keys.indexOf(e.key)];
        if (!tab || tab.disabled) return;
        e.preventDefault();
        followTab(tab);
      } else if (search && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setMenu(null);
        setSearching(true);
        inputRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [search]);

  // A click elsewhere closes the open menu and the search field.
  useEffect(() => {
    if (!menu && !searching) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menu === 'org' && !orgRef.current?.contains(t)) setMenu(null);
      if (menu === 'account' && !accountRef.current?.contains(t)) setMenu(null);
      if (menu === 'apps' && !appsRef.current?.contains(t)) setMenu(null);
      // A live search keeps its text (it is filtering the page); only the focus goes.
      if (searching && !searchRef.current?.contains(t)) (live ? setSearching(false) : closeSearch());
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menu, searching, live]);

  useEffect(() => {
    if (searching) inputRef.current?.focus();
  }, [searching]);

  const onMenuKey = (e: ReactKeyboardEvent, trigger: HTMLElement | null) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      setMenu(null);
      trigger?.focus();
    }
  };

  /** A menu row's click: the menu closes first, then the row acts. */
  const pick = (action: () => void) => () => {
    setMenu(null);
    action();
  };

  const groups = organization ? [...new Set(organization.entries.map((e) => e.group ?? ''))] : [];
  const grouped = groups.length > 1;
  const away = account.presence && !account.presence.active;

  return (
    <header className="sb-bar" data-testid="suite-bar">
      <div className="sb-left">
        {(() => {
          const active = tabs.find((t) => t.active && !t.disabled);
          const target = home ?? (active ? { href: active.href, onSelect: active.onSelect } : undefined);
          const mark = (
            <>
              <SuiteMark />
              <span className="sb-wordmark">FreeFlow</span>
            </>
          );
          if (!target) return mark;
          return (
            <a
              className="sb-home"
              href={target.href}
              title="Home"
              data-testid="suite-home"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0 || !target.onSelect) return; // the browser's own
                e.preventDefault();
                target.onSelect();
              }}
            >
              {mark}
            </a>
          );
        })()}
        {organization && (
          <>
            <span className="sb-divider" aria-hidden="true" />
            <div className="sb-org" ref={orgRef} onKeyDown={(e) => onMenuKey(e, orgRef.current?.querySelector('button') ?? null)}>
              <button
                type="button"
                className="sb-org-btn"
                aria-label={`Switch organization${organization.name ? ` (${organization.name})` : ''}`}
                aria-haspopup="menu"
                aria-expanded={menu === 'org'}
                data-testid="suite-org-button"
                title={organization.name || undefined}
                onClick={() => setMenu(menu === 'org' ? null : 'org')}
              >
                <span className="sb-org-name">{organization.name || 'Choose an organization'}</span>
                <Caret up={menu === 'org'} />
              </button>
              {menu === 'org' && (
                <div className="sb-menu sb-org-menu" role="menu" aria-label="Organizations" data-testid="suite-org-menu">
                  {groups.map((group) => (
                    <div key={group} role="group" aria-label={grouped ? group : 'Your organizations'}>
                      <div className="sb-menu-label">{grouped ? group : 'Your organizations'}</div>
                      {organization.entries
                        .filter((e) => (e.group ?? '') === group)
                        .map((e) => (
                          <button
                            key={e.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={e.active}
                            className={`sb-menu-item sb-org-entry${e.active ? ' active' : ''}`}
                            data-testid={`suite-org-${e.id}`}
                            onClick={pick(() => !e.active && organization.onSelect(e.id))}
                          >
                            <Picture src={e.avatarUrl} name={e.name} className="sb-org-mark" />
                            <span className="sb-menu-text">{e.name}</span>
                            {e.active ? <Check /> : <Badge count={e.unread} />}
                          </button>
                        ))}
                    </div>
                  ))}
                  {organization.entries.length > 0 && <div className="sb-menu-sep" role="separator" />}
                  <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-org-add" onClick={pick(organization.onAdd)}>
                    <span className="sb-menu-text">Add an organization…</span>
                    <Badge count={organization.addBadge} label={`${organization.addBadge} invitation${organization.addBadge === 1 ? '' : 's'}`} />
                  </button>
                  {organization.onSettings && (
                    <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-org-settings" onClick={pick(organization.onSettings)}>
                      Organization settings
                    </button>
                  )}
                  {organization.onAutomations && (
                    <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-org-automations" onClick={pick(organization.onAutomations)}>
                      Automations
                    </button>
                  )}
                  {organization.onInvite && (
                    <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-org-invite" onClick={pick(organization.onInvite)}>
                      Invite people
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <nav className="sb-tabs" aria-label="Apps">
        {tabs.map((tab, i) =>
          tab.menu ? (
            <span key={tab.id} className="sb-tab-menu" ref={appsRef}>
              <button
                type="button"
                className="sb-tab"
                aria-current={tab.active ? 'page' : undefined}
                aria-haspopup="menu"
                aria-expanded={menu === 'apps'}
                title={tab.title ?? tab.label}
                data-testid={`suite-tab-${tab.id}`}
                onClick={() => setMenu(menu === 'apps' ? null : 'apps')}
              >
                {tab.label}
                <Caret up={menu === 'apps'} />
              </button>
              {menu === 'apps' && (
                <div className="sb-menu sb-tab-dropdown" role="menu" aria-label={tab.label} data-testid={`suite-tab-menu-${tab.id}`}>
                  {tab.menu.map((item) =>
                    item.divider ? (
                      <div key={item.id} className="sb-menu-divider" role="separator" />
                    ) : (
                      <a key={item.id} className="sb-menu-item" role="menuitem" href={item.href} aria-current={item.current ? 'page' : undefined} onClick={() => setMenu(null)}>
                        {item.iconUrl ? <img className="sb-menu-app-icon" src={item.iconUrl} alt="" /> : item.icon ? <span aria-hidden="true">{item.icon}</span> : null}
                        {item.label}
                      </a>
                    ),
                  )}
                </div>
              )}
            </span>
          ) : tab.disabled ? (
            <a key={tab.id} className="sb-tab" aria-disabled="true" title={tab.title ?? 'Coming soon'} data-testid={`suite-tab-${tab.id}`}>
              {tab.label}
            </a>
          ) : (
            <a
              key={tab.id}
              className="sb-tab"
              href={tab.href}
              target={!tab.active && !tab.onSelect && apart ? appWindowName(tab.id) : undefined}
              aria-current={tab.active ? 'page' : undefined}
              title={keys[i] ? `${tab.title ?? tab.label} (⌘${keys[i]})` : (tab.title ?? tab.label)}
              data-testid={`suite-tab-${tab.id}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // a new tab or window: the browser's
                if (tab.onSelect || tab.active) {
                  e.preventDefault();
                  tab.onSelect?.();
                }
              }}
            >
              {tab.label}
              <Badge count={tab.badge} label={`${tab.badge} unread`} />
            </a>
          ),
        )}
      </nav>

      <div className="sb-right">
        <SpeechChip view={speech} />
        {search &&
          (open ? (
            <form
              ref={searchRef}
              className="sb-search"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                const q = query.trim();
                if (!q) return;
                if (!live) closeSearch();
                search.onSubmit(q);
              }}
            >
              <SearchIcon size={18} />
              <input
                ref={inputRef}
                type="search"
                aria-label="Search"
                placeholder={search.placeholder}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return;
                  e.preventDefault();
                  e.stopPropagation();
                  closeSearch();
                }}
              />
              <kbd className="sb-kbd">esc</kbd>
            </form>
          ) : (
            <button type="button" className="sb-icon-btn sb-search-btn" aria-label="Search" title="Search (⌘K)" data-testid="suite-search" onClick={() => { setMenu(null); setSearching(true); }}>
              <SearchIcon />
            </button>
          ))}
        {assistant && (
          <button type="button" className="sb-assistant" aria-pressed={!!assistant.active} aria-label="Assistant" data-testid="suite-assistant" onClick={assistant.onOpen}>
            <Spark />
            <span className="sb-assistant-label">Assistant</span>
          </button>
        )}
        {scratchpad !== false && <Scratchpad />}
        {notifications && (
          <button type="button" className="sb-icon-btn sb-notifications" aria-label="Notifications" title="Notifications" data-testid="suite-notifications" onClick={notifications.onOpen}>
            <Bell />
            {!!notifications.badge && <span className="sb-dot" aria-label={`${notifications.badge} unread`} />}
          </button>
        )}
        <div className="sb-account" ref={accountRef} onKeyDown={(e) => onMenuKey(e, accountRef.current?.querySelector('button') ?? null)}>
          <button
            type="button"
            className="sb-account-btn"
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={menu === 'account'}
            data-testid="suite-account-button"
            onClick={() => setMenu(menu === 'account' ? null : 'account')}
          >
            <span className="sb-avatar-wrap">
              <Picture src={account.avatarUrl} name={account.name} className="sb-avatar" />
              {account.status?.emoji && <span className="sb-avatar-status" aria-hidden="true">{account.status.emoji}</span>}
            </span>
            <span className="sb-account-name">{firstName(account.name)}</span>
          </button>
          {menu === 'account' && (
            <div className="sb-menu sb-account-menu" role="menu" aria-label="Account" data-testid="suite-account-menu">
              <div className="sb-account-head">
                <Picture src={account.avatarUrl} name={account.name} className="sb-avatar sb-avatar-lg" />
                <div className="sb-account-who">
                  <div className="sb-account-full">{account.name}</div>
                  {account.email && <div className="sb-account-email">{account.email}</div>}
                </div>
              </div>
              {(account.presence || account.onSetStatus) && <div className="sb-menu-sep" role="separator" />}
              {account.presence && (
                <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-presence" onClick={pick(account.presence.onToggle)}>
                  <span className="sb-menu-icon" aria-hidden="true">
                    <span className={`sb-presence-dot${away ? ' away' : ''}`} />
                  </span>
                  <span className="sb-menu-text">{away ? 'Away' : 'Active'}</span>
                  <span className="sb-menu-hint">{away ? 'Set active' : 'Set away'}</span>
                </button>
              )}
              {account.onSetStatus && (
                <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-set-status" onClick={pick(account.onSetStatus)}>
                  <span className="sb-menu-icon">{account.status?.emoji && !away ? <span className="sb-status-emoji">{account.status.emoji}</span> : ICONS.status}</span>
                  <span className="sb-menu-text">{account.status?.text && !away ? account.status.text : 'Set a status…'}</span>
                  {account.status?.text && !away && <span className="sb-menu-hint">Change</span>}
                </button>
              )}
              <div className="sb-menu-sep" role="separator" />
              <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-profile" onClick={pick(account.onProfile)}>
                <span className="sb-menu-icon">{ICONS.profile}</span>
                My profile
              </button>
              <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-settings" onClick={pick(account.onSettings)}>
                <span className="sb-menu-icon">{ICONS.settings}</span>
                Settings
              </button>
              {booking?.kind === 'on' && (
                <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-booking-copy" onClick={() => copyBooking(booking.url)}>
                  <span className="sb-menu-icon">{copied ? <Check /> : ICONS.booking}</span>
                  {copied ? 'Link copied' : 'Copy booking link'}
                </button>
              )}
              {booking?.kind === 'off' && (
                <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-booking-create" onClick={pick(() => window.location.assign(BOOKING_SETTINGS_PATH))}>
                  <span className="sb-menu-icon">{ICONS.booking}</span>
                  Create booking page
                </button>
              )}
              {desktopPermission === 'default' && (
                <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-desktop-notifications" onClick={pick(turnOnDesktop)}>
                  <span className="sb-menu-icon"><Bell /></span>
                  <span className="sb-menu-text">Turn on desktop notifications</span>
                </button>
              )}
              {desktopPermission === 'granted' && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={!desktopOff}
                  className="sb-menu-item"
                  data-testid="suite-desktop-notifications"
                  onClick={() => setDesktopOff(!desktopOff)}
                >
                  <span className="sb-menu-icon"><Bell /></span>
                  <span className="sb-menu-text">Desktop notifications</span>
                  <span className={`sb-switch${desktopOff ? '' : ' on'}`} aria-hidden="true" />
                </button>
              )}
              {desktopPermission === 'denied' && (
                <div role="menuitem" aria-disabled="true" className="sb-menu-item sb-menu-item-note" data-testid="suite-desktop-notifications">
                  <span className="sb-menu-icon"><Bell /></span>
                  <span className="sb-menu-text">
                    Desktop notifications are blocked
                    <span className="sb-menu-sub">Allow notifications for this site in your browser's settings.</span>
                  </span>
                </div>
              )}
              {account.extra?.map((x) => (
                <button key={x.label} type="button" role="menuitem" className="sb-menu-item" onClick={pick(x.onSelect)}>
                  <span className="sb-menu-icon">{ICONS[x.label.toLowerCase()] ?? null}</span>
                  {x.label}
                </button>
              ))}
              <div className="sb-menu-sep" role="separator" />
              <button type="button" role="menuitem" className="sb-menu-item" data-testid="suite-logout" onClick={pick(account.onLogout)}>
                <span className="sb-menu-icon">{ICONS.logout}</span>
                Log out
              </button>
            </div>
          )}
        </div>
      </div>
      <ReconnectLabels notices={reconnects} onClose={closeLocally} />
      <SuiteAlerts alerts={shownAlerts} onClose={closeAlert} onTurnOnDesktop={desktopPermission === 'default' && meetings.length ? turnOnDesktop : undefined} />
    </header>
  );
}
