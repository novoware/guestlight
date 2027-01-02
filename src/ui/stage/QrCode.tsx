import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

// The join QR, in the side rail. In full screen it is over the video only if the host asks.
export function QrCode({ value, size = 280 }: { value: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(value, { width: size, margin: 1, errorCorrectionLevel: 'M' }).then((url) => {
      if (!cancelled) setSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [value, size]);
  return src ? <img className="qr" src={src} width={size} height={size} alt="QR code to join the party" /> : <div className="qr" style={{ width: size, height: size }} />;
}
