import { useState } from "react";
import { groupLabels, groupOrder, initialEntries, manual, month, synced, typing } from "./data";
import type { Entry } from "./data";
import { Extras, FakeIosKeyboard, FlowHeader, RecordBar, RowText, SyncedRows } from "./shared";

/** Idea A: one scrolling list of large fields, using the phone's own number keyboard. */
export function FlowA({
  onClose,
  fakeKeyboard,
}: {
  readonly onClose: () => void;
  readonly fakeKeyboard: boolean;
}) {
  const [entries, setEntries] = useState(initialEntries);
  const [focused, setFocused] = useState<string | null>(null);
  const update = (id: string, change: Partial<Entry>) =>
    setEntries((current) => ({ ...current, [id]: { ...current[id]!, ...change } }));
  const done = manual.filter((account) => entries[account.id]?.done).length;
  const keyboard = fakeKeyboard && focused !== null;
  return (
    <div className="p-flow" data-keyboard={keyboard}>
      <FlowHeader
        title="Update balances"
        subtitle={`${month} · replaces your 3 Dec snapshot`}
        onClose={onClose}
        progress={done / manual.length}
        right={
          <span className="p-count">
            {done}/{manual.length}
          </span>
        }
      />
      {groupOrder.map((group) => {
        const accounts = manual.filter((account) => account.group === group);
        if (!accounts.length) return null;
        return (
          <section className="p-group" key={group}>
            <h2>
              <span>{groupLabels[group]}</span>
            </h2>
            <div className="p-card">
              {accounts.map((account) => {
                const entry = entries[account.id]!;
                return (
                  <div
                    className="p-row p-row-edit"
                    key={account.id}
                    data-focused={focused === account.id}
                  >
                    <RowText account={account} entries={entries} />
                    <span className="p-field" data-negative={entry.negative}>
                      <button
                        type="button"
                        className="p-sign"
                        aria-label={`Make ${account.name} ${entry.negative ? "positive" : "negative"}`}
                        aria-pressed={entry.negative}
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => update(account.id, { negative: !entry.negative })}
                      >
                        +/−
                      </button>
                      <span className="p-field-cur">{entry.negative ? "−£" : "£"}</span>
                      <span className="p-autosize">
                        <span aria-hidden>
                          {focused === account.id ? entry.text : typing(entry.text)}
                        </span>
                        <input
                          aria-label={`${account.name} balance`}
                          inputMode="decimal"
                          enterKeyHint="next"
                          autoComplete="off"
                          value={focused === account.id ? entry.text : typing(entry.text)}
                          onFocus={(event) => {
                            setFocused(account.id);
                            const input = event.currentTarget;
                            requestAnimationFrame(() => input.select());
                            if (fakeKeyboard)
                              input.closest(".p-row")?.scrollIntoView({ block: "center" });
                          }}
                          onChange={(event) => {
                            const raw = event.target.value;
                            update(account.id, {
                              text: raw.replace(/[^\d.]/g, ""),
                              ...(raw.includes("-") ? { negative: !entry.negative } : {}),
                            });
                          }}
                          onBlur={() => {
                            setFocused(null);
                            update(account.id, { done: true });
                          }}
                        />
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      <SyncedRows accounts={synced} />
      <Extras />
      {keyboard ? (
        <FakeIosKeyboard />
      ) : (
        <RecordBar entries={entries} pending={manual.length - done} onRecord={onClose} />
      )}
    </div>
  );
}
