import { BrandMark } from '@/components/brand/brand-mark';

/** A rep's demo TV between two demos (MT-35). It may stand in a shop in front of guests, so it has our name and no shop's, and nothing that moves or looks like an error. */
export function StandbyCard({ version }: { readonly version: string }) {
  return (
    <div className="scr-message scr-standby scr-burn-in" data-version={version}>
      <div className="scr-canvas scr-standby-card">
        <BrandMark className="scr-standby-mark" />
        <p className="scr-message-title">
          Menu<span>On</span>TV
        </p>
        <p className="scr-message-body">Your menu, on your TV.</p>
      </div>
    </div>
  );
}
