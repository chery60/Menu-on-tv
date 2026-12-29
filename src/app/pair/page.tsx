import type { Metadata } from 'next';
import { PairScreen } from '@/features/screens/components/pair-screen';

export const metadata: Metadata = {
  title: 'Connect this screen',
  description: 'Show a pairing code on a TV, a kitchen display or a kiosk and connect it to MenuOnTV.',
  robots: { index: false, follow: false },
};

/** Open this short address on a TV, a kitchen display or a kiosk: it shows a code to enter in the owner app. */
export default function PairPage() {
  return <PairScreen />;
}
