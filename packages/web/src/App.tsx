import { useCallback, useEffect, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import ServerConnections from './components/ServerConnections';
import { REGISTRY_KEY } from './lib/connections';
import { OPEN_WORKSPACE_EVENT } from './lib/workspaceSwitcher';
import { consumeHandoffCallback, pendingHandoff } from './lib/authHandoff';
import { installDeepLinks, type DeepLink } from './lib/deepLinks';
import { getHost } from './lib/host';
import { originLabel } from './lib/serverOrigin';
import { BackendError, CHAT_PATH, type ArtifactDTO, type UserDTO, type AuthResponse, type WorkspaceDTO } from '@flow/shared';
import { backgroundSync } from './lib/backgroundSync';
import { backendFor } from './lib/backend';
import {
  activeRuntime,
  connectionManager,
  type ApiError,
  type ConnectionRuntime,
} from './lib/connectionRuntime';
import { clearJoinToken, parseJoinPath, readJoinToken, stashJoinToken } from './lib/joinLink';
import { createThreadMemory } from './lib/threadMemory';
import {
  backTarget,
  canGoBack,
  canGoForward,
  emptyNavHistory,
  forgetNav,
  forwardTarget,
  pushNav,
  stepNav,
  type NavHistory,
} from './lib/navHistory';
import { ACTIVITY_VIEW_ID, AuthContext, ConnectionContext, SelectionContext, ACTIVE_WS } from './state';
import AuthScreen from './components/AuthScreen';
import JoinScreen from './components/JoinScreen';
import NativeSignIn from './components/NativeSignIn';
import { openHome, opensInHome } from './lib/openHome';
import WorkspaceChooser from './components/WorkspaceChooser';
import Main from './components/Main';
import ChatSuiteBar from './components/ChatSuiteBar';
import ChatIntents from './components/ChatIntents';
import ChatAddress from './components/ChatAddress';
import { parseChatPath } from './lib/chatPath';
import { readChatIntent, withoutChatIntent, type ChatIntent } from './lib/chatIntents';
import { useChatFavicon } from './lib/favicon';

// Names, not keys. Every one of these is per connection+identity: the runtime
// turns a name into the storage key its session owns, and the connection the
// pre-multi-server browser was already using resolves them to exactly the
// `flow.*` keys it already has (see lib/connections.ts).
// The active workspace's key (state.tsx), which Home and the other apps read too.
export const PENDING_INVITE = 'pendingInvite';
/** sessionStorage: the path to go to once signed in (?next=, consumed in SessionApp). */
export const NEXT_AFTER_SIGN_IN = 'flow.nextAfterSignIn';

/** Pull ?signup= / ?reset= / ?signin= / ?setup= (emailed links), ?native= (the native
 * Google handoff, phase16 §9) and ?register (the marketing site's Sign up
 * button) off the URL before rendering. */
function consumeEmailLinkParams(runtime: ConnectionRuntime): {
  signupToken: string | null;
  resetToken: string | null;
  signinToken: string | null;
  setupToken: string | null;
  nativeHandoff: boolean;
  register: boolean;
} {
  // /invite/<token> (emailed invite link): stash in localStorage so it
  // survives the full register→confirm-email→sign-in round trip, then accept
  // automatically once a user is signed in (effect in App).
  const invite = location.pathname.match(/^\/invite\/([A-Za-z0-9_-]+)$/);
  if (invite) {
    runtime.write(PENDING_INVITE, invite[1]!);
    // Shown as the Create an account page while signed out (docs/specs/onboarding.md §1); signed in, the invite is
    // accepted at once and the page goes to Home.
    history.replaceState(null, '', '/signup');
  }
  // /join/<workspace-slug>/<token> (issue #85): the persistent join link. Same
  // stash trick as the emailed invite — it has to survive the sign-in round
  // trip — but the token drives a real join page rather than being redeemed
  // in the background. The slug is decoration for the human reading the URL;
  // the token is what the server matches on.
  const joinToken = parseJoinPath(location.pathname);
  if (joinToken) {
    stashJoinToken(joinToken, Date.now(), runtime.key('pendingJoinLink'));
    history.replaceState(null, '', '/signup');
  }
  const params = new URLSearchParams(location.search);
  // ?next=<path>: where to go once signed in — the Workspace app (/docs/...) and the ChatGPT plugin's
  // OAuth pages (/oauth/resume) send a visitor to this sign-in and back. Only a path on this origin is kept.
  const next = params.get('next');
  if (next && /^\/(?!\/)/.test(next)) {
    sessionStorage.setItem(NEXT_AFTER_SIGN_IN, next);
    params.delete('next');
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
  }
  const signupToken = params.get('signup');
  const resetToken = params.get('reset');
  const signinToken = params.get('signin');
  // An admin-created member's setup link (Admin › Members › Create member): set your password.
  const setupToken = params.get('setup');
  // Kept in the URL, unlike the one-shot tokens: a reload of the handoff page
  // should still be the handoff page, not the ordinary app.
  const nativeHandoff = params.get('native') === 'google';
  // /signup is the Create an account page (docs/specs/onboarding.md §1); ?register is its older address.
  const register = params.has('register') || location.pathname === '/signup';
  if (signupToken || resetToken || signinToken || setupToken || register) {
    history.replaceState(null, '', location.pathname);
  }
  return { signupToken, resetToken, signinToken, setupToken, nativeHandoff, register };
}

/** Pull ?open= / ?share= off the URL (lib/chatIntents.ts): what another page of the suite asks Chat for — the suite
 * bars' pages (the organization menu's Add, Organization settings and Invite people, the notifications, My profile),
 * an object's address, or its Share dialog. Read once; applied once signed in. */
function consumeChatIntent(): ChatIntent | null {
  const params = new URLSearchParams(location.search);
  if (!['open', 'share', 'text'].some((k) => params.has(k))) return null;
  const intent = readChatIntent(location.search);
  history.replaceState(null, '', `${location.pathname}${withoutChatIntent(location.search)}${location.hash}`);
  return intent;
}

export default function App() {
  const [callback] = useState(consumeHandoffCallback);
  const manager = connectionManager();
  const [runtime, selectRuntime] = useState(() => {
    const params = new URLSearchParams(location.search);
    const ownsAuthLink = ['handoff', 'native', 'signup', 'reset', 'signin', 'setup'].some(key => params.has(key)) ||
      /^\/(invite|join)\//.test(location.pathname);
    // Auth and invite links are issued by the page's origin, regardless of
    // which remote workspace this browser tab previously selected.
    if (ownsAuthLink) {
      const issuing = manager.add(location.origin);
      manager.setActive(issuing.connectionId);
      return issuing;
    }
    return activeRuntime();
  });
  const [showConnections, setShowConnections] = useState(false);
  const [epoch, reset] = useState(0);
  // Foreground a workspace on any connection — from Workspaces & servers, or
  // from the sidebar menu and chooser through `openWorkspace()`.
  const openOn = useCallback((connectionId: string, workspaceId: string) => {
    manager.setActive(connectionId);
    const target = manager.active();
    target.write(ACTIVE_WS, workspaceId);
    selectRuntime(target);
    reset(n => n + 1);
  }, [manager]);
  const [clients] = useState(() => new Map<string, QueryClient>());
  const [clientOwners] = useState(() => new Map<string, string>());
  // Every *other* connected server keeps syncing while this tab runs — a
  // socket and its unread numbers, nothing more (see lib/backgroundSync.ts).
  // The connection on screen is excluded: `Main` already owns a full session
  // for it, and a second socket would double every event it handles.
  const sync = backgroundSync();
  useEffect(() => {
    sync.start();
    return () => sync.stop();
  }, [sync]);
  // Desktop shell only (a browser host reports no links): route `flow://`
  // links, and name the window the way the macOS app does when a profile is
  // set, so two QA fixtures side by side can be told apart.
  useEffect(() => {
    installDeepLinks();
    const host = getHost();
    if (!host.isDesktop) return;
    host.window.setTitle(host.profile ? `Flow — ${host.profile} @ ${originLabel(runtime.origin)}` : 'Flow');
  }, [runtime.origin]);
  useEffect(() => {
    sync.setForeground(runtime.connectionId);
  }, [sync, runtime.connectionId]);

  useEffect(() => {
    const show = () => setShowConnections(true);
    const reload = (event: Event) => {
      const id = (event as CustomEvent<string>).detail || runtime.connectionId;
      clients.get(id)?.clear();
      clients.delete(id);
      if (id !== runtime.connectionId) return;
      selectRuntime(manager.active());
      reset(n => n + 1);
      sync.reconcile();
    };
    const storageChanged = (event: StorageEvent) => {
      if (event.key !== REGISTRY_KEY && event.key !== null) return;
      const invalidated = manager.reloadFromStorage();
      for (const id of invalidated) {
        clients.get(id)?.clear();
        clients.delete(id);
      }
      if (invalidated.includes(runtime.connectionId)) {
        selectRuntime(manager.active());
        reset(n => n + 1);
      }
      // Another tab signed a connection in or out; bring our background set in
      // line with what the registry now says.
      sync.reconcile();
    };
    const open = (event: Event) => {
      const { connectionId, workspaceId } = (event as CustomEvent<{ connectionId: string; workspaceId: string }>).detail;
      openOn(connectionId, workspaceId);
    };
    window.addEventListener('storage', storageChanged);
    window.addEventListener('flow:connections', show);
    window.addEventListener('flow:registry', reload);
    window.addEventListener(OPEN_WORKSPACE_EVENT, open);
    return () => {
      window.removeEventListener('storage', storageChanged);
      window.removeEventListener('flow:connections', show);
      window.removeEventListener('flow:registry', reload);
      window.removeEventListener(OPEN_WORKSPACE_EVENT, open);
    };
  }, [manager, runtime, clients, sync, openOn]);
  const owner = runtime.key('queryCache');
  if (clientOwners.get(runtime.connectionId) !== owner || runtime.isDisposed) {
    clients.get(runtime.connectionId)?.clear();
    clients.delete(runtime.connectionId);
    clientOwners.set(runtime.connectionId, owner);
  }
  let client = clients.get(runtime.connectionId);
  if (!client) {
    client = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5000, refetchOnWindowFocus: false } } });
    clients.set(runtime.connectionId, client);
  }
  if (callback) return <p>Returning sign-in to the requesting window…</p>;
  return <>
    <ConnectionContext.Provider value={runtime}>
      <QueryClientProvider client={client}>
        <SessionApp key={`${runtime.connectionId}:${epoch}`} runtime={runtime} />
      </QueryClientProvider>
    </ConnectionContext.Provider>
    {/* The dialog still belongs to the root; only the way in moved (#565).
        Every entry point — the sidebar's workspace menu, the sign-in screen,
        the workspace chooser — raises it through `openServerConnections()`,
        which is the `flow:connections` event the effect above listens for. */}
    {showConnections && <ServerConnections onClose={() => setShowConnections(false)} onSelect={openOn} />}
  </>;
}

function SessionApp({ runtime }: { runtime: ConnectionRuntime }) {
  const [handoff] = useState(pendingHandoff);
  const qc = useQueryClient();
  // The connection this window is pointed at. One today (the migrated default);
  // the manager is what phase 3's switcher will drive.
  const [user, setUser] = useState<UserDTO | null>(null);
  // The tab shows Chat's icon once someone is signed in; the sign-in screen keeps the suite mark (lib/favicon.ts).
  useChatFavicon(user !== null);
  // Sent here to sign in by another part of the suite (?next=, kept above): back there once signed in. The
  // session is set as the cookie first (a session from before the cookie existed has none), as the Workspace
  // app's pages carry the cookie alone.
  // Set once this is on its way there, so the sign-in page's own landing (below) does not send it to Home instead.
  const leaving = useRef(false);
  useEffect(() => {
    if (!user) return;
    const next = sessionStorage.getItem(NEXT_AFTER_SIGN_IN);
    if (!next) return;
    sessionStorage.removeItem(NEXT_AFTER_SIGN_IN);
    leaving.current = true;
    void runtime.api('POST', '/v1/auth/session-cookie').catch(() => {}).then(() => location.assign(next));
  }, [user, runtime]);
  const [booting, setBooting] = useState(true);
  const [offline, setOffline] = useState(false);
  const [{ signupToken, resetToken, signinToken, setupToken, nativeHandoff, register }] = useState(() =>
    consumeEmailLinkParams(runtime),
  );
  // Signed out, the sign-in screen goes by its own address (docs/specs/onboarding.md §1): /login, or /signup for a new
  // account. An app page opened signed out (/chat, /chat/<org>/<channel>) is kept as where to go back to; /login itself goes on to Home (which
  // sends a person with no workspace to setup). Not while an invite or join link is being carried through sign-in.
  useEffect(() => {
    if (booting) return;
    const path = location.pathname;
    // Already signed in on the sign-in page, with no link to redeem: on to where it was going.
    const carrying = !!runtime.read(PENDING_INVITE) || !!readJoinToken(Date.now(), runtime.key('pendingJoinLink'));
    if (user) {
      if (leaving.current) return;
      if ((path === '/login' || path === '/signup') && !carrying && !signinToken && !resetToken && !setupToken && !signupToken) {
        const next = sessionStorage.getItem(NEXT_AFTER_SIGN_IN) ?? (opensInHome() ? '/home/' : CHAT_PATH);
        sessionStorage.removeItem(NEXT_AFTER_SIGN_IN);
        void runtime.api('POST', '/v1/auth/session-cookie').catch(() => {}).then(() => location.assign(next));
      }
      return;
    }
    if (carrying) return;
    if (path === '/login' || path === '/signup') {
      if (!sessionStorage.getItem(NEXT_AFTER_SIGN_IN)) sessionStorage.setItem(NEXT_AFTER_SIGN_IN, opensInHome() ? '/home/' : CHAT_PATH);
      return;
    }
    if (!/^\/(chat(\/.*)?)?$/.test(path) || location.search) return;
    if (!sessionStorage.getItem(NEXT_AFTER_SIGN_IN)) sessionStorage.setItem(NEXT_AFTER_SIGN_IN, path === '/' ? (opensInHome() ? '/home/' : CHAT_PATH) : path);
    history.replaceState(null, '', '/login');
  }, [user, booting, runtime, signinToken, resetToken, setupToken, signupToken]);
  const [setupOpen, setSetupOpen] = useState(true);
  // A sign-in or reset link opened in a browser signed in as someone else: see below.
  const [linkOpen, setLinkOpen] = useState(true);
  const [intent] = useState(consumeChatIntent);
  // `/chat/<org-slug>/<channel>` (lib/chatPath.ts), read once; an object's address (?open=) wins over it.
  const [pathTarget] = useState(() => (intent && intent.kind !== 'page' ? null : parseChatPath(location.pathname)));
  const page = intent?.kind === 'page' ? intent.page : null;
  // The Activity count Main keeps live, for the suite bar's Chat tab (null while Main is not mounted).
  const [activityUnread, setActivityUnread] = useState<number | null>(null);
  // Active workspace survives reloads/restarts (phase 3.5 fixes), per session.
  const [workspaceId, setWorkspaceId] = useState<string | null>(
    () => runtime.read(ACTIVE_WS),
  );
  // Replacing this connection's bearer bumps its auth generation, so a 401
  // from a request that went out under the previous one is ignored rather than
  // invalidating the session that replaced it.
  const replaceToken = useCallback(
    (token: string | null) => {
      connectionManager().noteTokenReplaced(runtime.connectionId, runtime.setToken(token));
    },
    [runtime],
  );

  // Transient one-line banner (currently only the Google domain auto-join).
  const [notice, setNotice] = useState<string | null>(null);
  // A workspace joined at sign-in opens in Home (lib/openHome.ts): while the page goes, this says so instead of Chat.
  const [openingHome, setOpeningHome] = useState<string | null>(null);
  /** Opens Home on a workspace just joined, with `message` shown there; false (nothing done) where it stays in Chat:
   * the desktop app, or a sign-in on its way back to another page (?next=). */
  const joinedToHome = useCallback((ws: WorkspaceDTO, message: string): boolean => {
    if (sessionStorage.getItem(NEXT_AFTER_SIGN_IN)) return false;
    if (!openHome(runtime, ws.id, message)) return false;
    setOpeningHome(ws.name);
    return true;
  }, [runtime]);
  const readNavigation = (id: string | null) => {
    if (!id) return null;
    try { return JSON.parse(runtime.read(`navigation:${id}`) ?? 'null') as {
      channelId?: string; artifactId?: string; threadRootId?: string;
    } | null; } catch { return null; }
  };
  const [initialNavigation] = useState(() => readNavigation(workspaceId));
  const [channelId, setChannelId] = useState<string | null>(initialNavigation?.channelId ?? null);
  const [artifactId, setArtifactId] = useState<string | null>(initialNavigation?.artifactId ?? null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [threadRootId, setThreadRootId] = useState<string | null>(initialNavigation?.threadRootId ?? null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);
  // Which thread each channel had open, so switching away and back restores it
  // (issue #89). In state for a stable identity across renders only — it's
  // mutable and never renders anything by itself; `threadRootId` still does.
  const [threadMemory] = useState(createThreadMemory);
  // Browser-style visit history over the main pane (issue #386) — what the
  // header's back/forward buttons walk. Per-session and per-workspace.
  const [nav, setNav] = useState<NavHistory>(emptyNavHistory);

  // A 401 on a *current-generation* request means this connection's session is
  // gone server-side. Recorded against the connection rather than acted on: the
  // single-connection experience is unchanged by this ticket, and phase 3's
  // connection list is what surfaces it.
  useEffect(() => {
    runtime.setUnauthorizedHandler(() => {
      connectionManager().markUnauthorized(runtime.connectionId);
      setUser(null);
      qc.clear();
    });
    return () => runtime.setUnauthorizedHandler(null);
  }, [runtime]);

  // Boot this connection's session: the adopted token is only believed once
  // /v1/me answers, and only then is the identity committed to the registry —
  // which is what decides whether the cached state under this namespace is
  // still ours or has to be discarded and refetched.
  useEffect(() => {
    (async () => {
      if (!runtime.getToken()) {
        setBooting(false);
        return;
      }
      try {
        // Whichever provider this connection speaks, its backend answers "who
        // am I" (#545).
        const me = await backendFor(runtime).me();
        connectionManager().bindIdentity(runtime.connectionId, me.id);
        setUser(me);
        runtime.write("cachedUser", JSON.stringify(me));
      } catch (err) {
        // Only a *rejected* token is dropped. An unreachable server leaves the
        // session alone: an upgraded client that boots offline must not lose it.
        if ((err as ApiError).status === 401 || (err instanceof BackendError && err.code === 'unauthorized')) {
          replaceToken(null);
          connectionManager().markSignedOut(runtime.connectionId);
        } else {
          setOffline(true);
          const session = connectionManager().state.sessions.find(s => s.connectionId === runtime.connectionId);
          if (session?.status === 'authenticated') {
            try {
              const cached = JSON.parse(runtime.read('cachedUser') ?? 'null') as UserDTO | null;
              if (cached?.id === session.userId) setUser(cached);
            } catch { /* No validated cached identity. */ }
          }
        }
      } finally {
        setBooting(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime]);

  // Warm the blob cache with our own avatar so the first message we send
  // this session doesn't flash the placeholder while it loads.
  useEffect(() => {
    if (user?.avatarUrl) void runtime.blobUrl(user.avatarUrl).catch(() => {});
  }, [runtime, user?.avatarUrl]);

  const [inviteNonce, bumpInvite] = useState(0);
  // Accept a stashed emailed invite as soon as we have a signed-in user
  // (fresh registration or existing account alike), then land in that
  // workspace. Any failure (expired/used/bad token) burns the stash — the
  // invite modal's link remains the manual fallback.
  useEffect(() => {
    if (!user) return;
    const token = runtime.read(PENDING_INVITE);
    if (!token) return;
    void (async () => {
      try {
        const ws = await runtime.api<WorkspaceDTO>('POST', '/v1/invites/accept', { token });
        if (joinedToHome(ws, `You've joined ${ws.name}.`)) return;
        runtime.write(ACTIVE_WS, ws.id);
        setWorkspaceId(ws.id);
        await qc.invalidateQueries({ queryKey: ['workspaces'] });
      } catch (err) {
        console.warn(`invite accept failed: ${(err as Error).message}`);
      } finally {
        runtime.write(PENDING_INVITE, null);
      }
    })();
  }, [runtime, user, qc, inviteNonce, joinedToHome]);


  // A stashed join link (issue #85) takes over the whole screen until it's
  // resolved — see JoinScreen. Read once at boot so the token is picked up
  // both on the first visit and on the way back from a confirmation email.
  const [pendingJoin, setPendingJoin] = useState<string | null>(() =>
    readJoinToken(Date.now(), runtime.key('pendingJoinLink')),
  );
  const resolveJoin = useCallback(() => {
    clearJoinToken(runtime.key('pendingJoinLink'));
    setPendingJoin(null);
  }, [runtime]);

  // Google sign-in can enroll the user into workspaces that opened their doors
  // to their email domain (phase16 §4). Land them in one instead of the empty
  // create-workspace screen, and say what happened — nobody expects to arrive
  // already a member. A pending invite still wins: its effect runs after this.
  const signIn = useCallback((resp: AuthResponse & { autoJoined?: WorkspaceDTO[] }) => {
    // The server issued this session, so the identity is verified: commit it.
    // A different user on this connection rotates the namespace, so the
    // previous one's cached state is dropped rather than inherited.
    if (runtime.userId !== resp.user.id) {
      qc.clear();
      setWorkspaceId(null);
      setChannelId(null);
      setArtifactId(null);
      setThreadRootId(null);
      setFilesOpen(false);
      setDocsOpen(false);
      setEditingMessageId(null);
      setFocusMessageId(null);
      setNav(emptyNavHistory);
      threadMemory.clear();
    }
    connectionManager().bindIdentity(runtime.connectionId, resp.user.id);
    replaceToken(resp.token);
    setUser(resp.user);
    runtime.write("cachedUser", JSON.stringify(resp.user));
    setOffline(false);
    const joined = resp.autoJoined ?? [];
    if (joined.length > 0) {
      const first = joined[0]!;
      const message = joined.length === 1
        ? `You've joined ${first.name} — everyone on your email domain is welcome there.`
        : `You've joined ${joined.length} workspaces on your email domain.`;
      if (joinedToHome(first, message)) return;
      runtime.write(ACTIVE_WS, first.id);
      setWorkspaceId(first.id);
      setNotice(message);
    }
  }, [replaceToken, runtime, qc, threadMemory, joinedToHome]);

  // A `flow://` link nobody was waiting for (see lib/deepLinks.ts): an invite
  // to accept, or a sign-in code minted on the web. The rules follow the
  // macOS app's `handleDeepLink`: a code signs in this connection only when
  // it is the sole Flow server, because the link does not say which server
  // minted it; an invite is stashed and accepted by the effect above once a
  // user is signed in.
  useEffect(() => {
    const onLink = (event: Event) => {
      const link = (event as CustomEvent<DeepLink>).detail;
      if (link.kind === 'invite') {
        runtime.write(PENDING_INVITE, link.token);
        bumpInvite(n => n + 1);
        return;
      }
      if (link.kind !== 'signin-code') return;
      const flowServers = connectionManager().connections.filter(c => c.provider === 'flow');
      if (flowServers.length !== 1) {
        setNotice('This sign-in link does not say which server it is for. Sign in from Workspaces & servers instead.');
        return;
      }
      void runtime.api<AuthResponse>('POST', '/v1/auth/app-link/exchange', { code: link.code })
        .then(signIn, (err: Error) => setNotice(`Sign-in link failed: ${err.message}`));
    };
    window.addEventListener('flow:deeplink', onLink);
    return () => window.removeEventListener('flow:deeplink', onLink);
  }, [runtime, signIn]);

  // Where this connection+identity is parked, so a NavigationTarget survives
  // restart per session rather than as one global "last channel".
  useEffect(() => {
    if (!user || !workspaceId) return;
    runtime.write(`navigation:${workspaceId}`, JSON.stringify({ channelId, artifactId, threadRootId }));
    connectionManager().rememberNavigation({
      connectionId: runtime.connectionId,
      userId: user.id,
      workspaceId,
      ...(channelId ? { channelId } : {}),
      ...(threadRootId ? { threadRootId } : {}),
      ...(artifactId ? { artifactId } : {}),
    });
  }, [runtime, user, workspaceId, channelId, threadRootId, artifactId]);

  // ?open=<page> from another app's suite bar (consumeChatIntent): the views it names, once signed in. The bar opens its
  // own dialogs (invite, profile); an object's address is ChatIntents'.
  const intentApplied = useRef(false);
  useEffect(() => {
    if (!user || !page || intentApplied.current) return;
    intentApplied.current = true;
    if (page === 'chooser') {
      setWorkspaceId(null);
      runtime.write(ACTIVE_WS, null);
    } else if (page === 'activity' && workspaceId) {
      setChannelId(ACTIVITY_VIEW_ID);
    }
  }, [user, page, workspaceId, runtime]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(t);
  }, [notice]);

  // Sign out of *this* connection only: its bearer, its caches and object URLs,
  // its query cache, its stored selection. Any other connection's runtime is
  // untouched, and a late response on this one cannot recreate what went.
  const signOut = useCallback(() => {
    void backendFor(runtime).signOut().catch(() => {});
    connectionManager().signOut(runtime.connectionId);
    qc.clear();
    setUser(null);
    window.dispatchEvent(new Event('flow:registry'));
  }, [qc, runtime]);

  // Switch the main pane to a view, with all the usual channel-switch
  // side-effects (park/restore the open thread, close the side panel, drop the
  // edit and scroll targets) but WITHOUT recording a visit. `selectChannel`
  // records; back/forward replay, so they must not.
  const showChannel = (id: string | null) => {
    // Deselecting entirely only happens when the active channel goes away
    // (left or archived) — there's nothing to come back to, so drop its thread
    // instead of parking it.
    threadMemory.remember(channelId, id === null ? null : threadRootId);
    setChannelId(id);
    setArtifactId(null);
    // Files are per-channel: the tab doesn't follow you to the next one.
    setFilesOpen(false);
    setThreadRootId(threadMemory.recall(id));
    setEditingMessageId(null);
    setFocusMessageId(null);
  };

  const step = (delta: -1 | 1) => {
    const target = delta === -1 ? backTarget(nav) : forwardTarget(nav);
    if (!target) return;
    setNav((h) => stepNav(h, delta));
    showChannel(target);
  };

  if (booting) {
    return <div className="flex h-full items-center justify-center text-faint">Loading…</div>;
  }

  if (handoff && user) {
    return <div className="mx-auto max-w-md p-8">
      <h1 className="text-lg font-semibold">Continue sign-in</h1>
      <p className="my-3">Use {user.email} on {new URL(runtime.origin).host} to sign in to {handoff.clientOrigin ?? 'the Flow app'}?</p>
      <button onClick={() => void runtime.api<{ callbackUrl: string }>('POST', '/v1/auth/handoff/approve', handoff).then(result => {
        sessionStorage.removeItem('flow.pendingHandoff');
        location.assign(result.callbackUrl);
      }).catch(error => setNotice(error.message))}>Continue</button>
      {notice && <p role="alert">{notice}</p>}
    </div>;
  }

  // The native apps' Google button lands here (phase16 §9): sign in, mint a
  // one-time code, bounce back to flow://signin. Deliberately checked before
  // the signed-in branch — arriving with a live web session offers that
  // account for the handoff rather than dropping into the workspace.
  if (nativeHandoff) {
    return <NativeSignIn user={user} />;
  }

  if (openingHome !== null) {
    return (
      <div className="flex h-full items-center justify-center bg-base text-sm text-muted" data-testid="opening-home">
        {openingHome ? `Opening ${openingHome}…` : 'Opening…'}
      </div>
    );
  }

  // A join link owns the screen until it's joined, declined, or found dead —
  // signed out it wraps the auth card so that names the workspace too.
  if (pendingJoin) {
    return (
      <JoinScreen
        token={pendingJoin}
        user={user}
        onSignedIn={signIn}
        signupToken={signupToken}
        resetToken={resetToken}
        signinToken={signinToken}
        onJoined={(ws, alreadyMember) => {
          const message = alreadyMember ? `You're already in ${ws.name}.` : `You've joined ${ws.name}.`;
          resolveJoin();
          if (joinedToHome(ws, message)) return;
          runtime.write(ACTIVE_WS, ws.id);
          setWorkspaceId(ws.id);
          setNotice(message);
        }}
        onDismiss={resolveJoin}
      />
    );
  }

  // A setup link owns the screen even over a live session (it may be someone else's browser): using it signs in as the
  // member it was made for.
  if (setupToken && setupOpen) {
    return (
      <AuthScreen
        onSignedIn={(r) => {
          setSetupOpen(false);
          signIn(r);
        }}
        setupToken={setupToken}
        onSetupDismissed={() => setSetupOpen(false)}
      />
    );
  }

  // A sign-in or password-reset link names one person: like a setup link, it owns the screen even over a live session,
  // and using it signs in as them (signIn drops the other user's state). The person signed in now can stay instead.
  if (user && linkOpen && (signinToken || resetToken)) {
    return (
      <div className="flex h-full flex-col" data-testid="auth-link-over-session">
        <AuthScreen
          onSignedIn={(r) => {
            setLinkOpen(false);
            signIn(r);
          }}
          signinToken={signinToken}
          resetToken={resetToken}
        />
        <button type="button" className="mx-auto mb-6 text-sm text-muted hover:text-ink" onClick={() => setLinkOpen(false)} data-testid="auth-link-stay">
          Stay signed in as {user.displayName}
        </button>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onSignedIn={signIn}
        signupToken={signupToken}
        resetToken={resetToken}
        signinToken={signinToken}
        startOnRegister={register}
      />
    );
  }

  return (
    <ConnectionContext.Provider value={runtime}>
    <AuthContext.Provider value={{ user, setUser, signOut }}>
      {offline && <div role="status" className="fixed top-0 left-0 right-0 z-40 bg-amber-100 p-2 text-center text-sm">{new URL(runtime.origin).host} · Offline — showing cached workspace</div>}
      <SelectionContext.Provider
        value={{
          workspaceId,
          channelId,
          artifactId,
          filesOpen,
          docsOpen,
          threadRootId,
          editingMessageId,
          focusMessageId,
          canGoBack: canGoBack(nav),
          canGoForward: canGoForward(nav),
          goBack: () => step(-1),
          goForward: () => step(1),
          selectWorkspace: (id) => {
            setWorkspaceId(id);
            runtime.write(ACTIVE_WS, id);
            threadMemory.clear();
            // The other workspace's channels aren't reachable from here.
            setNav(emptyNavHistory);
            const saved = readNavigation(id);
            setChannelId(saved?.channelId ?? null);
            setArtifactId(saved?.artifactId ?? null);
            setFilesOpen(false);
            setDocsOpen(false);
            setThreadRootId(saved?.threadRootId ?? null);
            setEditingMessageId(null);
            setFocusMessageId(null);
          },
          // Switching channels parks the open thread rather than closing it: the
          // channel we're leaving remembers it, and the one we're entering gets
          // whatever it had open (issue #89).
          selectChannel: (id) => {
            showChannel(id);
            // A deselection means the channel is gone (left or archived), so it
            // leaves the history too rather than becoming a dead back target.
            if (id) setNav((h) => pushNav(h, id));
            else if (channelId) setNav((h) => forgetNav(h, channelId));
          },
          // Open/activate an artifact tab in the side panel. The thread tab (if
          // any) stays open — they're tabs in the same panel (phase 13).
          selectArtifact: (id) => {
            setArtifactId(id);
            if (id) {
              setFilesOpen(false);
              setDocsOpen(false);
            }
            setEditingMessageId(null);
            setFocusMessageId(null);
            // select the artifact's channel so the conversation shows behind it
            if (id) {
              const cached = qc.getQueryData<{ artifacts: ArtifactDTO[] }>(['artifacts', workspaceId]);
              const a = cached?.artifacts.find((x) => x.id === id);
              // Changing channel this way still swaps the thread tab, or the
              // panel would show one channel's thread over another's messages.
              if (a && a.channelId !== channelId) {
                threadMemory.remember(channelId, threadRootId);
                setChannelId(a.channelId);
                setThreadRootId(threadMemory.recall(a.channelId));
                setNav((h) => pushNav(h, a.channelId));
              }
            }
          },
          // Channel + artifact in one action (#394). Same park-and-restore as an
          // ordinary channel switch; the artifact id is given rather than looked
          // up, because an app opened from the Apps section can live in a channel
          // that only just became visible to this client.
          openArtifactIn: (chanId, id) => {
            if (chanId !== channelId) {
              threadMemory.remember(channelId, threadRootId);
              setChannelId(chanId);
              setThreadRootId(threadMemory.recall(chanId));
            }
            setArtifactId(id);
            setFilesOpen(false);
            setDocsOpen(false);
            setEditingMessageId(null);
            setFocusMessageId(null);
          },
          // Open a thread and make its tab the visible one (artifacts stay as tabs).
          openThread: (id) => {
            setThreadRootId(id);
            threadMemory.remember(channelId, id);
            if (id) {
              setArtifactId(null);
              setFilesOpen(false);
              setDocsOpen(false);
            }
          },
          // The Files tab (#347) takes the panel the way an artifact tab does.
          openFiles: (open) => {
            setFilesOpen(open);
            if (open) {
              setArtifactId(null);
              setDocsOpen(false);
            }
          },
          // The Docs tab takes the panel the same way, and stays open across channels.
          openDocs: (open) => {
            setDocsOpen(open);
            if (open) {
              setArtifactId(null);
              setFilesOpen(false);
            }
          },
          // Switch the side panel to the Thread tab (thread stays open).
          showThread: () => {
            setArtifactId(null);
            setFilesOpen(false);
            setDocsOpen(false);
          },
          // Close the whole side panel.
          closeSidePanel: () => {
            setThreadRootId(null);
            threadMemory.remember(channelId, null);
            setArtifactId(null);
            setFilesOpen(false);
            setDocsOpen(false);
          },
          setEditingMessage: setEditingMessageId,
          jumpToMessage: (toChannelId, messageId, toThreadRootId) => {
            threadMemory.remember(channelId, threadRootId);
            setArtifactId(null);
            setFilesOpen(false);
            setDocsOpen(false);
            setChannelId(toChannelId);
            // An explicit jump decides what's open in the target channel — a
            // top-level target closes whatever thread it had parked.
            setThreadRootId(toThreadRootId ?? null);
            threadMemory.remember(toChannelId, toThreadRootId ?? null);
            setEditingMessageId(null);
            setFocusMessageId(messageId);
            setNav((h) => pushNav(h, toChannelId));
          },
          clearFocusMessage: () => setFocusMessageId(null),
        }}
      >
        {notice && (
          <div
            data-testid="app-notice"
            className="fixed inset-x-0 top-3 z-50 mx-auto w-fit max-w-[calc(100vw-2rem)] rounded-full bg-accent px-4 py-2 text-center text-sm font-semibold text-white shadow-lg"
            onClick={() => setNotice(null)}
          >
            {notice}
          </div>
        )}
        {/* The suite bar above whichever is showing (packages/suite-bar); Main scrolls under it. */}
        <div className="flex h-full flex-col">
          <ChatSuiteBar activityUnread={workspaceId ? activityUnread : null} intent={page} />
          <ChatAddress target={pathTarget} onNotice={setNotice} />
          {workspaceId && <ChatIntents intent={intent?.kind === 'page' ? null : intent} onNotice={setNotice} />}
          <div className="relative min-h-0 flex-1">
            {workspaceId ? <Main onActivityUnread={setActivityUnread} /> : <WorkspaceChooser />}
          </div>
        </div>
      </SelectionContext.Provider>
    </AuthContext.Provider>
    </ConnectionContext.Provider>
  );
}
