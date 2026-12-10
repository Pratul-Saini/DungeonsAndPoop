import { useState } from 'react';
import type { DirectCommandRequest, TradeView } from '@dap/server/api';

type Priced = TradeView['wares'][number];

const percent = (n: number) => `${n > 0 ? '+' : ''}${n}%`;

// The engine prices everything; the spread only shows its working.
function PriceBreakdown({ price }: Pick<Priced, 'price'>) {
  return (
    <span className="trade-price" title="base · Charisma · Relationship">
      <strong>{price.total} ¢</strong>
      <small>
        {price.base} base · {percent(price.charismaPercent)} Charisma · {percent(price.relationshipPercent)}{' '}
        Relationship
      </small>
    </span>
  );
}

function Page({
  title,
  rows,
  verb,
  onTrade,
}: {
  title: string;
  rows: Priced[];
  verb: string;
  onTrade: (item: string) => void;
}) {
  return (
    <section className="trade-page">
      <h2>{title}</h2>
      {rows.length === 0 && <p className="trade-empty">Nothing.</p>}
      <ul>
        {rows.map(({ item, price }) => (
          <li key={item.name}>
            <span className="trade-item">
              {item.name}
              {item.quantity > 1 && ` ×${item.quantity}`}
            </span>
            <PriceBreakdown price={price} />
            <button onClick={() => onTrade(item.name)}>{verb}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TradeSpread({
  trade,
  onCommand,
  onClose,
}: {
  trade: TradeView;
  onCommand: (command: DirectCommandRequest) => Promise<string | null>;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const run = (type: 'buy' | 'sell') => async (item: string) =>
    setError(await onCommand({ type, merchantId: trade.merchant.id, item }));

  return (
    <div className="trade" role="dialog" aria-label={`Trading with ${trade.merchant.name}`}>
      <header className="trade-head">
        <span>
          {trade.merchant.name} · {trade.merchant.relationship}
        </span>
        <span>{trade.crowns} crowns</span>
        <button onClick={onClose}>Close ✕</button>
      </header>
      {trade.refusal ? (
        <p className="slip">{trade.refusal}</p>
      ) : (
        <div className="trade-spread">
          <Page title="Wares" rows={trade.wares} verb="Buy" onTrade={run('buy')} />
          <Page title="Your pack" rows={trade.pack} verb="Sell" onTrade={run('sell')} />
        </div>
      )}
      {error && <p className="slip">{error}</p>}
    </div>
  );
}
