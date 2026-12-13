import { pence } from "@wealth/domain";
import {
  groupLabels,
  groupOrder,
  history,
  historyLabels,
  lastTotal,
  manual,
  month,
  synced,
} from "./data";
import type { Group } from "./data";
import { money, PIcon, signed } from "./shared";

const width = 390;
const height = 132;
function chart() {
  const min = Math.min(...history) * 0.985;
  const max = Math.max(...history) * 1.005;
  const points = history.map((value, index) => [
    (index / (history.length - 1)) * width,
    height - ((value - min) / (max - min)) * height,
  ]);
  const line = points
    .map(([x, y], index) => `${index ? "L" : "M"}${x!.toFixed(1)} ${y!.toFixed(1)}`)
    .join(" ");
  return { line, area: `${line} L${width} ${height + 8} L0 ${height + 8}Z`, last: points.at(-1)! };
}

export function Home({ onUpdate }: { readonly onUpdate: () => void }) {
  const accounts = [...manual, ...synced];
  const sum = (group: Group) =>
    pence(accounts.filter((a) => a.group === group).reduce((total, a) => total + a.last, 0));
  const assets = [
    ["Cash", "cash", pence(sum("cash") + sum("debt"))],
    ["Investments", "investment", sum("investment")],
    ["Pensions", "pension", sum("pension")],
  ] as const;
  const { line, area, last } = chart();
  const change = pence(lastTotal - history.at(-2)! * 100);
  return (
    <div className="p-home">
      <header className="p-top">
        <span className="p-brand">
          <span className="p-logo" aria-hidden>
            <i />
            <i />
            <i />
          </span>
          Wealth.
        </span>
        <span className="p-avatar">KS</span>
      </header>
      <section className="p-hero">
        <small>Net worth</small>
        <strong>{money(lastTotal)}</strong>
        <p>
          <span className="p-chip p-chip-pos">
            {signed(change)} · {((change / (lastTotal - change)) * 100).toFixed(1)}%
          </span>
          since November
        </p>
      </section>
      <div className="p-chart">
        <svg viewBox={`0 0 ${width} ${height + 8}`} preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id="p-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--accent)" stopOpacity=".28" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill="url(#p-fill)" />
          <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2.2" />
        </svg>
        <i className="p-chart-dot" style={{ top: last[1] }} />
        <div className="p-chart-axis">
          {historyLabels.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      </div>
      <div className="p-seg">
        {["6M", "YTD", "1Y", "All"].map((range) => (
          <button type="button" key={range} aria-pressed={range === "1Y"}>
            {range}
          </button>
        ))}
      </div>
      <button type="button" className="p-cta" onClick={onUpdate}>
        <span className="p-cta-icon">
          <PIcon name="edit" size={20} />
        </span>
        <span className="p-rowtext">
          <b>Update {month} balances</b>
          <small>{manual.length} to check · last updated 3 Dec</small>
        </span>
        <PIcon name="chevron" size={18} />
      </button>
      <section className="p-card p-split">
        <div className="p-splitbar" aria-hidden>
          {assets.map(([, key, value]) => (
            <i key={key} style={{ flexGrow: value, background: `var(--${key})` }} />
          ))}
        </div>
        {assets.map(([label, key, value]) => (
          <div className="p-splitrow" key={key}>
            <i style={{ background: `var(--${key})` }} />
            <span>{label}</span>
            <small>{Math.round((value / lastTotal) * 100)}%</small>
            <b>{money(value)}</b>
          </div>
        ))}
      </section>
      {groupOrder.map((group) => (
        <section className="p-group" key={group}>
          <h2>
            <span>{groupLabels[group]}</span>
            <span>{money(sum(group))}</span>
          </h2>
          <div className="p-card">
            {accounts
              .filter((account) => account.group === group)
              .map((account) => (
                <div className="p-row p-row-static" key={account.id}>
                  <span className="p-rowtext">
                    <b>{account.name}</b>
                    <small>{account.synced ? `Synced · ${account.synced}` : "Updated 3 Dec"}</small>
                  </span>
                  <span className="p-value">{money(account.last)}</span>
                </div>
              ))}
          </div>
        </section>
      ))}
      <nav className="p-tabs" aria-label="Main navigation">
        <button type="button" aria-current="page">
          <PIcon name="home" />
          Overview
        </button>
        <button type="button">
          <PIcon name="accounts" />
          Accounts
        </button>
        <button
          type="button"
          className="p-tabs-main"
          aria-label="Update balances"
          onClick={onUpdate}
        >
          <span>
            <PIcon name="plus" size={24} width={2.2} />
          </span>
        </button>
        <button type="button">
          <PIcon name="budget" />
          Budget
        </button>
        <button type="button">
          <PIcon name="more" width={3} />
          More
        </button>
      </nav>
    </div>
  );
}
