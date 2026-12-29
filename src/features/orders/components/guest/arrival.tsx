'use client';

import { ArrowLeft } from 'lucide-react';
import type { GuestTable } from '../../contract';
import type { OrderService } from '../../schema';
import { BagDrawing, TableDrawing } from './drawings';
import { groupTables } from './tables';

interface ServiceChoiceProps {
  readonly services: readonly OrderService[];
  readonly chosen: OrderService | null;
  readonly onChoose: (service: OrderService) => void;
}

const CHOICE: Readonly<Record<OrderService, { readonly name: string; readonly line: string; readonly Drawing: () => React.ReactNode }>> = {
  takeaway: { name: 'Take away', line: 'Collect it at the counter.', Drawing: BagDrawing },
  'dine-in': { name: 'Eat here', line: 'We bring it to your table.', Drawing: TableDrawing },
};

export function ServiceChoice({ services, chosen, onChoose }: ServiceChoiceProps) {
  return (
    <div className="od-choices">
      {services.map((service) => {
        const { name, line, Drawing } = CHOICE[service];
        return (
          <button key={service} type="button" className="od-choice" aria-pressed={chosen === service} onClick={() => onChoose(service)}>
            <Drawing />
            <span className="od-choice-name">{name}</span>
            <span className="od-choice-line">{line}</span>
          </button>
        );
      })}
    </div>
  );
}

interface TableChoiceProps {
  readonly tables: readonly GuestTable[];
  readonly chosen: string | null;
  readonly onChoose: (tableId: string) => void;
}

export function TableChoice({ tables, chosen, onChoose }: TableChoiceProps) {
  return groupTables(tables).map((group) => (
    <section key={group.label} className="od-tables" aria-label={group.label || 'Tables'}>
      {group.label ? <h3>{group.label}</h3> : null}
      <div className={group.label ? 'od-tables-grid' : 'od-tables-list'}>
        {group.tables.map((table) => (
          <button key={table.id} type="button" aria-label={table.name} aria-pressed={table.id === chosen} onClick={() => onChoose(table.id)}>
            {table.short}
          </button>
        ))}
      </div>
    </section>
  ));
}

interface ArrivalProps {
  readonly restaurant: string;
  readonly services: readonly OrderService[];
  readonly tables: readonly GuestTable[];
  readonly service: OrderService | null;
  /** Why they are asked again, when they had already chosen. */
  readonly lost: string | null;
  readonly onService: (service: OrderService) => void;
  readonly onTable: (tableId: string) => void;
  /** Back from the tables to "Take away" or "Eat here"; absent when there is only one way to be served. */
  readonly onBack?: () => void;
}

/** The first thing after the reception QR: how, then where. */
export function Arrival({ restaurant, services, tables, service, lost, onService, onTable, onBack }: ArrivalProps) {
  const askTable = service === 'dine-in';
  return (
    <main className="od-arrival">
      <p className="od-arrival-name">{restaurant}</p>
      <h1 key={String(askTable)} className="od-h1">
        {askTable ? 'Which table are you at?' : 'Take away or eat here?'}
      </h1>
      {lost ? (
        <p className="od-problem" role="status">
          {lost}
        </p>
      ) : null}
      {askTable ? (
        <>
          <TableChoice tables={tables} chosen={null} onChoose={onTable} />
          {onBack ? (
            <button type="button" className="od-back" onClick={onBack}>
              <ArrowLeft aria-hidden="true" />
              Back
            </button>
          ) : null}
        </>
      ) : (
        <ServiceChoice services={services} chosen={null} onChoose={onService} />
      )}
    </main>
  );
}
