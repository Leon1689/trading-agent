export interface PredictionPriceObservation {
  at: string;
  price: number;
  resolutionSeconds: number;
}
export interface PredictionPriceWindow {
  requestedStartAt: string;
  requestedEndAt: string;
  readAt: string;
  startObservation: PredictionPriceObservation;
  endObservation: PredictionPriceObservation;
}

/** Compare observations available before fixed 24h boundaries, never a future bucket. */
export function predictionWindowChange(evidence: PredictionPriceWindow): number | null {
  const start = Date.parse(evidence.requestedStartAt);
  const end = Date.parse(evidence.requestedEndAt);
  const read = Date.parse(evidence.readAt);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !Number.isFinite(read) ||
    end - start !== 86_400_000 ||
    read < end
  )
    return null;
  const valid = (point: PredictionPriceObservation, boundary: number): boolean => {
    const at = Date.parse(point.at);
    return (
      Number.isFinite(at) &&
      Number.isFinite(point.price) &&
      point.price >= 0 &&
      point.price <= 1 &&
      Number.isSafeInteger(point.resolutionSeconds) &&
      point.resolutionSeconds >= 0 &&
      point.resolutionSeconds <= 300 &&
      at + point.resolutionSeconds * 1000 <= boundary &&
      boundary - at <= 300_000
    );
  };
  if (!valid(evidence.startObservation, start) || !valid(evidence.endObservation, end)) return null;
  return Number(
    ((evidence.endObservation.price - evidence.startObservation.price) * 100).toFixed(10),
  );
}
