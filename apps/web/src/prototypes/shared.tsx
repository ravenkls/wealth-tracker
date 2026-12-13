import { formatGbp, pence } from "@wealth/domain";
import type { Pence } from "@wealth/domain";
import type { ReactNode } from "react";
import { entryValue, lastShort, lastTotal, total } from "./data";
import type { Entries, ProtoAccount } from "./data";

const paths = {
  close: "m6 6 12 12 M6 18 18 6",
  back: "M15 5l-7 7 7 7",
  check: "m5 12.5 4.5 4.5L19 7",
  chevron: "m9 5 7 7-7 7",
  down: "m6 9 6 6 6-6",
  up: "m6 15 6-6 6 6",
  plus: "M12 5v14 M5 12h14",
  sign: "M12 3v8 M8 7h8 M8 18h8",
  erase: "M21 5H9l-6 7 6 7h12z M12 9l6 6 M18 9l-6 6",
  next: "M5 12h14 M13 6l6 6-6 6",
  sync: "M20 7v5h-5 M4 17v-5h5 M6 7a7 7 0 0 1 12-1l2 6 M4 12l2 6a7 7 0 0 0 12-1",
  home: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  accounts: "M3 7h18v13H3z M3 7l3-4h12l3 4 M15 12h6v4h-6z",
  budget: "M4 20V10 M10 20V4 M16 20v-8 M22 20H2",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  equal: "M6 9h12 M6 15h12",
  note: "M5 4h14v16H5z M9 9h6 M9 13h6",
  edit: "M4 20h4L19 9l-4-4L4 16z",
};
export function PIcon({
  name,
  size = 20,
  width = 1.8,
}: {
  readonly name: keyof typeof paths;
  readonly size?: number;
  readonly width?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function signed(value: Pence) {
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatGbp(pence(Math.abs(value)))}`;
}
export function money(value: Pence) {
  return formatGbp(value).replace("-", "−");
}

export function Delta({ value, suffix }: { readonly value: Pence; readonly suffix?: string }) {
  return (
    <span className={value > 0 ? "p-pos" : value < 0 ? "p-neg" : "p-muted"}>
      {value === 0 ? "No change" : signed(value)}
      {suffix && value !== 0 ? ` ${suffix}` : ""}
    </span>
  );
}

export function FlowHeader({
  title,
  subtitle,
  onClose,
  progress,
  right,
}: {
  readonly title: string;
  readonly subtitle: string;
  readonly onClose: () => void;
  readonly progress: number;
  readonly right?: ReactNode;
}) {
  return (
    <header className="p-flowhead">
      <div className="p-flowhead-row">
        <button type="button" className="p-iconbtn" aria-label="Close" onClick={onClose}>
          <PIcon name="close" />
        </button>
        <div className="p-flowhead-title">
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <div className="p-flowhead-right">{right}</div>
      </div>
      <div className="p-progress" aria-hidden>
        <i style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
    </header>
  );
}

export function Status({ done, active }: { readonly done: boolean; readonly active?: boolean }) {
  return (
    <span className="p-status" data-done={done} data-active={active} aria-hidden>
      {done && <PIcon name="check" size={13} width={2.6} />}
    </span>
  );
}

export function RowText({
  account,
  entries,
}: {
  readonly account: ProtoAccount;
  readonly entries: Entries;
}) {
  const entry = entries[account.id];
  const value = entryValue(entry);
  const change = value === null ? null : pence(value - account.last);
  return (
    <span className="p-rowtext">
      <b>{account.name}</b>
      <small>
        {entry?.done && change !== null ? (
          <Delta value={change} suffix={`since ${lastShort}`} />
        ) : (
          `${lastShort} ${money(account.last)}`
        )}
      </small>
    </span>
  );
}

export function SyncedRows({ accounts }: { readonly accounts: readonly ProtoAccount[] }) {
  return (
    <section className="p-group">
      <h2>
        <span>Synced automatically</span>
      </h2>
      <div className="p-card">
        {accounts.map((account) => (
          <div className="p-row p-row-static" key={account.id}>
            <span className="p-status p-status-sync" aria-hidden>
              <PIcon name="sync" size={12} width={2.2} />
            </span>
            <span className="p-rowtext">
              <b>{account.name}</b>
              <small>{account.synced} · fetched when you record</small>
            </span>
            <span className="p-value p-muted">{money(account.last)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Extras() {
  return (
    <section className="p-group">
      <h2>
        <span>This month</span>
      </h2>
      <div className="p-card">
        <button type="button" className="p-row">
          <span className="p-status p-status-sync" aria-hidden>
            <PIcon name="plus" size={12} width={2.2} />
          </span>
          <span className="p-rowtext">
            <b>Income received</b>
            <small>From your budget</small>
          </span>
          <span className="p-value">£4,200.00</span>
          <span className="p-chev">
            <PIcon name="chevron" size={16} />
          </span>
        </button>
        <button type="button" className="p-row">
          <span className="p-status p-status-sync" aria-hidden>
            <PIcon name="note" size={12} width={2.2} />
          </span>
          <span className="p-rowtext">
            <b>Add a note</b>
          </span>
          <span className="p-chev">
            <PIcon name="chevron" size={16} />
          </span>
        </button>
      </div>
    </section>
  );
}

export function RecordBar({
  entries,
  pending,
  label = "Record snapshot",
  onRecord,
}: {
  readonly entries: Entries;
  readonly pending: number;
  readonly label?: string;
  readonly onRecord: () => void;
}) {
  const value = total(entries);
  return (
    <footer className="p-recordbar">
      <div className="p-recordbar-sum">
        <small>Net worth</small>
        <b>{money(value)}</b>
        <small>
          {pending ? (
            `${pending} not checked yet`
          ) : (
            <Delta value={pence(value - lastTotal)} suffix={`since ${lastShort}`} />
          )}
        </small>
      </div>
      <button type="button" className="p-primary" onClick={onRecord}>
        {label}
      </button>
    </footer>
  );
}

export function Keypad({
  onKey,
  onSign,
  onNext,
  nextLabel,
  negative,
}: {
  readonly onKey: (key: string) => void;
  readonly onSign: () => void;
  readonly onNext: () => void;
  readonly nextLabel: string;
  readonly negative: boolean;
}) {
  const key = (value: string) => (
    <button type="button" className="p-key" onClick={() => onKey(value)} key={value}>
      {value}
    </button>
  );
  return (
    <div className="p-keypad">
      {["1", "2", "3"].map(key)}
      <button
        type="button"
        className="p-key p-key-fn"
        aria-label="Delete"
        onClick={() => onKey("back")}
      >
        <PIcon name="erase" size={24} width={1.6} />
      </button>
      {["4", "5", "6"].map(key)}
      <button
        type="button"
        className="p-key p-key-fn p-key-sign"
        aria-label="Switch between positive and negative"
        aria-pressed={negative}
        onClick={onSign}
      >
        +/−
      </button>
      {["7", "8", "9"].map(key)}
      <button type="button" className="p-key p-key-next" onClick={onNext}>
        <span>{nextLabel}</span>
        <PIcon name="next" size={22} width={2} />
      </button>
      {[".", "0", "00"].map(key)}
    </div>
  );
}

/** Stand-in for the iOS decimal keyboard, drawn only so screenshots show the layout with it open. */
export function FakeIosKeyboard() {
  return (
    <div className="p-ios" aria-hidden>
      <div className="p-ios-bar">
        <span>
          <PIcon name="up" size={22} />
          <PIcon name="down" size={22} />
        </span>
        <b>Done</b>
      </div>
      <div className="p-ios-keys">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0"].map((value) => (
          <i key={value} data-plain={value === "."}>
            {value}
          </i>
        ))}
        <i data-plain>
          <PIcon name="erase" size={24} width={1.5} />
        </i>
      </div>
      <div className="p-ios-home" />
    </div>
  );
}
