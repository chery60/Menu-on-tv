/**
 * Many guests ordering at the same moment, against a server on this machine. It places real orders, so it refuses any
 * other address. Keep a kitchen display open in a browser, or ordering is paused.
 *
 *   node src/verify/rush-hour.mjs http://localhost:4330 <table link> [<table link> ...] [--guests 60]
 *
 * A table link is the last part of its QR address. One table takes 10 waiting orders, so give a link for every 10 guests.
 * Exits 1 when a number was given twice, an order failed, or the slowest guest waited over 3 seconds.
 */
import { randomBytes } from 'node:crypto';

const SLOWEST_MS = 3000;
const args = process.argv.slice(2);
const at = args.indexOf('--guests');
const guests = at < 0 ? 60 : Number(args.splice(at, 2)[1]);
const [base, ...tables] = args;
if (!base || tables.length === 0 || !Number.isInteger(guests)) throw new Error('Usage: node src/verify/rush-hour.mjs <http://localhost:port> <table link> ... [--guests 60]');
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw new Error('This places orders, so it only runs against this machine.');

const menu = (await (await fetch(`${base}/api/t/${tables[0]}/menu`)).json()).data;
if (!menu) throw new Error('That table link doesn’t work.');
if (!menu.ordering.open) throw new Error(menu.ordering.message);
const dish = menu.categories.flatMap((category) => category.dishes).find((entry) => !entry.soldOut);

async function order(index) {
  const began = performance.now();
  const response = await fetch(`${base}/api/t/${tables[index % tables.length]}/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: randomBytes(32).toString('base64url'), service: 'dine-in', tableId: null, pickupName: '', lines: [{ itemId: dish.id, size: dish.prices[0].size, quantity: 1, note: '' }], seenTotalPaise: dish.prices[0].paise }),
  });
  const body = await response.json();
  return { status: response.status, number: body.data?.number, why: body.refusal?.kind ?? body.error, ms: Math.round(performance.now() - began) };
}

const replies = await Promise.all(Array.from({ length: guests }, (_, index) => order(index)));
const placed = replies.filter((reply) => reply.status === 201);
const held = replies.filter((reply) => reply.status === 409);
const failed = replies.filter((reply) => reply.status !== 201 && reply.status !== 409);
const numbers = new Set(placed.map((reply) => reply.number));
const times = replies.map((reply) => reply.ms).sort((a, b) => a - b);
console.log(`${guests} guests at once: ${placed.length} placed with ${numbers.size} different numbers, ${held.length} asked to wait, ${failed.length} failed.`);
console.log(`Half waited under ${times[Math.floor(times.length / 2)]} ms; the slowest waited ${times.at(-1)} ms.`);
if (failed.length > 0) console.log(failed[0]);
process.exit(numbers.size === placed.length && failed.length === 0 && times.at(-1) <= SLOWEST_MS ? 0 : 1);
