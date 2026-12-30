/** The parts of Web Serial and WebUSB we use. TypeScript doesn't ship them, and Safari and Firefox don't have them. */

export interface SerialPortLike {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: { readonly baudRate: number; readonly bufferSize?: number }): Promise<void>;
  close(): Promise<void>;
  forget?(): Promise<void>;
}

interface UsbEndpoint {
  readonly endpointNumber: number;
  readonly direction: 'in' | 'out';
  readonly type: 'bulk' | 'interrupt' | 'isochronous';
}

interface UsbAlternate {
  readonly alternateSetting: number;
  readonly interfaceClass: number;
  readonly endpoints: readonly UsbEndpoint[];
}

export interface UsbDeviceLike {
  readonly configuration: { readonly interfaces: readonly { readonly interfaceNumber: number; readonly alternates: readonly UsbAlternate[] }[] } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(number: number): Promise<void>;
  selectAlternateInterface(number: number, alternate: number): Promise<void>;
  transferOut(endpoint: number, data: Uint8Array<ArrayBuffer>): Promise<{ readonly status: 'ok' | 'stall' | 'babble' }>;
  transferIn(endpoint: number, length: number): Promise<{ readonly data?: DataView }>;
  forget?(): Promise<void>;
}

export interface DeviceNavigator {
  readonly serial?: { getPorts(): Promise<readonly SerialPortLike[]>; requestPort(): Promise<SerialPortLike> };
  readonly usb?: { getDevices(): Promise<readonly UsbDeviceLike[]>; requestDevice(options: { readonly filters: readonly { readonly classCode: number }[] }): Promise<UsbDeviceLike> };
}

export const deviceNavigator = (): DeviceNavigator => navigator as unknown as DeviceNavigator;
