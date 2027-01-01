import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { getRepsRepository, type RepRow } from '@/features/accounts/reps';
import { AddRep, RemoveRep } from '@/features/demos/components/rep-forms';

export const metadata: Metadata = { title: 'Reps' };

function Rep({ userId, name, contact, openDrafts, handedOver }: RepRow) {
  return (
    <tr className="border-b border-rule align-top">
      <th scope="row" className="py-3 pr-3 text-left font-semibold break-words text-ink">
        {name}
        <span className="block text-sm font-normal text-ink-dim">{contact}</span>
      </th>
      <td className="py-3 pr-3 text-ink tabular-nums">{openDrafts}</td>
      <td className="py-3 pr-3 text-ink tabular-nums">{handedOver}</td>
      <td className="py-0.5 text-right">
        <RemoveRep userId={userId} name={name} openDrafts={openDrafts} />
      </td>
    </tr>
  );
}

async function Reps() {
  await connection();
  const reps = await getRepsRepository().list();
  if (reps.length === 0) return <p className="text-ink-dim">No reps yet. Add the first one above.</p>;
  const head = 'pb-2 pr-3 text-left align-bottom text-xs font-semibold text-ink-dim';
  return (
    <table className="w-full table-fixed border-collapse">
      <thead>
        <tr className="border-b border-rule">
          <th scope="col" className={`${head} w-[36%]`}>
            Rep
          </th>
          <th scope="col" className={head}>
            Open demos
          </th>
          <th scope="col" className={head}>
            Handed over
          </th>
          <th scope="col" className={`${head} w-[28%]`}>
            <span className="sr-only">Remove</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {reps
          .toSorted((a, b) => a.name.localeCompare(b.name))
          .map((rep) => (
            <Rep key={rep.userId} {...rep} />
          ))}
      </tbody>
    </table>
  );
}

/** Our field team (MT-35), behind the tracker's password (`src/proxy.ts`). */
export default function RepsPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 pt-8 pb-20 sm:px-8">
      <h1 className="font-display text-3xl font-semibold text-ink">Reps</h1>
      <p className="mt-2 max-w-2xl text-ink-dim">They show MenuOnTV in shops. A rep signs in like an owner, and gets Demos in place of a restaurant.</p>
      <section aria-labelledby="add-rep" className="mt-8">
        <h2 id="add-rep" className="mb-3 font-display text-xl font-semibold text-ink">
          Add a rep
        </h2>
        <AddRep />
      </section>
      <section aria-labelledby="all-reps" className="mt-12">
        <h2 id="all-reps" className="mb-4 font-display text-xl font-semibold text-ink">
          The team
        </h2>
        <Suspense fallback={<div className="h-40 animate-pulse rounded-md bg-hover" aria-label="Loading the reps" />}>
          <Reps />
        </Suspense>
      </section>
    </div>
  );
}
