import { pence } from "@wealth/domain";
import { useState } from "react";
import {
  entryValue,
  groupLabels,
  initialEntries,
  lastMonth,
  lastShort,
  lastTotal,
  manual,
  month,
  pressKey,
  synced,
  total,
  typing,
} from "./data";
import type { Entry } from "./data";
import { Delta, Extras, Keypad, money, PIcon, RecordBar } from "./shared";

/** Idea C: a guided run through the accounts, one per screen, ending in a review. */
export function FlowC({ onClose }: { readonly onClose: () => void }) {
  const [entries, setEntries] = useState(initialEntries);
  const [step, setStep] = useState(0);
  const [fresh, setFresh] = useState(true);
  const update = (id: string, change: Partial<Entry>) =>
    setEntries((current) => ({ ...current, [id]: { ...current[id]!, ...change } }));
  function go(index: number) {
    setStep(index);
    setFresh(true);
  }
  const account = manual[step];
  const segments = (
    <div className="p-steps" aria-hidden>
      {manual.map((item, index) => (
        <i key={item.id} data-on={index < step} data-now={index === step} />
      ))}
    </div>
  );
  if (!account) {
    const value = total(entries);
    return (
      <div className="p-flow p-review">
        <header className="p-stephead">
          <button
            type="button"
            className="p-iconbtn"
            aria-label="Back"
            onClick={() => go(step - 1)}
          >
            <PIcon name="back" />
          </button>
          {segments}
          <button type="button" className="p-iconbtn" aria-label="Close" onClick={onClose}>
            <PIcon name="close" />
          </button>
        </header>
        <section className="p-hero">
          <small>{month} net worth</small>
          <strong>{money(value)}</strong>
          <p>
            <span className="p-chip p-chip-pos">
              <Delta value={pence(value - lastTotal)} />
            </span>
            since {lastMonth}
          </p>
        </section>
        <section className="p-group">
          <h2>
            <span>Your updates</span>
            <span>Tap to change</span>
          </h2>
          <div className="p-card">
            {manual.map((item, index) => {
              const itemValue = entryValue(entries[item.id]) ?? item.last;
              return (
                <button type="button" className="p-row" key={item.id} onClick={() => go(index)}>
                  <span className="p-rowtext">
                    <b>{item.name}</b>
                    <small>
                      <Delta value={pence(itemValue - item.last)} />
                    </small>
                  </span>
                  <span className="p-value" data-negative={itemValue < 0}>
                    {money(itemValue)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        <Extras />
        <p className="p-footnote">
          {synced.map((item) => item.name).join(" and ")} are fetched automatically when you record.
        </p>
        <RecordBar entries={entries} pending={0} onRecord={onClose} />
      </div>
    );
  }
  const entry = entries[account.id]!;
  const value = entryValue(entry);
  return (
    <div className="p-flow p-step">
      <header className="p-stephead">
        <button
          type="button"
          className="p-iconbtn"
          aria-label={step ? "Back" : "Close"}
          onClick={() => (step ? go(step - 1) : onClose())}
        >
          <PIcon name={step ? "back" : "close"} />
        </button>
        {segments}
        <span className="p-count">
          {step + 1}/{manual.length}
        </span>
      </header>
      <div className="p-stepbody">
        <span className="p-kind" data-group={account.group}>
          {groupLabels[account.group]}
        </span>
        <h1>{account.name}</h1>
        <div className="p-amount p-amount-xl" data-negative={entry.negative} data-fresh={fresh}>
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
        <p className="p-hint" style={{ visibility: fresh ? "visible" : "hidden", marginTop: 14 }}>
          Type the new balance, or tap Next to keep it
        </p>
      </div>
      <div className="p-stepkeys">
        <Keypad
          negative={entry.negative}
          nextLabel={step === manual.length - 1 ? "Review" : "Next"}
          onSign={() => update(account.id, { negative: !entry.negative })}
          onNext={() => {
            update(account.id, { done: true, text: entry.text || "0" });
            go(step + 1);
          }}
          onKey={(key) => {
            update(account.id, { text: pressKey(entry.text, key, fresh) });
            setFresh(false);
          }}
        />
      </div>
    </div>
  );
}
