// The emails sent to a People list (docs/specs/people.md §13): subject, who sent it and when, and how many were sent,
// failed or skipped, kept up to date while one is sending. Owners and admins can stop a send that is still going.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { peopleApi, type Newsletter, type PeopleList } from './api';
import { Dialog } from './PeopleView';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function statusLine(n: Newsletter): string {
  const parts = [`${n.sent} sent`];
  if (n.failed) parts.push(`${n.failed} failed`);
  if (n.skipped) parts.push(`${n.skipped} skipped`);
  if (n.status === 'sending') return `Sending — ${n.sent + n.failed + n.skipped} of ${n.total} done${n.error ? ` · ${n.error}` : ''}`;
  if (n.status === 'cancelled') return `Stopped — ${parts.join(', ')}`;
  return parts.join(', ');
}

export function SentEmails({ list, org, isAdmin, nameOf, onClose }: { list: PeopleList; org: string; isAdmin: boolean; nameOf(a: string): string | undefined; onClose(): void }) {
  const qc = useQueryClient();
  const key = ['people', org, 'newsletters', list.id];
  const sent = useQuery({
    queryKey: key,
    queryFn: () => peopleApi.newsletters(list.id),
    refetchInterval: (q) => ((q.state.data ?? []).some((n) => n.status === 'sending') ? 3000 : false),
  });
  const cancel = useMutation({ mutationFn: peopleApi.cancelNewsletter, onSuccess: () => void qc.invalidateQueries({ queryKey: key }) });
  return (
    <Dialog title={`Emails sent to ${list.name}`} onClose={onClose} wide>
      <div className="text-sm" data-testid="sent-emails">
        {sent.isError && <p className="text-danger">{errorText(sent.error)}</p>}
        {sent.isSuccess && sent.data.length === 0 && <p className="text-muted">No emails sent to this list yet.</p>}
        <ul className="divide-y divide-hairline">
          {(sent.data ?? []).map((n) => (
            <li key={n.id} className="flex items-start gap-3 py-2.5" data-testid="sent-email">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{n.subject}</p>
                <p className="text-xs text-muted">
                  {new Date(n.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                  {n.createdBy ? ` · ${nameOf(n.createdBy) ?? 'a member'}` : ''} · from “{n.fromName}”
                </p>
                <p className={`text-xs ${n.status === 'sending' ? 'text-primary' : n.failed ? 'text-danger' : 'text-muted'}`}>{statusLine(n)}</p>
              </div>
              {isAdmin && n.status === 'sending' && (
                <button className="rounded-md border border-border px-2 py-0.5 text-xs hover:bg-hover" disabled={cancel.isPending} onClick={() => window.confirm('Stop sending? The people not reached yet will not get it.') && cancel.mutate(n.id)}>Stop</button>
              )}
            </li>
          ))}
        </ul>
        {cancel.isError && <p className="text-danger">{errorText(cancel.error)}</p>}
      </div>
    </Dialog>
  );
}
