// "Finish setup later" (docs/specs/onboarding.md §5): a person can leave setup for Home before it is done. Home then
// stops sending them back to it and shows a "Continue setup" note instead. Setup stays pending on the server, so the
// choice is kept in this browser only, per organization; finishing setup clears it.

const KEY = 'flow.home.setupLater';

function read(storage: Storage): string[] {
  try {
    const list = JSON.parse(storage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function write(storage: Storage, list: string[]) {
  try {
    if (list.length) storage.setItem(KEY, JSON.stringify(list));
    else storage.removeItem(KEY);
  } catch {
    // Storage full or blocked: Home sends the person back to setup, as before.
  }
}

/** Remember that this person put off setup in `org`. */
export function putOffSetup(org: string, storage: Storage = localStorage) {
  const list = read(storage);
  if (!list.includes(org)) write(storage, [...list, org]);
}

/** Whether this person put off setup in `org` in this browser. */
export function setupPutOff(org: string, storage: Storage = localStorage): boolean {
  return read(storage).includes(org);
}

/** Forget it (setup was finished). */
export function clearPutOff(org: string, storage: Storage = localStorage) {
  write(storage, read(storage).filter((o) => o !== org));
}
