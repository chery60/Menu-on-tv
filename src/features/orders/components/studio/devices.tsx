'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Busy, card, Feedback, field, heading, hint, label, primary, quiet } from '@/components/owner/ui';
import { Sheet } from '@/features/menu/components/sheet';
import { ORDERING_LIMITS, type DeviceKind, type OrderingActions, type SetupDevice, type SetupStation } from '../../setup-contract';
import { AskFirst, codeField, StationChoice } from './controls';
import { useRun } from './use-run';
import { UseThisDevice } from './use-this-device';

const WORDS: Readonly<Record<DeviceKind, { readonly name: string; readonly add: string; readonly line: string }>> = {
  kitchen: { name: 'Kitchen display', add: 'Add a kitchen display', line: 'Shows the cook what to make next.' },
  kiosk: { name: 'Kiosk', add: 'Add a kiosk', line: 'A tablet by the counter where guests order takeaway themselves.' },
};

/** Pairs a screen by the code it shows at /pair, the way a TV is connected. */
export function PairAnother({ kind, name, stations, pairAddress, initialCode = '', pair, done }: {
  readonly kind: DeviceKind;
  readonly name: string;
  readonly stations: readonly string[];
  readonly pairAddress: string;
  readonly initialCode?: string;
  readonly pair: OrderingActions['pairDeviceAction'];
  readonly done?: () => void;
}) {
  const { pending, state, run } = useRun();
  return (
    <form
      className="mt-4"
      onSubmit={(event) => {
        event.preventDefault();
        const code = String(new FormData(event.currentTarget).get('code') ?? '').trim().toUpperCase();
        run(() => pair({ code, kind, name, stationIds: stations.length > 0 ? stations : null }), done);
      }}
    >
      {initialCode ? (
        <p className="font-semibold">Connect it only if the screen is in front of you and shows this same code.</p>
      ) : (
        <p className="text-night-soft">
          On that screen, open <strong className="font-brand-mono text-night">{pairAddress}</strong>. It shows a code.
        </p>
      )}
      <p className={hint}>Connecting signs that screen out of MenuOnTV, in every tab. A tab in this browser stays signed in, so sign out before others use it.</p>
      <div className="mt-3 flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor={`pair-${kind}`} className={label}>
            Code on the screen
          </label>
          <input id={`pair-${kind}`} name="code" required defaultValue={initialCode} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={8} placeholder="ABC234" className={codeField} />
        </div>
        <button type="submit" className={`${primary} shrink-0`} disabled={pending}>
          <Busy pending={pending}>Connect</Busy>
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

function AddDevice({ restaurantId, kind, count, stations, pairAddress, initialCode, actions, onPaired, onClose }: { readonly kind: DeviceKind; readonly count: number; readonly initialCode: string; readonly onPaired: (name: string) => void; readonly onClose: () => void } & Pick<DevicesProps, 'restaurantId' | 'stations' | 'pairAddress' | 'actions'>) {
  const words = WORDS[kind];
  const [name, setName] = useState(count === 0 ? words.name : `${words.name} ${count + 1}`);
  const [stationIds, setStationIds] = useState<readonly string[] | null>(null);
  return (
    <Sheet title={words.add} onClose={onClose}>
      <p className="text-night-soft">{words.line}</p>
      <div className="mt-4 space-y-4">
        <div>
          <label htmlFor="device-name" className={label}>
            Name
          </label>
          <input id="device-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={ORDERING_LIMITS.deviceName} autoComplete="off" className={field} />
        </div>
        {kind === 'kitchen' ? <StationChoice stations={stations} chosen={stationIds} onChange={setStationIds} /> : null}
      </div>
      {initialCode ? null : (
        <div className="mt-5 border-t border-hairline pt-5">
          <UseThisDevice restaurantId={restaurantId} kind={kind} name={name.trim()} stationIds={stationIds} another action={actions.useThisDeviceAction} />
          <p className={`${hint} mt-3!`}>Or connect another screen:</p>
        </div>
      )}
      <PairAnother kind={kind} name={name.trim() || words.name} stations={stationIds ?? []} pairAddress={pairAddress} initialCode={initialCode} pair={actions.pairDeviceAction} done={() => onPaired(name.trim() || words.name)} />
    </Sheet>
  );
}

function ChangeDevice({ device, stations, actions, onClose }: { readonly device: SetupDevice; readonly onClose: () => void } & Pick<DevicesProps, 'stations' | 'actions'>) {
  const [name, setName] = useState(device.name);
  const [stationIds, setStationIds] = useState(device.stationIds);
  const { pending, state, run } = useRun();
  return (
    <Sheet title={device.name} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          run(() => actions.updateDeviceAction(device.id, { name: name.trim(), stationIds }), onClose);
        }}
      >
        <div>
          <label htmlFor="device-name" className={label}>
            Name
          </label>
          <input id="device-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={ORDERING_LIMITS.deviceName} autoComplete="off" className={field} />
        </div>
        {device.kind === 'kitchen' ? <StationChoice stations={stations} chosen={stationIds} onChange={setStationIds} /> : null}
        <button type="submit" className={`${primary} w-full`} disabled={pending}>
          <Busy pending={pending}>Save changes</Busy>
        </button>
        <Feedback state={state} />
      </form>
      <div className="mt-5 border-t border-hairline pt-5">
        <AskFirst label="Remove" question={`Remove ${device.name}? It stops working at once.`} yes="Yes, remove it" action={() => actions.removeDeviceAction(device.id)} done={onClose} />
      </div>
    </Sheet>
  );
}

/** A paired screen collects its link within a few seconds, and joins the list then. */
const COLLECTED_AFTER_MS = 6_000;

interface DevicesProps {
  readonly restaurantId: string;
  readonly devices: readonly SetupDevice[];
  readonly stations: readonly SetupStation[];
  readonly pairAddress: string;
  /** From the QR on a screen waiting at /pair: which kind it is, and its code. */
  readonly pairing: { readonly kind: DeviceKind; readonly code: string } | null;
  readonly actions: Pick<OrderingActions, 'useThisDeviceAction' | 'pairDeviceAction' | 'updateDeviceAction' | 'removeDeviceAction'>;
}

/** Kitchen displays and kiosks: which are on, and adding one from here or by its code. */
export function Devices({ restaurantId, devices, stations, pairAddress, pairing, actions }: DevicesProps) {
  const [adding, setAdding] = useState<{ readonly kind: DeviceKind; readonly code: string } | null>(pairing);
  const [changing, setChanging] = useState<string | null>(null);
  const [paired, setPaired] = useState<string | null>(null);
  const router = useRouter();
  const device = devices.find((entry) => entry.id === changing);
  const closeAdd = (): void => {
    setAdding(null);
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  };
  const names = (entry: SetupDevice): string => {
    if (entry.kind === 'kiosk') return 'Kiosk';
    if (!entry.stationIds || stations.length < 2) return stations.length < 2 ? 'Kitchen display' : 'Kitchen display, all stations';
    return `Kitchen display, ${stations.filter((station) => entry.stationIds?.includes(station.id)).map((station) => station.name).join(' and ')}`;
  };
  return (
    <section aria-labelledby="devices-title" className={card}>
      <h2 id="devices-title" className={heading}>
        Kitchen displays and kiosks.
      </h2>
      {devices.length === 0 ? (
        <p className="mt-2 text-night-soft">None yet. Guests can order once a kitchen display is open.</p>
      ) : (
        <ul className="mt-4 divide-y divide-hairline border-y border-hairline">
          {devices.map((entry) => (
            <li key={entry.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold break-words">{entry.name}</p>
                <p className="text-sm text-night-soft">{names(entry)}</p>
                <p className="mt-0.5 flex items-center gap-2 text-sm">
                  <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${entry.online ? 'bg-chutney' : 'border border-night-dim'}`} />
                  {entry.status}
                </p>
              </div>
              <button type="button" className={`${quiet} shrink-0`} onClick={() => setChanging(entry.id)} aria-label={`Change ${entry.name}`}>
                Change
              </button>
            </li>
          ))}
        </ul>
      )}
      <Feedback state={paired ? { status: 'ok', message: `${paired} is connected. It opens on that screen in a few seconds.` } : { status: 'idle' }} />
      <div className="mt-4 flex flex-wrap gap-2">
        {(['kitchen', 'kiosk'] as const).map((kind) => (
          <button key={kind} type="button" className={quiet} onClick={() => setAdding({ kind, code: '' })}>
            {WORDS[kind].add}
          </button>
        ))}
      </div>
      {adding ? (
        <AddDevice
          key={adding.kind}
          restaurantId={restaurantId}
          kind={adding.kind}
          count={devices.filter((entry) => entry.kind === adding.kind).length}
          stations={stations}
          pairAddress={pairAddress}
          initialCode={adding.code}
          actions={actions}
          onPaired={(name) => {
            closeAdd();
            setPaired(name);
            setTimeout(() => router.refresh(), COLLECTED_AFTER_MS);
          }}
          onClose={closeAdd}
        />
      ) : null}
      {device ? <ChangeDevice key={device.id} device={device} stations={stations} actions={actions} onClose={() => setChanging(null)} /> : null}
    </section>
  );
}
