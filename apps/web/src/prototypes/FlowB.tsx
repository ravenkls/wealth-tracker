import { pence } from "@wealth/domain";
import { useEffect, useState } from "react";
import {
  entryValue,
  groupLabels,
  groupOrder,
  initialEntries,
  lastShort,
  manual,
  month,
  pressKey,
  synced,
  typing,
} from "./data";
import type { Entry } from "./data";
import {
  Delta,
  Extras,
  FlowHeader,
  Keypad,
  money,
  PIcon,
  RecordBar,
  RowText,
  Status,
  SyncedRows,
} from "./shared";

/** Idea B: tap an account in the list and a money keypad slides up for it. */
export function FlowB({ onClose }: { readonly onClose: () => void }) {
  const [entries, setEntries] = useState(initialEntries);
  const [active, setActive] = useState<string | null>(null);
  const [fresh, setFresh] = useState(true);
  const update = (id: string, change: Partial<Entry>) =>
    setEntries((current) => ({ ...current, [id]: { ...current[id]!, ...change } }));
  const done = manual.filter((account) => entries[account.id]?.done).length;
  const account = manual.find((item) => item.id === active);
  const entry = account ? entries[account.id]! : null;
  const value = entryValue(entry ?? undefined);
  useEffect(() => {
    if (active)
      document.querySelector(`[data-row="${active}"]`)?.scrollIntoView({ block: "center" });
  }, [active]);
  function open(id: string | null) {
    setActive(id);
    setFresh(true);
  }
  function next() {
    if (!account) return;
    update(account.id, { done: true, text: entry!.text || "0" });
    const index = manual.indexOf(account);
    const rest = [...manual.slice(index + 1), ...manual.slice(0, index)];
    open(rest.find((item) => !entries[item.id]?.done)?.id ?? null);
  }
  const remaining = manual.filter((item) => !entries[item.id]?.done && item.id !== active).length;
  return (
    <div className="p-flow" data-sheet={!!account}>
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
        const accounts = manual.filter((item) => item.group === group);
        if (!accounts.length) return null;
        return (
          <section className="p-group" key={group}>
            <h2>
              <span>{groupLabels[group]}</span>
            </h2>
            <div className="p-card">
              {accounts.map((item) => {
                const itemValue = entryValue(entries[item.id]);
                return (
                  <button
                    type="button"
                    className="p-row"
                    key={item.id}
                    data-row={item.id}
                    data-focused={active === item.id}
                    onClick={() => open(item.id)}
                  >
                    <Status done={!!entries[item.id]?.done} active={active === item.id} />
                    <RowText account={item} entries={entries} />
                    <span
                      className="p-value"
                      data-negative={(itemValue ?? 0) < 0}
                      data-pending={!entries[item.id]?.done && active !== item.id}
                    >
                      {money(itemValue ?? pence(0))}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      <SyncedRows accounts={synced} />
      <Extras />
      {account && entry ? (
        <div className="p-sheet">
          <div className="p-sheet-head">
            <span className="p-rowtext">
              <small>
                {groupLabels[account.group]} · {manual.indexOf(account) + 1} of {manual.length}
              </small>
              <b>{account.name}</b>
            </span>
            <button
              type="button"
              className="p-iconbtn"
              aria-label="Hide keypad"
              onClick={() => open(null)}
            >
              <PIcon name="down" />
            </button>
          </div>
          <div className="p-amount" data-negative={entry.negative} data-fresh={fresh}>
            <span>{entry.negative ? "−£" : "£"}</span>
            <b>{typing(entry.text)}</b>
            <i />
          </div>
          <div className="p-amount-sub">
            <span>
              {lastShort} {money(account.last)}
            </span>
            {value !== null && <Delta value={pence(value - account.last)} />}
          </div>
          {fresh && <p className="p-hint">Type the new balance, or tap Next to keep it</p>}
          <Keypad
            negative={entry.negative}
            nextLabel={remaining ? "Next" : "Done"}
            onSign={() => update(account.id, { negative: !entry.negative })}
            onNext={next}
            onKey={(key) => {
              update(account.id, { text: pressKey(entry.text, key, fresh) });
              setFresh(false);
            }}
          />
        </div>
      ) : (
        <RecordBar entries={entries} pending={manual.length - done} onRecord={onClose} />
      )}
    </div>
  );
}
