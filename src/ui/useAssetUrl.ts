import { useEffect, useState } from 'react';
import { getAssetUrl } from '../persistence/assetCache';

export function useAssetUrl(assetId: string | undefined | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setUrl(null);
    if (assetId) void getAssetUrl(assetId).then((u) => !cancelled && setUrl(u));
    return () => {
      cancelled = true;
    };
  }, [assetId]);
  return url;
}
