import type { SetupPlace } from '../../setup-contract';
import './print.css';

const LONG_NAME = 12;

function Card({ place, restaurant, say }: { readonly place: SetupPlace; readonly restaurant: string; readonly say: string }) {
  return (
    <li className="cards-card">
      <div className="min-w-0">
        <p className="cards-restaurant">{restaurant}</p>
        <p className={`cards-place ${place.name.length > LONG_NAME ? 'is-long' : ''}`}>{place.name}</p>
        <p className="cards-say">{say}</p>
      </div>
      <span className="cards-qr" role="img" aria-label={`QR code for ${place.name}`} dangerouslySetInnerHTML={{ __html: place.qrSvg }} />
      <p className="cards-link">{place.url.replace(/^https?:\/\//, '')}</p>
    </li>
  );
}

/** Table cards say one thing. The counter's also says what a guest can choose. */
export function Cards({ restaurant, reception, tables, counterSays }: { readonly restaurant: string; readonly reception: SetupPlace | null; readonly tables: readonly SetupPlace[]; readonly counterSays: string }) {
  return (
    <div className="cards-scroll">
      <ul className="cards">
        {reception ? <Card place={{ ...reception, name: 'Order here' }} restaurant={restaurant} say={counterSays} /> : null}
        {tables.map((table) => (
          <Card key={table.id} place={table} restaurant={restaurant} say="Scan to see the menu and order." />
        ))}
      </ul>
    </div>
  );
}
