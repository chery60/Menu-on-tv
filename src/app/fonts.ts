import { Archivo, Geist, Geist_Mono, Mukta } from 'next/font/google';

/*
 * The brand's voices (see DESIGN.md), loaded once for the site, the owner app and the TVs: Archivo for
 * headlines and the TV's headings and prices, Geist for text, Geist Mono for labels and logs.
 * Mukta carries Devanagari for Hindi menus. It isn't preloaded: five weights would hold up a guest's menu on a phone.
 */
const archivo = Archivo({ variable: '--font-archivo', subsets: ['latin'], axes: ['wdth'], display: 'swap' });
const geist = Geist({ variable: '--font-geist', subsets: ['latin'], display: 'swap' });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'], display: 'swap' });
const mukta = Mukta({ variable: '--font-mukta', subsets: ['latin', 'devanagari'], weight: ['400', '500', '600', '700', '800'], display: 'swap', preload: false });

/** For every `<html>`: the root layout's, and the one of a page that broke. */
export const fonts = `${archivo.variable} ${geist.variable} ${geistMono.variable} ${mukta.variable}`;
